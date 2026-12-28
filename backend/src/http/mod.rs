mod ai;
mod answers;
mod apps;
mod assessments;
#[cfg(test)]
mod automation_tests;
mod github;
mod grants;
mod integrations;
#[cfg(test)]
mod knowledge_tests;
mod list;
mod outbound;
mod request;
mod resource;
mod search;
#[cfg(test)]
mod tests;
mod write;

use crate::{
    model::{Outcome, Problem, Space},
    store::{Snapshots, Store},
};
use axum::{
    extract::{Request, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json, Router,
};
use resource::Resource;
use serde_json::json;
use std::sync::Arc;
use tokio::sync::Mutex;

#[derive(Clone)]
struct Api {
    ai: crate::sync::ai::Service,
    store: Store,
    snapshots: Arc<Snapshots>,
    writer: Arc<Mutex<()>>,
    calendar: crate::sync::Service,
    github: crate::sync::github::Service,
    apps: crate::sync::apps::Service,
    outbound: crate::sync::outbound::Service,
}

pub fn router(store: Store, contributor: Store) -> Router {
    use axum::routing::any;
    let ic = any(handle).with_state(services(contributor));
    Router::new()
        .route("/api/v1/workspaces/ic", ic.clone())
        .route("/api/v1/workspaces/ic/{*resource}", ic.clone())
        .route("/api/v1/workspaces/ic-example", ic.clone())
        .route("/api/v1/workspaces/ic-example/{*resource}", ic)
        .fallback(handle)
        .with_state(services(store))
        .layer(axum::Extension(crate::search::Search::default()))
}

fn services(store: Store) -> Api {
    Api {
        ai: crate::sync::ai::Service::scheduled(store.clone()),
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store,
        snapshots: Arc::default(),
        writer: Arc::default(),
    }
}

async fn handle(State(api): State<Api>, request: Request) -> Response {
    let uri = request.uri().clone();
    let mut response = dispatch(&api, request, &uri)
        .await
        .unwrap_or_else(|error| problem(error, uri.path()));
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

async fn dispatch(api: &Api, request: Request, uri: &axum::http::Uri) -> Outcome<Response> {
    request::authorize(request.headers())?;
    let tail = uri
        .path()
        .strip_prefix("/api/v1/workspaces/")
        .ok_or_else(|| Problem(404, "Unknown workspace.".into()))?;
    let (name, path) = tail.split_at(tail.find('/').unwrap_or(tail.len()));
    use crate::store::Role;
    let space = match (api.store.role, name) {
        (Role::Manager, "personal") | (Role::Contributor, "ic") => Space::Personal,
        (Role::Manager, "example") | (Role::Contributor, "ic-example") => Space::Example,
        _ => return Err(Problem(404, "Unknown workspace.".into())),
    };
    if path == "/search" {
        return search::execute(api, space, name, request).await;
    }
    if space == Space::Personal {
        if let Some(path) = path
            .strip_prefix("/assessment-requests/")
            .filter(|_| name == "personal")
        {
            return assessments::execute(api, path, request).await;
        }
        if let Some(id) = path
            .strip_prefix("/integrations/access/")
            .filter(|_| name == "personal")
        {
            return grants::execute(api, id, request).await;
        }
        if path == "/action-outcomes" {
            if request.method() != "GET" {
                return Ok(
                    (StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, "GET")]).into_response()
                );
            }
            if uri.query().is_some() {
                return Err(Problem::invalid("Outcome checks do not accept filters."));
            }
            return Ok(Json(crate::outcomes::status(&api.store).await?).into_response());
        }
        if path == "/agents" {
            if request.method() != "GET" || uri.query().is_some() {
                return Err(Problem::invalid("Expected a GET for local agents."));
            }
            return Ok(Json(crate::agents::Agent::catalog()).into_response());
        }
        if let Some(path) = path.strip_prefix("/ai-sync") {
            return ai::execute(api, path, request).await;
        }
        if let Some(path) = path.strip_prefix("/integrations/google-calendar") {
            return integrations::execute(api, path, request).await;
        }
        if let Some(path) = path.strip_prefix("/integrations/github") {
            return github::execute(api, path, request).await;
        }
        if let Some(path) = path.strip_prefix("/integrations/apps") {
            return apps::execute(api, path, request).await;
        }
        if let Some(path) = path.strip_prefix("/outbound") {
            return outbound::execute(api, path, request).await;
        }
    }
    let resource = Resource::parse(path)?;
    let allow = resource.allowed();
    if !allow.split(", ").any(|method| request.method() == method) {
        let mut response = problem(Problem(405, "Unsupported method.".into()), uri.path());
        response
            .headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static(allow));
        return Ok(response);
    }
    if matches!(resource, Resource::Answers) {
        return answers::create(request, api.store.role, space).await;
    }
    if request.method() == "GET" {
        read(api, space, resource, request).await
    } else {
        write::execute(api, space, resource, request).await
    }
}

async fn read(
    api: &Api,
    space: Space,
    resource: Resource<'_>,
    request: Request,
) -> Outcome<Response> {
    let snapshot = api.snapshots.load(&api.store, space).await?;
    let rows = &snapshot.data.items;
    let tag = format!("\"{}\"", snapshot.revision);
    let mut response = match resource {
        Resource::OwnershipChanges => {
            if request.uri().query().is_some() {
                return Err(Problem::invalid("Ownership changes do not accept filters."));
            }
            let history = api
                .store
                .ownership_changes(space, snapshot.revision)
                .await?;
            Json(crate::domain::ownership::visible(rows, history)).into_response()
        }
        Resource::TaskTransitions => {
            let mut transitions = api.store.task_transitions(space, snapshot.revision).await?;
            let visible = crate::domain::activity::reportable_tasks(rows);
            transitions.retain(|id, _| visible.contains(id.as_str()));
            Json(transitions).into_response()
        }
        Resource::Workspace => Json(&*snapshot).into_response(),
        Resource::Records { kind, id: None } => list::list(request.uri(), rows, kind)?,
        Resource::Records { kind, id: Some(id) } | Resource::Activity { kind, id } => {
            let record = rows
                .iter()
                .find(|row| row["kind"] == kind && row["id"] == id)
                .ok_or_else(|| Problem(404, "Record not found.".into()))?;
            if matches!(resource, Resource::Activity { .. }) {
                Json(api.store.activity(space, id, snapshot.revision).await?).into_response()
            } else {
                Json(record).into_response()
            }
        }
        Resource::Rejections
        | Resource::Scenarios
        | Resource::Comparisons
        | Resource::Reversals
        | Resource::Imports
        | Resource::Answers
        | Resource::NotificationReads => {
            unreachable!("Write only")
        }
    };
    if request
        .headers()
        .get_all(header::IF_NONE_MATCH)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(','))
        .map(str::trim)
        .any(|v| v == "*" || v.trim_start_matches("W/") == tag)
    {
        response = StatusCode::NOT_MODIFIED.into_response();
    }
    Ok(tagged(response, snapshot.revision))
}

fn tagged(mut response: Response, revision: u64) -> Response {
    response
        .headers_mut()
        .insert(header::ETAG, format!("\"{revision}\"").parse().unwrap());
    response
}

fn problem(Problem(code, message): Problem, instance: &str) -> Response {
    let status = StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let title = match code {
        503 => "Cannot reach ClickHouse. Start npm run db and retry.",
        500.. => "Internal server error.",
        _ => &message,
    };
    (
        status,
        [(header::CONTENT_TYPE, "application/problem+json")],
        Json(json!({
            "type":"about:blank","title":title,"status":status.as_u16(),"instance":instance
        })),
    )
        .into_response()
}
