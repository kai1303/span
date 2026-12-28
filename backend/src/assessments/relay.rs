use super::*;
use crate::store::{Invitations, Store};
use axum::{
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderMap, Method, StatusCode as Status},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use chrono::Utc;
use serde_json::json;
use std::sync::Arc;
use tokio::sync::Mutex;

type Result<T> = std::result::Result<T, Status>;
#[derive(Clone)]
struct Relay {
    key: String,
    db: Invitations,
    gate: Arc<Mutex<()>>,
}

pub(super) async fn serve(
    store: Option<&Store>,
    key: String,
    port: u16,
) -> std::io::Result<tokio::task::JoinHandle<()>> {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let db = Invitations::open(store)
        .await
        .map_err(|_| std::io::Error::other("Cannot prepare invitation storage"))?;
    let app = Router::new()
        .route("/", get(asset))
        .route(
            "/span-64.png",
            get(|| async {
                (
                    [("content-type", "image/png")],
                    include_bytes!("../../../public/span-64.png").as_slice(),
                )
            }),
        )
        .route("/assessment.js", get(asset))
        .route("/assessment.css", get(asset))
        .route("/v1/form", get(form).post(form))
        .route("/v1/requests/{subject}", get(manager).post(manager))
        .route("/v1/requests/{subject}/{id}", get(manager).delete(manager))
        .layer(DefaultBodyLimit::max(128 * 1024))
        .layer(middleware::from_fn(headers))
        .with_state(Relay {
            key,
            db,
            gate: Arc::default(),
        });
    Ok(tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    }))
}

async fn headers(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    for (key,value) in [
        ("cache-control","no-store"),
        ("referrer-policy","no-referrer"),
        ("x-content-type-options","nosniff"),
        ("content-security-policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    ] {response.headers_mut().insert(key,value.parse().unwrap());}
    response
}

async fn asset(uri: axum::http::Uri) -> Result<Response> {
    let (file, mime) = match uri.path() {
        "/" => ("assessment.html", "text/html; charset=utf-8"),
        "/assessment.js" => ("assessment.js", "text/javascript"),
        "/assessment.css" => ("assessment.css", "text/css"),
        _ => return Err(Status::NOT_FOUND),
    };
    let data = tokio::fs::read(format!("backend/target/assessment/{file}"))
        .await
        .map_err(|_| Status::SERVICE_UNAVAILABLE)?;
    Ok(([("content-type", mime)], data).into_response())
}

fn bearer(headers: &HeaderMap) -> Result<&str> {
    headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .filter(|v| valid_key(v))
        .ok_or(Status::UNAUTHORIZED)
}

async fn form(
    State(relay): State<Relay>,
    headers: HeaderMap,
    method: Method,
    body: Option<Json<Value>>,
) -> Result<Json<Value>> {
    let digest = hash(bearer(&headers)?);
    if method == Method::POST && !body.as_ref().is_some_and(|v| valid_answers(&v.0)) {
        return Err(Status::UNPROCESSABLE_ENTITY);
    }
    let guard = relay.gate.clone().lock_owned().await;
    let mut row = relay
        .db
        .read(None, Some(&digest))
        .await
        .map_err(|_| Status::SERVICE_UNAVAILABLE)?
        .pop()
        .filter(|r| r.stage == 1 && r.expires > Utc::now().timestamp())
        .ok_or(Status::GONE)?;
    if method != Method::POST {
        return Ok(Json(json!({"quarter":row.quarter,"expires":row.expires})));
    }
    row.stage = 2;
    row.answers = body.map(|v| v.0);
    persist(relay, guard, row).await?;
    Ok(Json(json!({"submitted":true})))
}

// Finish the append under the gate even if the browser disconnects mid-write.
async fn persist(
    relay: Relay,
    guard: tokio::sync::OwnedMutexGuard<()>,
    row: Invitation,
) -> Result<()> {
    tokio::spawn(async move {
        let _guard = guard;
        relay.db.append(&row).await
    })
    .await
    .map_err(|_| Status::SERVICE_UNAVAILABLE)?
    .map_err(|_| Status::SERVICE_UNAVAILABLE)
}

fn summary(row: &Invitation) -> Value {
    json!({"id":row.id,"digest":row.digest,"quarter":row.quarter,"expires":row.expires,"submitted":row.stage==2})
}

async fn manager(
    State(relay): State<Relay>,
    Path(path): Path<std::collections::HashMap<String, String>>,
    headers: HeaderMap,
    method: Method,
    body: Option<Json<Value>>,
) -> Result<Response> {
    if hash(bearer(&headers)?) != hash(&relay.key) {
        return Err(Status::UNAUTHORIZED);
    }
    let subject = &path["subject"];
    if !valid_key(subject) {
        return Err(Status::BAD_REQUEST);
    }
    let guard = relay.gate.clone().lock_owned().await;
    let now = Utc::now().timestamp();
    let rows = relay
        .db
        .read(Some(subject), None)
        .await
        .map_err(|_| Status::SERVICE_UNAVAILABLE)?
        .into_iter()
        .filter(|r| r.stage == 2 || r.expires > now)
        .collect::<Vec<_>>();
    if let Some(id) = path.get("id") {
        let mut row = rows
            .into_iter()
            .find(|r| &r.id == id)
            .ok_or(Status::NOT_FOUND)?;
        if method == Method::DELETE {
            let expected = if row.stage == 2 {
                "\"submitted\""
            } else {
                "\"pending\""
            };
            if !headers.get("if-match").is_some_and(|v| v == expected) {
                return Err(Status::PRECONDITION_FAILED);
            }
            row.stage = 3;
            row.answers = None;
            persist(relay, guard, row).await?;
            return Ok(Status::NO_CONTENT.into_response());
        }
        return Ok(Json(
            json!({"quarter":row.quarter,"answers":row.answers.ok_or(Status::CONFLICT)?}),
        )
        .into_response());
    }
    if method != Method::POST {
        return Ok(Json(rows.iter().map(summary).collect::<Vec<_>>()).into_response());
    }
    let input = body.ok_or(Status::BAD_REQUEST)?.0;
    let quarter = input["quarter"]
        .as_str()
        .filter(|q| valid_quarter(q))
        .ok_or(Status::BAD_REQUEST)?;
    if rows.iter().any(|r| r.quarter == quarter) {
        return Err(Status::CONFLICT);
    }
    let token = secret();
    let row = Invitation {
        id: Uuid::new_v4().simple().to_string(),
        subject: subject.clone(),
        digest: hash(&token),
        quarter: quarter.into(),
        stage: 1,
        expires: now + 14 * 86400,
        answers: None,
    };
    let mut result = summary(&row);
    result["token"] = token.into();
    persist(relay, guard, row).await?;
    Ok((Status::CREATED, Json(result)).into_response())
}
