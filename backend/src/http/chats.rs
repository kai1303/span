use super::{request, tagged, write, Api};
use crate::model::{Outcome, Problem, Space};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

// Allow only display content and the information needed to scope follow-ups.
// Files, tool inputs/results, review proposals and page snapshots stay out.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Context {
    id: String,
    title: String,
    href: Option<String>,
    view_key: Option<String>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct SourceLink {
    id: String,
    title: String,
    href: String,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct SavedTool {
    id: String,
    name: String,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    outcome: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<crate::mcp::IntakeActivity>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    activity: Vec<SavedTool>,
    messages: Vec<Value>,
    components: Vec<Value>,
    items: Option<Vec<Value>>,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Turn {
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    sent_at: Option<u64>,
    quote: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    skill: Option<crate::agent_skills::Selection>,
    context: Option<Context>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    sources: Vec<SourceLink>,
    reply: Option<String>,
    error: Option<String>,
    agent_label: Option<String>,
    answer_source: Option<String>,
    elapsed_ms: Option<f64>,
    span_mcp: bool,
    tools: bool,
    pending: bool,
    #[serde(default, skip_serializing)]
    unread: bool,
    response: Option<Answer>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Receipt {
    turn: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Rename {
    title: String,
    title_revision: u64,
}

enum Change<'a> {
    Save(&'a str, Value, bool),
    Read(String),
    Rename(Rename),
    Remove,
}

fn uuid(id: &str) -> bool {
    uuid::Uuid::parse_str(id).is_ok_and(|v| v.to_string() == id)
}

pub(super) async fn execute(
    api: &Api,
    space: Space,
    tail: &str,
    req: Request,
) -> Outcome<Response> {
    if req.uri().query().is_some() {
        return Err(Problem(400, "Unexpected query.".into()));
    }
    let parts = tail.split('/').collect::<Vec<_>>();
    let unsupported = || Problem(405, "Unsupported method.".into());
    let unknown = || Problem(404, "Unknown chat resource.".into());
    let (id, resource) = match parts.as_slice() {
        [""] => (None, &[][..]),
        ["", id, tail @ ..] if uuid(id) => (Some(*id), tail),
        _ => return Err(unknown()),
    };
    if req.method() == "GET" && resource.is_empty() {
        let revision = api.snapshots.load(&api.store, space).await?.revision;
        let result = match id {
            Some(id) => Json(api.store.chat_messages(space, id).await?).into_response(),
            None => Json(api.store.chat_titles(space).await?).into_response(),
        };
        return Ok(tagged(result, revision));
    }
    let id = id.ok_or_else(unsupported)?;
    let method = match resource {
        [] => "DELETE",
        ["read"] | ["title"] => "PUT",
        ["turns", key] if uuid(key) => "PUT",
        _ => return Err(unknown()),
    };
    if req.method() != method {
        return Err(unsupported());
    }
    let tag = request::require_revision(req.headers())?;
    let update = match resource {
        ["title"] => {
            let invalid = || Problem::invalid("Invalid chat title.");
            let mut input: Rename = serde_json::from_value(request::limited_json(req, 4096).await?)
                .map_err(|_| invalid())?;
            input.title = input.title.trim().to_owned();
            if input.title.is_empty()
                || input.title.chars().count() > 160
                || input
                    .title
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
            {
                return Err(invalid());
            }
            Change::Rename(input)
        }
        ["read"] => {
            let invalid = || Problem::invalid("Invalid read receipt.");
            let input: Receipt = serde_json::from_value(request::limited_json(req, 256).await?)
                .map_err(|_| invalid())?;
            if !uuid(&input.turn) {
                return Err(invalid());
            }
            Change::Read(input.turn)
        }
        ["turns", key] => {
            let invalid = || Problem::invalid("Invalid chat message.");
            let input: Turn = serde_json::from_value(request::limited_json(req, 4_000_000).await?)
                .map_err(|_| invalid())?;
            if input.text.trim().is_empty()
                || input.text.len() > 65536
                || input
                    .skill
                    .as_ref()
                    .is_some_and(|skill| space != Space::Personal || !skill.valid())
                || input.sources.len() > 4
                || input.sources.iter().any(|s| {
                    !s.href.starts_with("#/")
                        || s.href.len() > 2048
                        || s.id.len() > 512
                        || s.title.chars().count() > 320
                })
                || input
                    .quote
                    .as_ref()
                    .is_some_and(|q| q.chars().count() > 4000)
                || (input.unread
                    && (input.pending
                        || (input.reply.as_deref().unwrap_or_default().is_empty()
                            && input.error.as_deref().unwrap_or_default().is_empty()
                            && input.response.is_none())))
                || input
                    .context
                    .as_ref()
                    .is_some_and(|c| c.href.as_ref().is_some_and(|h| !h.starts_with("#/")))
                || input.response.as_ref().is_some_and(|r| {
                    r.activity.len() > 100
                        || r.activity.iter().any(|t| {
                            t.id.is_empty()
                                || t.id.len() > 512
                                || t.name.is_empty()
                                || t.name.len() > 512
                                || !matches!(t.status.as_str(), "completed" | "interrupted")
                                || t.details.as_ref().is_some_and(|details| {
                                    !input.span_mcp
                                        || t.status != "completed"
                                        || !input
                                            .context
                                            .as_ref()
                                            .and_then(|c| c.href.as_deref())
                                            .is_some_and(|h| {
                                                h == "#/factory" || h.starts_with("#/factory?")
                                            })
                                        || !details.valid(&t.name, t.outcome.as_deref())
                                })
                                || t.outcome.as_ref().is_some_and(|value| {
                                    !matches!(value.as_str(), "success" | "failed" | "declined")
                                })
                        })
                        || r.messages.len() > 30
                        || r.components.len() > 30
                        || r.items.as_ref().is_some_and(|i| i.len() > 160)
                })
            {
                return Err(invalid());
            }
            Change::Save(
                key,
                serde_json::to_value(&input).map_err(|_| invalid())?,
                input.unread,
            )
        }
        _ => Change::Remove,
    };
    let _guard = api.writer.lock().await;
    let revision = api.snapshots.load(&api.store, space).await?.revision;
    write::check_revision(&tag, revision)?;
    match update {
        Change::Save(key, message, unread) => {
            api.store
                .save_chat_turn(space, id, key, message, unread)
                .await?
        }
        Change::Read(turn) => api.store.mark_chat_read(space, id, &turn).await?,
        Change::Rename(input) => {
            api.store
                .rename_chat(space, id, input.title, input.title_revision)
                .await?
        }
        Change::Remove => api.store.remove_chat(space, id).await?,
    }
    Ok(tagged(StatusCode::NO_CONTENT.into_response(), revision))
}
