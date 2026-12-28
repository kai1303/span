use super::*;
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
use axum::{
    http::Method,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;
use std::{sync::OnceLock, time::Duration};

struct Connection {
    url: String,
    key: String,
    local: bool,
    http: reqwest::Client,
}
static CONNECTION: OnceLock<Connection> = OnceLock::new();

pub async fn connect(store: &Store) {
    let isolated = store.isolated();
    let (url, key, local) = if !isolated && std::env::var_os("SPAN_ASSESSMENT_URL").is_some() {
        let url = std::env::var("SPAN_ASSESSMENT_URL").unwrap_or_default();
        let key = std::env::var("SPAN_ASSESSMENT_KEY").unwrap_or_default();
        let Ok(origin) = url::Url::parse(&url) else {
            return;
        };
        if origin.scheme() != "https"
            || origin.origin().ascii_serialization() != url.trim_end_matches('/')
            || !valid_key(&key)
        {
            return;
        }
        (origin.origin().ascii_serialization(), key, false)
    } else {
        let port = if isolated { 5191 } else { 5190 };
        let key = secret();
        if relay::serve(Some(store), key.clone(), port).await.is_err() {
            eprintln!("Local assessment preview unavailable. Check the relay port and ClickHouse.");
            return;
        }
        (format!("http://127.0.0.1:{port}"), key, true)
    };
    let http = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .no_proxy()
        .build()
        .expect("assessment client");
    let _ = CONNECTION.set(Connection {
        url,
        key,
        local,
        http,
    });
}

fn unavailable() -> Problem {
    Problem(
        424,
        "Could not reach the assessment relay. Check its configuration.".into(),
    )
}

pub async fn execute(
    person: &Value,
    id: Option<&str>,
    method: Method,
    input: Value,
) -> Outcome<Response> {
    let connection = CONNECTION.get().ok_or_else(unavailable)?;
    let subject = hash(&format!("span/person/{}", person["id"].as_str().unwrap()));
    let mut url = format!("{}/v1/requests/{subject}", connection.url);
    if let Some(id) = id {
        if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Problem::invalid("Invalid request."));
        }
        url.push('/');
        url.push_str(id);
    }
    let reviews = person["skillReviews"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let mut req = connection
        .http
        .request(method.clone(), url)
        .bearer_auth(&connection.key);
    if method == Method::POST {
        let quarter = input["quarter"]
            .as_str()
            .filter(|q| valid_quarter(q))
            .ok_or_else(|| Problem::invalid("Choose a quarter."))?;
        if reviews.iter().any(|r| {
            r["quarter"] == quarter
                && r["ratings"]
                    .as_object()
                    .is_some_and(|rs| rs.values().any(|s| s.get("self").is_some()))
        }) {
            return Err(Problem::invalid("This quarter already has self-ratings."));
        }
        req = req.json(&json!({"quarter":quarter}));
    }
    if method == Method::DELETE {
        let imported = reviews.iter().any(|r| r["submission"].as_str() == id);
        req = req.header(
            "If-Match",
            if imported {
                "\"submitted\""
            } else {
                "\"pending\""
            },
        );
    }
    let result = req.send().await.map_err(|_| unavailable())?;
    let status = result.status();
    match status.as_u16() {
        204 => return Ok(status.into_response()),
        200 | 201 => {}
        404 | 409 | 412 => {
            return Err(Problem(
                409,
                "Invitation changed. Refresh the assessment requests.".into(),
            ))
        }
        _ => return Err(unavailable()),
    }
    let mut data: Value = result.json().await.map_err(|_| unavailable())?;
    if method == Method::POST {
        data.as_object_mut()
            .ok_or_else(unavailable)?
            .remove("digest");
        let token = data["token"].take();
        let token = token
            .as_str()
            .filter(|t| valid_key(t))
            .ok_or_else(unavailable)?;
        data["link"] = format!("{}/#{}", connection.url, token).into();
        data["local"] = connection.local.into();
    } else if id.is_some() {
        if !reviews.iter().any(|r| {
            r["quarter"] == data["quarter"]
                && r["ratings"]
                    .as_object()
                    .is_some_and(|rs| rs.values().any(|s| s.get("manager").is_some()))
        }) {
            return Err(Problem(
                409,
                "Save your manager ratings before comparing.".into(),
            ));
        }
        if !valid_answers(&data["answers"]) {
            return Err(unavailable());
        }
    } else {
        let rows = data.as_array().ok_or_else(unavailable)?;
        data = json!({"local":connection.local,"requests":rows.iter().map(|r|json!({
            "id":r["id"],"quarter":r["quarter"],"submitted":r["submitted"],"expires":r["expires"]
        })).collect::<Vec<_>>()});
    }
    Ok((status, Json(data)).into_response())
}

// Only a hosted, still-open invitation for this team member can be emailed.
pub fn invitation_token(link: &str) -> Option<&str> {
    let connection = CONNECTION.get()?;
    if connection.local {
        return None;
    }
    link.strip_prefix(&format!("{}/#", connection.url))
        .filter(|key| valid_key(key))
}

pub async fn pending(person: &str, quarter: &str, token: &str) -> Outcome<bool> {
    let connection = CONNECTION.get().ok_or_else(unavailable)?;
    let subject = hash(&format!("span/person/{person}"));
    let rows: Vec<Value> = connection
        .http
        .get(format!("{}/v1/requests/{subject}", connection.url))
        .bearer_auth(&connection.key)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| unavailable())?
        .json()
        .await
        .map_err(|_| unavailable())?;
    let digest = hash(token);
    Ok(rows
        .iter()
        .any(|r| r["quarter"] == quarter && r["submitted"] == false && r["digest"] == digest))
}
