use super::{request, tagged, write, Api};
use crate::model::{Outcome, Problem, Space};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

pub(super) async fn execute(api: &Api, path: &str, req: Request) -> Outcome<Response> {
    if req.uri().query().is_some() {
        return Err(Problem(400, "Unexpected query.".into()));
    }
    if let Some(suffix) = path.strip_prefix("/automations") {
        return automation(api, suffix, req).await;
    }
    if path.is_empty() && req.method() == "GET" {
        let state = api.ai.read(&api.store).await?;
        let rev = api
            .snapshots
            .load(&api.store, Space::Personal)
            .await?
            .revision;
        return Ok(tagged(Json(state).into_response(), rev));
    }
    let id = path.strip_prefix("/suggestions/").filter(|id| {
        id.len() == 67 && id.starts_with("ai-") && id[3..].bytes().all(|b| b.is_ascii_hexdigit())
    });
    if path != "/runs" && id.is_none() {
        return Err(Problem(404, "Unknown AI sync resource.".into()));
    }
    if !matches!(
        (req.method().as_str(), id),
        ("DELETE", Some(_)) | ("POST", None)
    ) {
        return Err(Problem(405, "Unsupported method.".into()));
    }
    let tag = request::require_revision(req.headers())?;
    let version = req
        .headers()
        .get("X-Sync-Version")
        .and_then(|h| h.to_str().ok()?.parse::<u64>().ok());
    let plan = if id.is_none() {
        Some(
            serde_json::from_value(request::limited_json(req, 8192).await?)
                .map_err(|_| Problem::invalid("Check the selected sources."))?,
        )
    } else {
        None
    };
    let _guard = api.writer.lock().await;
    let rev = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    write::check_revision(&tag, rev)?;
    let response = if let Some(plan) = plan {
        let next = api.ai.start(api.store.clone(), plan).await?;
        (StatusCode::ACCEPTED, Json(next)).into_response()
    } else {
        api.ai
            .dismiss(
                &api.store,
                id.unwrap(),
                version.ok_or(Problem(428, "Send X-Sync-Version.".into()))?,
            )
            .await?;
        Json(json!({})).into_response()
    };
    Ok(tagged(response, rev))
}

async fn automation(api: &Api, path: &str, req: Request) -> Outcome<Response> {
    use crate::sync::ai::Action;
    let method = req.method().clone();
    let parts = path.split('/').collect::<Vec<_>>();
    let id = match parts.as_slice() {
        [""] => None,
        ["", id] | ["", id, "runs"] if uuid::Uuid::parse_str(id).is_ok() => Some(id.to_string()),
        _ => return Err(Problem(404, "Unknown automation resource.".into())),
    };
    if id.is_none() && method == "GET" {
        let data = api.ai.automations(&api.store).await?;
        let rev = api
            .snapshots
            .load(&api.store, Space::Personal)
            .await?
            .revision;
        return Ok(tagged(Json(data).into_response(), rev));
    }
    let tag = request::require_revision(req.headers())?;
    let version = req
        .headers()
        .get("X-Sync-Version")
        .and_then(|h| h.to_str().ok()?.parse::<u64>().ok())
        .ok_or(Problem(428, "Send X-Sync-Version.".into()))?;
    let (action, status) = match (method.as_str(), id, parts.len()) {
        ("POST", None, 1) | ("PUT", Some(_), 2) => {
            let config = serde_json::from_value(request::limited_json(req, 16384).await?)
                .map_err(|_| Problem::invalid("Check the automation settings."))?;
            if parts.len() == 1 {
                (Action::Create(config), StatusCode::CREATED)
            } else {
                (Action::Replace(parts[1].to_owned(), config), StatusCode::OK)
            }
        }
        ("POST", Some(id), 3) => (Action::Run(id), StatusCode::ACCEPTED),
        ("DELETE", Some(id), 2) => (Action::Delete(id), StatusCode::OK),
        _ => return Err(Problem(405, "Unsupported method.".into())),
    };
    let _guard = api.writer.lock().await;
    let rev = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    write::check_revision(&tag, rev)?;
    let result = api.ai.change(&api.store, version, action).await?;
    Ok(tagged((status, Json(result)).into_response(), rev))
}
