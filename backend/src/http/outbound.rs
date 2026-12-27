use super::{request, tagged, write, Api};
use crate::model::{Outcome, Problem, Space};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
pub(super) async fn execute(api: &Api, path: &str, req: Request) -> Outcome<Response> {
    if req.uri().query().is_some() {
        return Err(Problem(400, "Unexpected query.".into()));
    }
    let id = if path.is_empty() {
        None
    } else {
        Some(
            path.strip_prefix('/')
                .filter(|s| {
                    !s.is_empty()
                        && s.len() <= 100
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                })
                .ok_or(Problem(404, "Unknown outbound resource.".into()))?,
        )
    };
    if req.method() == "GET" {
        let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
        let result = api.outbound.read(&snapshot, id).await?;
        return Ok(tagged(Json(result).into_response(), snapshot.revision));
    }
    let Some(id) = id.filter(|_| req.method() == "POST") else {
        return Err(Problem(405, "Unsupported method.".into()));
    };
    let tag = request::require_revision(req.headers())?;
    let input = serde_json::from_value(request::limited_json(req, 100000).await?)
        .map_err(|_| Problem::invalid("Review your publication fields."))?;
    let _guard = api.writer.lock().await;
    let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
    write::check_revision(&tag, snapshot.revision)?;
    let result = api.outbound.publish(&snapshot, id, input).await?;
    Ok(tagged(
        (StatusCode::ACCEPTED, Json(result)).into_response(),
        snapshot.revision,
    ))
}
