use super::{request, tagged, Api, Resource};
use crate::{
    domain,
    model::{Outcome, Problem, Space},
};
use axum::{
    extract::Request,
    http::{header, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

pub(super) fn check_revision(tag: &str, revision: u64) -> Outcome<()> {
    if tag != format!("\"{revision}\"") {
        return Err(Problem(
            412,
            "Workspace changed in another tab. Reload before saving.".into(),
        ));
    }
    Ok(())
}

pub(super) async fn execute(
    api: &Api,
    space: Space,
    resource: Resource<'_>,
    request: Request,
) -> Outcome<Response> {
    let method = request.method().clone();
    let uri = request.uri().clone();
    let tag = request::require_revision(request.headers())?;
    let input = if method == Method::DELETE {
        json!({})
    } else {
        request::read_json(request).await?
    };

    // Read bodies before acquiring the lock so slow clients cannot block other writers.
    let _guard = api.writer.lock().await;
    let old = api.snapshots.load(&api.store, space).await?;
    check_revision(&tag, old.revision)?;
    let mut data = old.data.clone();
    let count = match resource {
        Resource::Imports => Some(domain::import_all(&mut data, input)?),
        Resource::Records { kind, id } => {
            domain::change(&mut data, kind, id, method.as_str(), input)?;
            None
        }
        Resource::Answers | Resource::Workspace | Resource::Activity { .. } => {
            unreachable!("Read-only resource")
        }
    };
    let revision = api.store.append(space, &old, &data).await?;
    let response = if let Some(count) = count {
        Json(json!({"revision":revision,"count":count})).into_response()
    } else if method == Method::DELETE {
        StatusCode::NO_CONTENT.into_response()
    } else if method == Method::POST {
        let location = format!("{}/{}", uri.path(), data.items[0]["id"].as_str().unwrap());
        (
            StatusCode::CREATED,
            [(header::LOCATION, location)],
            Json(&data.items[0]),
        )
            .into_response()
    } else {
        Json(&data.items[0]).into_response()
    };
    api.snapshots.remember(space, revision, data).await;
    Ok(tagged(response, revision))
}

#[test]
fn stale_or_weak_tags_do_not_authorize_overwrites() {
    for tag in ["*", "W/\"7\"", "\"6\""] {
        assert_eq!(check_revision(tag, 7).unwrap_err().0, 412);
    }
    check_revision("\"7\"", 7).unwrap();
}
