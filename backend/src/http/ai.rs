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
    if let Some(suffix) = path.strip_prefix("/knowledge") {
        return knowledge(api, suffix, req).await;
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
    let profile = parts.get(1) == Some(&"profiles");
    if let ["", id, "versions"] = parts.as_slice() {
        if uuid::Uuid::parse_str(id).is_err() {
            return Err(Problem(404, "Unknown automation resource.".into()));
        }
        if method != "GET" {
            return Err(Problem(405, "Workflow versions are read-only.".into()));
        }
        let value = api.ai.workflow_versions(&api.store, id).await?;
        let rev = api
            .snapshots
            .load(&api.store, Space::Personal)
            .await?
            .revision;
        return Ok(tagged(Json(value).into_response(), rev));
    }
    let id = match parts.as_slice() {
        ["", "profiles"] => None,
        ["", "profiles", id] if uuid::Uuid::parse_str(id).is_ok() => Some(id.to_string()),
        [""] => None,
        ["", id, "approvals", approval]
            if uuid::Uuid::parse_str(id).is_ok() && uuid::Uuid::parse_str(approval).is_ok() =>
        {
            Some(id.to_string())
        }
        ["", id] | ["", id, "runs"] if uuid::Uuid::parse_str(id).is_ok() => Some(id.to_string()),
        _ => return Err(Problem(404, "Unknown automation resource.".into())),
    };
    if method == "GET" && (path.is_empty() || (profile && id.is_some())) {
        let data = match id.as_deref() {
            Some(id) => api.ai.profile(&api.store, id).await?,
            None => api.ai.automations(&api.store).await?,
        };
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
    let (action, status) = if profile {
        match (method.as_str(), id.as_deref()) {
            ("POST", None) | ("PUT", Some(_)) => {
                let input = serde_json::from_value(request::limited_json(req, 3_500_000).await?)
                    .map_err(|_| Problem::invalid("Check the agent profile."))?;
                let status = if id.is_none() {
                    StatusCode::CREATED
                } else {
                    StatusCode::OK
                };
                (Action::Profile(id, Some(input)), status)
            }
            ("DELETE", Some(id)) => (Action::Profile(Some(id.to_owned()), None), StatusCode::OK),
            _ => return Err(Problem(405, "Unsupported method.".into())),
        }
    } else {
        match (method.as_str(), id, parts.len()) {
            ("POST", None, 1) | ("PUT", Some(_), 2) => {
                let config = serde_json::from_value(request::limited_json(req, 32768).await?)
                    .map_err(|_| Problem::invalid("Check the automation settings."))?;
                if parts.len() == 1 {
                    (Action::Create(config), StatusCode::CREATED)
                } else {
                    (Action::Replace(parts[1].to_owned(), config), StatusCode::OK)
                }
            }
            ("POST" | "DELETE", Some(rule), 4) => {
                let approve = method == "POST";
                (
                    Action::Decide {
                        rule,
                        approval: parts[3].to_owned(),
                        approve,
                    },
                    if approve {
                        StatusCode::ACCEPTED
                    } else {
                        StatusCode::OK
                    },
                )
            }
            ("POST", Some(id), 3) => (Action::Run(id), StatusCode::ACCEPTED),
            ("DELETE", Some(id), 2) => (Action::Delete(id), StatusCode::OK),
            _ => return Err(Problem(405, "Unsupported method.".into())),
        }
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

async fn knowledge(api: &Api, path: &str, req: Request) -> Outcome<Response> {
    use crate::sync::ai::knowledge::Change;
    if path == "/timeline" && req.method() == "GET" {
        return Ok(Json(api.ai.evidence(&api.store, true).await?).into_response());
    }
    if path.is_empty() && req.method() == "GET" {
        return Ok(Json(api.ai.approved(&api.store).await?).into_response());
    }
    let tag = request::require_revision(req.headers())?;
    let version = req
        .headers()
        .get("X-Sync-Version")
        .and_then(|h| h.to_str().ok()?.parse::<u64>().ok())
        .ok_or(Problem(428, "Send X-Sync-Version.".into()))?;
    let (change, status) = match (req.method().as_str(), path) {
        ("POST", "/runs") => (
            Change::Run(
                serde_json::from_value(request::limited_json(req, 8192).await?)
                    .map_err(|_| Problem::invalid("Check the knowledge sources."))?,
            ),
            StatusCode::ACCEPTED,
        ),
        ("DELETE", "/schedule") => (Change::Pause, StatusCode::OK),
        ("PATCH", suffix) if suffix.starts_with("/ontology/") => {
            let id = &suffix[10..];
            if id.len() != 64 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
                return Err(Problem(404, "Unknown definition.".into()));
            }
            let decision = serde_json::from_value(request::limited_json(req, 2048).await?)
                .map_err(|_| Problem::invalid("Check this ontology decision."))?;
            (Change::Define(id.into(), decision), StatusCode::OK)
        }
        ("POST", "/restorations") => {
            let input = request::limited_json(req, 128).await?;
            (
                Change::Restore(
                    input["id"]
                        .as_u64()
                        .ok_or_else(|| Problem::invalid("Choose a dismissal."))?,
                ),
                StatusCode::OK,
            )
        }
        ("PATCH", suffix) if suffix.starts_with("/claims/") => {
            let id = &suffix[8..];
            if id.len() != 64 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
                return Err(Problem(404, "Unknown knowledge link.".into()));
            }
            let track = req
                .headers()
                .get("X-Span-Action")
                .map(|v| crate::domain::actions::key(v.to_str().unwrap_or_default()))
                .transpose()?;
            let mut review: crate::sync::ai::knowledge::Review =
                serde_json::from_value(request::limited_json(req, 256).await?)
                    .map_err(|_| Problem::invalid("Choose whether to approve this link."))?;
            review.action = track;
            (Change::Review(id.into(), review), StatusCode::OK)
        }
        _ => return Err(Problem(404, "Unknown knowledge resource.".into())),
    };
    let _guard = api.writer.lock().await;
    let rev = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    write::check_revision(&tag, rev)?;
    api.ai.knowledge(&api.store, version, change).await?;
    Ok(tagged((status, Json(json!({}))).into_response(), rev))
}
