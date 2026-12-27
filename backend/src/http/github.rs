use super::{request, tagged, write, Api};
use crate::{
    model::{Outcome, Problem, Space},
    sync::github::{Action, Selection},
};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Setup {
    account: String,
    selection: Selection,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pause {
    paused: bool,
}

pub(super) async fn execute(api: &Api, path: &str, req: Request) -> Outcome<Response> {
    if req.uri().query().is_some() {
        return Err(Problem(400, "Unexpected query.".into()));
    }
    let method = req.method().clone();
    if !matches!(path, "" | "/authorizations" | "/pull-requests" | "/runs") {
        return Err(Problem(404, "Unknown GitHub resource.".into()));
    }
    if method == "GET" && matches!(path, "" | "/pull-requests") {
        let value = api.github.read(path).await?;
        let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
        return Ok(tagged(Json(value).into_response(), snapshot.revision));
    }
    if !matches!(
        (method.as_str(), path),
        ("POST", "/authorizations" | "/runs") | ("PUT" | "PATCH" | "DELETE", "")
    ) {
        return Err(Problem(405, "Unsupported method.".into()));
    }
    let tag = request::require_revision(req.headers())?;
    let version = req
        .headers()
        .get("x-connection-version")
        .and_then(|v| v.to_str().ok()?.parse::<u64>().ok())
        .ok_or_else(|| Problem(428, "Send X-Connection-Version.".into()))?;
    let action = if method == "DELETE" {
        Action::Disconnect
    } else {
        let body = request::limited_json(req, 8192).await?;
        match method.as_str() {
            "PUT" => {
                let setup: Setup = serde_json::from_value(body)
                    .map_err(|_| Problem::invalid("Expected GitHub account and selection."))?;
                Action::Save(setup.selection, setup.account)
            }
            "PATCH" => {
                let pause: Pause = serde_json::from_value(body)
                    .map_err(|_| Problem::invalid("Expected paused."))?;
                Action::Pause(pause.paused)
            }
            _ if body != json!({}) => return Err(Problem::invalid("Expected an empty object.")),
            _ if path == "/authorizations" => Action::Discover,
            _ => Action::Run,
        }
    };
    let _guard = api.writer.lock().await;
    let revision = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    write::check_revision(&tag, revision)?;
    api.github.command(version, action).await?;
    let status = if method == "DELETE" || method == "PATCH" {
        StatusCode::OK
    } else {
        StatusCode::ACCEPTED
    };
    Ok(tagged((status, Json(json!({}))).into_response(), revision))
}
