use super::{request, tagged, write, Api};
use crate::{
    model::{Outcome, Problem, Space},
    sync::apps::Action,
};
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
    let destination = match path {
        "" => None,
        "/feeds/tasks" => Some("My tasks"),
        "/feeds/projects" => Some("Projects"),
        "/feeds/roadmap" => Some("Delivery"),
        "/feeds/documents" => Some("Documents"),
        "/feeds/team" => Some("Team"),
        "/feeds/insights" => Some("Insights"),
        _ => {
            let Some(resource) = path.strip_prefix('/') else {
                return Err(Problem(404, "Unknown integration.".into()));
            };
            let (id, run) = resource
                .strip_suffix("/runs")
                .map_or((resource, false), |s| (s, true));
            if !matches!(
                id,
                "linear"
                    | "slack"
                    | "jira"
                    | "gitlab"
                    | "confluence"
                    | "gmail"
                    | "googlemeet"
                    | "googledrive"
                    | "notion"
                    | "grafana"
                    | "pagerduty"
            ) {
                return Err(Problem(404, "Unknown integration.".into()));
            }
            let method = req.method().clone();
            if !matches!(
                (method.as_str(), run),
                ("POST", true) | ("PUT" | "PATCH" | "DELETE", false)
            ) {
                return Err(Problem(405, "Unsupported method.".into()));
            }
            let tag = request::require_revision(req.headers())?;
            let v = req
                .headers()
                .get("x-connection-version")
                .and_then(|h| h.to_str().ok()?.parse::<u64>().ok())
                .ok_or(Problem(428, "Send X-Connection-Version.".into()))?;
            let action = if method == "DELETE" {
                Action::Disconnect
            } else {
                let body = request::limited_json(req, 8192).await?;
                match method.as_str() {
                    "PUT" => Action::Save(
                        serde_json::from_value(body)
                            .map_err(|_| Problem::invalid("Check the setup fields."))?,
                    ),
                    "PATCH"
                        if body == json!({"paused":true}) || body == json!({"paused":false}) =>
                    {
                        Action::Pause(body["paused"] == true)
                    }
                    "POST" if body == json!({}) => Action::Run,
                    _ => return Err(Problem::invalid("Invalid command.")),
                }
            };
            let _guard = api.writer.lock().await;
            let revision = api
                .snapshots
                .load(&api.store, Space::Personal)
                .await?
                .revision;
            write::check_revision(&tag, revision)?;
            let response = api.apps.command(id, v, action).await?;
            let status = if method == "PATCH" {
                StatusCode::OK
            } else {
                StatusCode::ACCEPTED
            };
            return Ok(tagged((status, Json(response)).into_response(), revision));
        }
    };
    if req.method() != "GET" {
        return Err(Problem(405, "Use GET.".into()));
    }
    let value = api.apps.read(destination).await?;
    let revision = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    Ok(tagged(Json(value).into_response(), revision))
}
