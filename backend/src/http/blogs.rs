use super::{request, tagged, write, Api};
use crate::{
    model::{Outcome, Problem, Space},
    sync::blogs::Service,
};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

pub(super) async fn execute(api: &Api, tail: &str, req: Request) -> Outcome<Response> {
    if req.uri().query().is_some() {
        return Err(Problem(400, "Unexpected query.".into()));
    }
    let reader = req
        .extensions()
        .get::<Service>()
        .cloned()
        .ok_or_else(|| Problem(500, "Reader unavailable.".into()))?;
    let method = req.method().clone();
    let id = tail
        .strip_prefix("/articles/")
        .filter(|s| uuid::Uuid::parse_str(s).is_ok());
    let source = tail
        .strip_prefix("/sources/")
        .filter(|s| !s.is_empty() && !s.contains('/'));
    if tail != "" && tail != "/runs" && id.is_none() && source.is_none() {
        return Err(Problem(404, "Unknown reader resource.".into()));
    }
    if method == "GET" && (tail.is_empty() || id.is_some()) {
        let revision = api
            .snapshots
            .load(&api.store, Space::Personal)
            .await?
            .revision;
        let data = if let Some(id) = id {
            reader.article(id).await?
        } else {
            reader.index().await?
        };
        return Ok(tagged(Json(data).into_response(), revision));
    }
    if !(method == "POST" && tail == "/runs"
        || method == "PATCH" && (id.is_some() || source.is_some()))
    {
        return Err(Problem(405, "Unsupported method.".into()));
    }
    let tag = request::require_revision(req.headers())?;
    let input = request::limited_json(req, 512).await?;
    let _guard = api.writer.lock().await;
    let revision = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    write::check_revision(&tag, revision)?;
    let status = if let Some(id) = id {
        reader
            .mark(
                id,
                serde_json::from_value(input)
                    .map_err(|_| Problem::invalid("Expected a saved flag."))?,
            )
            .await?;
        StatusCode::NO_CONTENT
    } else if let Some(name) = source {
        let enabled = input["enabled"]
            .as_bool()
            .filter(|_| input.as_object().is_some_and(|o| o.len() == 1))
            .ok_or_else(|| Problem::invalid("Expected enabled."))?;
        reader.subscribe(name, enabled).await?;
        StatusCode::NO_CONTENT
    } else {
        if input != json!({}) {
            return Err(Problem::invalid("Expected an empty object."));
        }
        reader.schedule(true);
        StatusCode::ACCEPTED
    };
    Ok(tagged(status.into_response(), revision))
}
