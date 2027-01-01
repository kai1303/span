use super::{request, tagged, write::check_revision, Api};
use crate::{
    domain::impact,
    model::{Outcome, Problem, Space},
};
use axum::{
    extract::Request,
    http::{header, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};

pub(super) async fn execute(
    api: &Api,
    space: Space,
    tail: &str,
    request: Request,
) -> Outcome<Response> {
    if request.uri().query().is_some() {
        return Err(Problem::invalid("Unexpected impact filters."));
    }
    let id = tail.strip_prefix('/');
    if id.is_some_and(|s| s.is_empty() || s.contains('/')) {
        return Err(Problem(404, "Unknown impact entry.".into()));
    }
    let method = request.method().clone();
    if method == Method::GET {
        let snapshot = api.snapshots.load(&api.store, space).await?;
        let rows = &snapshot.data.impact;
        let response = match id {
            Some(key) => Json(
                rows.get(key)
                    .ok_or_else(|| Problem(404, "Impact entry not found.".into()))?,
            )
            .into_response(),
            None => Json(rows.values().collect::<Vec<_>>()).into_response(),
        };
        return Ok(tagged(response, snapshot.revision));
    }
    let allow = if id.is_none() {
        "GET, POST"
    } else {
        "GET, PUT, DELETE"
    };
    if !allow.split(", ").any(|m| method == m) {
        return Ok((StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, allow)]).into_response());
    }
    let tag = request::require_revision(request.headers())?;
    let input = if method == Method::DELETE {
        None
    } else {
        Some(request::limited_json(request, 256_000).await?)
    };
    let _guard = api.writer.lock().await;
    let old = api.snapshots.load(&api.store, space).await?;
    check_revision(&tag, old.revision)?;
    let mut data = old.data.clone();
    impact::change(&mut data, id, input.clone())?;
    let revision = api.store.append(space, &old, &data).await?;
    api.snapshots.remember(space, revision, data).await;
    let response = match input {
        Some(row) if method == Method::POST => {
            let location = format!(
                "{}/{}",
                if space == Space::Example {
                    "/api/v1/workspaces/ic-example/impact-entries"
                } else {
                    "/api/v1/workspaces/ic/impact-entries"
                },
                row["id"].as_str().unwrap()
            );
            (
                StatusCode::CREATED,
                [(header::LOCATION, location)],
                Json(row),
            )
                .into_response()
        }
        Some(row) => Json(row).into_response(),
        None => StatusCode::NO_CONTENT.into_response(),
    };
    Ok(tagged(response, revision))
}
