use super::{request, tagged, Api};
use crate::{
    model::{Outcome, Problem, Space},
    search::Search,
};
use axum::{
    extract::Request,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Query {
    q: String,
    #[serde(default)]
    related: bool,
}

pub(super) async fn execute(
    api: &Api,
    space: Space,
    name: &str,
    request: Request,
) -> Outcome<Response> {
    if request.method() != "POST" {
        return Ok((StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, "POST")]).into_response());
    }
    if request.uri().query().is_some() {
        return Err(Problem::invalid("Send search terms in the request body."));
    }
    let service = request.extensions().get::<Search>().cloned();
    let query: Query = serde_json::from_value(request::limited_json(request, 4096).await?)
        .map_err(|_| Problem::invalid("Expected search text and an optional related flag."))?;
    let text = query.q.trim().replace(['“', '”'], "\"");
    if text.is_empty() || text.chars().count() > 512 || text.contains('\0') {
        return Err(Problem::invalid("Use 1 to 512 characters for search."));
    }
    let snapshot = api.snapshots.load(&api.store, space).await?;
    let revision = snapshot.revision;
    let related = query.related && !text.contains('"');
    let result = match service {
        Some(engine) => engine.query(name, snapshot, &text, related).await,
        None => Err(()),
    };
    let response = match result {
        Ok(Some(hits)) => {
            Json(json!({"engine":"meilisearch","revision":revision,"related":related,"hits":hits}))
                .into_response()
        }
        Ok(None) => (
            StatusCode::ACCEPTED,
            Json(json!({"status":"indexing","revision":revision})),
        )
            .into_response(),
        Err(()) => (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::CONTENT_TYPE, "application/problem+json")],
            Json(
                json!({"type":"about:blank","title":"Local search is unavailable.","status":503,
              "instance":format!("/api/v1/workspaces/{name}/search")}),
            ),
        )
            .into_response(),
    };
    Ok(tagged(response, revision))
}
