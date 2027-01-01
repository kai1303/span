use super::{request, tagged, Api};
use crate::mcp::Projections;
use crate::{
    model::{Outcome, Problem, Space},
    search::{Query, Reply, Search},
};
use axum::{
    extract::Request,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

pub(super) fn follow(
    api: &Api,
    space: Space,
    name: &'static str,
    engine: Search,
    projections: Projections,
) {
    let mut updates = api.snapshots.subscribe(space);
    let store = api.store.clone();
    let ai = api.ai.clone();
    tokio::spawn(async move {
        while updates.changed().await.is_ok() {
            // Collapse rapid writes and never keep the watch sender alive here.
            tokio::time::sleep(std::time::Duration::from_millis(40)).await;
            let Some(snapshot) = updates.borrow_and_update().clone() else {
                continue;
            };
            // A pristine workspace has nothing to warm. A revision that
            // deletes its last record still has to remove the old index.
            if snapshot.revision == 0 && snapshot.data.items.is_empty() {
                continue;
            }
            // Let the primary index start serving before scheduling the
            // separate public indexes. A newer write supersedes this warmup.
            engine.prewarm(name, snapshot.clone(), None).await;
            if updates.has_changed().unwrap_or(true) {
                continue;
            }
            let claims = if space == Space::Personal {
                ai.approved(&store).await.ok()
            } else {
                Some(json!([]))
            };
            projections
                .prewarm(
                    &engine,
                    name,
                    &snapshot,
                    claims
                        .as_ref()
                        .and_then(|v| v.as_array())
                        .map(Vec::as_slice),
                )
                .await;
        }
    });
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
    let request_revision = request.headers().get(header::IF_MATCH).cloned();
    let service = request.extensions().get::<Search>().cloned();
    let mut query: Query = serde_json::from_value(request::read_json(request).await?)
        .map_err(|_| Problem::invalid("Expected search text and an optional related flag."))?;
    if let Some(k) = &query.knowledge {
        // Dispatch already checks the role and workspace. Knowledge indexes use that full name.
        if !k.valid() {
            return Err(Problem::invalid("Invalid Knowledge projection."));
        }
    }
    query.q = query.q.trim().replace(['“', '”'], "\"");
    if !query.valid() {
        return Err(Problem::invalid("Invalid search text, filters or page."));
    }
    let snapshot = api.snapshots.load(&api.store, space).await?;
    let revision = snapshot.revision;
    if request_revision.is_some_and(|v| v != format!("\"{revision}\"")) {
        return Err(Problem(412, "Search results changed.".into()));
    }
    let related = query.related && (query.prepare || !query.q.is_empty()) && !query.q.contains('"');
    query.related = related;
    let result = match service {
        Some(engine) => engine.query(name, snapshot, query).await,
        None => Err(()),
    };
    let response = match result {
        Ok(Reply::Hits(mut page)) => {
            page["engine"] = json!("meilisearch");
            page["related"] = json!(related);
            page["revision"] = json!(revision);
            Json(page).into_response()
        }
        Ok(Reply::NeedProjection) => (
            StatusCode::ACCEPTED,
            Json(json!({"status":"projection","revision":revision})),
        )
            .into_response(),
        Ok(Reply::Indexing) => (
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

// Both MCP transports use this bounded resource. Never accept a caller's
// graph projection, workspace override or index name.
pub(super) async fn mcp(
    api: &Api,
    space: Space,
    name: &str,
    request: Request,
) -> Outcome<Response> {
    use crate::mcp::search::{execute, Find};
    if request.method() != "POST" {
        return Ok((StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, "POST")]).into_response());
    }
    if request.uri().query().is_some() {
        return Err(Problem::invalid("Send search terms in the request body."));
    }
    let engine = request
        .extensions()
        .get::<Search>()
        .cloned()
        .ok_or(Problem(502, "Search unavailable.".into()))?;
    let projections = request
        .extensions()
        .get::<Projections>()
        .cloned()
        .unwrap_or_default();
    let expected = request.headers().get(header::IF_MATCH).cloned();
    let input: Find = serde_json::from_value(request::limited_json(request, 32768).await?)
        .map_err(|_| Problem::invalid("Invalid Span search arguments."))?;
    input.validate().map_err(Problem::invalid)?;
    let snapshot = api.snapshots.load(&api.store, space).await?;
    let revision = snapshot.revision;
    if expected.is_some_and(|v| v != format!("\"{revision}\"")) {
        return Err(Problem(412, "Search results changed.".into()));
    }
    let claims = if input.with_graph() && space == Space::Personal {
        api.ai.approved(&api.store).await?
    } else {
        json!([])
    };
    let page = execute(
        &engine,
        &projections,
        name,
        &snapshot,
        input,
        claims
            .as_array()
            .ok_or(Problem(502, "Knowledge unavailable.".into()))?,
    )
    .await?;
    let response = match page {
        Some(page) => Json(page).into_response(),
        None => (
            StatusCode::ACCEPTED,
            Json(json!({"status":"indexing","revision":revision})),
        )
            .into_response(),
    };
    Ok(tagged(response, revision))
}

#[tokio::test]
#[ignore = "isolated ClickHouse, local Meilisearch and synthetic knowledge extraction"]
async fn mcp_knowledge_refresh() {
    use crate::{store::Store, sync::ai::knowledge::Change};
    use axum::body::{to_bytes, Body};
    use serde_json::Value;
    use std::time::Duration;
    let store = Store::new_calendar_fixture().await;
    let api = super::services(store.clone());
    let data = crate::model::Workspace {
        items: vec![
            json!({"id":"doc","title":"Plan","kind":"document","body":"Payment migration depends on Ledger."}),
            json!({"id":"m","title":"Payment migration","kind":"project"}),
            json!({"id":"ledger","title":"Ledger","kind":"service"}),
        ],
        ..Default::default()
    };
    store
        .append(Space::Personal, &Default::default(), &data)
        .await
        .unwrap();
    let run =
        json!({"schedule":false,"selection":{"agent":"codex","sources":[],"documents":["doc"]}});
    api.ai
        .knowledge(&store, 0, Change::Run(serde_json::from_value(run).unwrap()))
        .await
        .unwrap();
    let mut state = Value::Null;
    for _ in 0..120 {
        state = api.ai.read(&store).await.unwrap();
        if state["stage"] == "" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let id = state["knowledge"]["claims"][0]["id"].as_str().unwrap();
    let version = state["version"].as_u64().unwrap();
    let engine = Search::default();
    let projections = Projections::default();
    for (i, expected) in [0, 1, 0].into_iter().enumerate() {
        if i > 0 {
            let decision = serde_json::from_value(json!({"approve":i==1})).unwrap();
            api.ai
                .knowledge(
                    &store,
                    version + i as u64 - 1,
                    Change::Review(id.into(), decision),
                )
                .await
                .unwrap();
        }
        let mut page = Value::Null;
        for _ in 0..150 {
            let req = Request::builder()
                .method("POST")
                .header(header::CONTENT_TYPE, "application/json")
                .extension(engine.clone())
                .extension(projections.clone())
                .body(Body::from(
                    json!({"query":"type:project Ledger","scope":"knowledge"}).to_string(),
                ))
                .unwrap();
            let response = mcp(&api, Space::Personal, "personal", req).await.unwrap();
            if response.status() == 200 {
                page =
                    serde_json::from_slice(&to_bytes(response.into_body(), 32768).await.unwrap())
                        .unwrap();
                break;
            }
            assert_eq!(response.status(), 202);
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert_eq!(page["revision"], 1);
        assert_eq!(page["total"], expected);
        if expected == 1 {
            assert_eq!(page["items"][0]["snippet"], "Depends on Ledger")
        }
    }
    store.drop_calendar_fixture().await;
}
