use super::{request, tagged, write, Api};
use crate::{
    factory::{self, Action, Factories, Registration},
    model::{Outcome, Problem, Space},
};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    Json,
};
use std::convert::Infallible;

impl Api {
    pub(super) fn factory_runtime(&self) -> factory::Runtime {
        factory::Runtime {
            store: self.store.clone(),
            snapshots: self.snapshots.clone(),
            writer: self.writer.clone(),
            ai: self.ai.clone(),
            github: self.github.clone(),
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Policy {
    run_limit: factory::Limit,
}

pub(super) async fn execute(api: &Api, path: &str, req: Request) -> Outcome<Response> {
    if req.uri().query().is_some() {
        return Err(Problem::invalid("Unexpected factory filters."));
    }
    if path == "/tool-decisions" && req.method() == "POST" {
        return super::factory_review::decide(api.store.role, req).await;
    }
    let factory = req
        .extensions()
        .get::<Factories>()
        .ok_or(Problem(500, "Factory unavailable.".into()))?
        .get(api.store.role);
    let integration = path == "/integrations/repositories";
    let graph = path == "/integrations/repositories/graph";
    let parts: Vec<_> = if integration {
        vec!["", "repositories"]
    } else {
        path.split('/').collect()
    };
    let method = req.method().clone();
    if method == "GET" {
        if let ["", "runs", id, "recordings", started, index] = parts.as_slice() {
            let missing = || Problem(404, "Recording unavailable or expired.".into());
            let view = factory.read(&api.store).await?;
            let video = view
                .recording(
                    id,
                    started.parse().map_err(|_| missing())?,
                    index.parse().map_err(|_| missing())?,
                )
                .await
                .ok_or_else(missing)?;
            return Ok((
                [
                    ("content-type", "video/webm"),
                    ("cache-control", "private, no-store"),
                    ("x-content-type-options", "nosniff"),
                ],
                video,
            )
                .into_response());
        }
        if let ["", "runs", id, "events"] = parts.as_slice() {
            let mut events = factory.events(id).await?;
            let stream = async_stream::stream! {
                loop {
                    let value=events.borrow_and_update().clone();
                    let done=value.is_none();
                    yield Ok::<_,Infallible>(Event::default().data(serde_json::to_string(&value).unwrap()));
                    if done || events.changed().await.is_err(){break}
                }
            };
            return Ok(Sse::new(stream)
                .keep_alive(KeepAlive::default())
                .into_response());
        }
        if let ["", "runs", id, "knowledge"] = parts.as_slice() {
            let view = factory.read(&api.store).await?;
            let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
            let details = view
                .knowledge_details(id, &snapshot.data.items, &api.store, &api.ai)
                .await?;
            return Ok(tagged(Json(details).into_response(), snapshot.revision));
        }
        if path == "/metrics" {
            let data = factory.read_metrics(&api.store).await?;
            let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
            return Ok(tagged(Json(data).into_response(), snapshot.revision));
        }
        if !path.is_empty() && !integration && !graph {
            return Err(Problem(404, "Unknown factory resource.".into()));
        }
        let mut data = factory.read(&api.store).await?;
        if path.is_empty() {
            data.offer(api.github.sources().await?);
        }
        let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
        let body = if graph {
            Json(data.graph(&snapshot.data.items)).into_response()
        } else if integration {
            Json(data.repositories(false)).into_response()
        } else {
            Json(data).into_response()
        };
        return Ok(tagged(body, snapshot.revision));
    }
    if let ("POST", ["", "runs", id, "answers"]) = (method.as_str(), parts.as_slice()) {
        let body = request::limited_json(req, 65536).await?;
        let question = serde_json::from_value(body)
            .map_err(|_| Problem::invalid("Invalid session question."))?;
        let view = factory.read(&api.store).await?;
        let job = view.followup(id, question)?;
        let mut usage = view.discussion(factory, api.factory_runtime(), Some(id), None);
        let store = api.store.clone();
        let permit = super::answers::SLOTS
            .try_acquire()
            .map_err(|_| Problem(429, "Agent is busy. Try again shortly.".into()))?;
        let stream = async_stream::stream! {
            let _permit=permit;
            let until=tokio::time::Instant::now()+std::time::Duration::from_secs(120);
            yield Ok::<_,Infallible>(String::from("{\"status\":\"started\"}\n"));
            let mut session=match tokio::time::timeout_at(until,job.open(&store, &usage)).await.unwrap_or(Err("Agent timed out.")){
                Ok(session)=>session,
                Err(error)=>{usage.finish().await;yield Ok(format!("{}\n",serde_json::json!({"error":error})));return;}
            };
            loop{
                match tokio::time::timeout_at(until,session.next_event()).await.unwrap_or(Err("Agent timed out.")){
                    Ok(Some(event))=>yield Ok(format!("{event}\n")),
                    Ok(None)=>{usage.finish().await;yield Ok(String::from("{\"done\":true}\n"));break;}
                    Err(error)=>{usage.finish().await;yield Ok(format!("{}\n",serde_json::json!({"error":error})));break;}
                }
            }
        };
        return Ok((
            [(axum::http::header::CONTENT_TYPE, "application/x-ndjson")],
            axum::body::Body::from_stream(stream),
        )
            .into_response());
    }
    let tag = request::require_revision(req.headers())?;
    let version = req
        .headers()
        .get("x-factory-version")
        .and_then(|h| h.to_str().ok()?.parse().ok())
        .ok_or(Problem(428, "Send X-Factory-Version.".into()))?;
    let data = request::limited_json(
        req,
        if path == "/agents" {
            24576
        } else if path.ends_with("/continuation") || path.ends_with("/steering") {
            65536
        } else {
            4096
        },
    )
    .await?;
    let invalid = || Problem::invalid("Check the factory request.");
    if let ("POST", ["", "runs", id, "steering"]) = (method.as_str(), parts.as_slice()) {
        let input = serde_json::from_value(data).map_err(|_| invalid())?;
        let (revision, view) = {
            let _guard = api.writer.lock().await;
            let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
            write::check_revision(&tag, snapshot.revision)?;
            (snapshot.revision, factory.read(&api.store).await?)
        };
        // The turn handle belongs to this snapshot. Never hold the writer waiting for Codex.
        view.steer(id, input, version).await?;
        return Ok(tagged(
            Json(factory.read(&api.store).await?).into_response(),
            revision,
        ));
    }
    let (action, status) = match (method.as_str(), parts.as_slice()) {
        ("PUT", ["", "limits"]) => {
            let input: Policy = serde_json::from_value(data)
                .map_err(|_| Problem::invalid("Choose a parallel run limit from 1 to 10."))?;
            (Action::Limit(input.run_limit), StatusCode::OK)
        }
        ("DELETE", ["", "queue", id]) if data == serde_json::json!({}) => {
            (Action::CancelWaiting(id.to_string()), StatusCode::OK)
        }
        ("PUT", ["", "agents"]) => {
            let mut update: factory::AgentUpdate =
                serde_json::from_value(data).map_err(|_| invalid())?;
            if update.github_overrides() && !api.store.isolated() {
                update.available = api
                    .github
                    .sources()
                    .await?
                    .into_iter()
                    .map(|s| s.slug)
                    .collect();
            }
            (Action::Settings(update), StatusCode::OK)
        }
        ("POST", ["", "repositories"]) => {
            let input: Registration = serde_json::from_value(data).map_err(|_| invalid())?;
            (factory::register(input.path).await?, StatusCode::CREATED)
        }
        ("DELETE", ["", "repositories"]) => {
            let input: Registration = serde_json::from_value(data).map_err(|_| invalid())?;
            (Action::Remove(input.path), StatusCode::OK)
        }
        ("POST", ["", "runs"]) => {
            let input: factory::Create = serde_json::from_value(data).map_err(|_| invalid())?;
            let source = if let Some(slug) = input.path.strip_prefix("github:") {
                if api.store.isolated() {
                    return Err(Problem::invalid(
                        "GitHub downloads are disabled in test workspaces.",
                    ));
                }
                Some(
                    api.github
                        .sources()
                        .await?
                        .into_iter()
                        .find(|s| s.slug == slug)
                        .ok_or_else(|| {
                            Problem::invalid("Select an active GitHub repository in Integrations.")
                        })?,
                )
            } else {
                None
            };
            (Action::Start(input, source), StatusCode::ACCEPTED)
        }
        ("POST", ["", "runs", id, "review-retries"]) => {
            #[derive(serde::Deserialize)]
            #[serde(deny_unknown_fields)]
            struct Retry {
                tree: String,
                attempt: usize,
            }
            let retry: Retry = serde_json::from_value(data).map_err(|_| invalid())?;
            (
                Action::RetryReview(id.to_string(), retry.tree, retry.attempt),
                StatusCode::ACCEPTED,
            )
        }
        ("POST", ["", "runs", id, "continuation"]) => (
            Action::Continue(
                id.to_string(),
                serde_json::from_value(data).map_err(|_| invalid())?,
            ),
            StatusCode::ACCEPTED,
        ),
        ("POST", ["", "runs", id, "pull-requests"]) => {
            if api.store.isolated() {
                return Err(Problem::invalid(
                    "GitHub publishing is disabled in test workspaces.",
                ));
            }
            let target: factory::Target = serde_json::from_value(data).map_err(|_| invalid())?;
            let source = api
                .github
                .sources()
                .await?
                .into_iter()
                .find(|s| s.slug == target.github)
                .ok_or_else(|| {
                    Problem::invalid(
                        "Select this repository in GitHub Integrations and resume sync.",
                    )
                })?;
            (
                Action::Approve(id.to_string(), Some((target, source))),
                StatusCode::ACCEPTED,
            )
        }
        ("POST", ["", "runs", id, "specification"]) => {
            let mut data = data;
            let selection = if matches!(data["action"].as_str(), Some("tasks" | "revise")) {
                data.as_object_mut()
                    .and_then(|body| body.remove("intakeSelection"))
                    .map(serde_json::from_value)
                    .transpose()
                    .map_err(|_| invalid())?
            } else {
                None
            };
            (
                Action::Specification(
                    id.to_string(),
                    serde_json::from_value(data).map_err(|_| invalid())?,
                    selection,
                ),
                StatusCode::ACCEPTED,
            )
        }
        ("POST", ["", "runs", id, action]) if data == serde_json::json!({}) => {
            let id = id.to_string();
            match *action {
                "approval" => (Action::Approve(id, None), StatusCode::ACCEPTED),
                "discard" => (Action::Discard(id), StatusCode::OK),
                "cancellation" => (Action::Cancel(id), StatusCode::ACCEPTED),
                _ => return Err(invalid()),
            }
        }
        _ => return Err(Problem(405, "Unsupported factory operation.".into())),
    };
    let _guard = api.writer.lock().await;
    let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
    write::check_revision(&tag, snapshot.revision)?;
    let result = factory
        .change(&api.factory_runtime(), version, action, &snapshot.data)
        .await?;
    let response = if integration {
        (status, Json(result.repositories(false))).into_response()
    } else {
        (status, Json(result)).into_response()
    };
    Ok(tagged(response, snapshot.revision))
}
