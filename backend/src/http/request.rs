use crate::model::{Outcome, Problem};
use axum::{
    body::to_bytes,
    extract::Request,
    http::{header, HeaderMap},
};
use serde_json::Value;

pub fn authorize(headers: &HeaderMap) -> Outcome<()> {
    let forbidden = || Problem(403, "Local requests only.".into());
    let host = headers
        .get(header::HOST)
        .and_then(|s| s.to_str().ok())
        .ok_or_else(forbidden)?;
    if !matches!(
        host,
        "localhost:5186"
            | "127.0.0.1:5186"
            | "localhost:5187"
            | "127.0.0.1:5187"
            | "127.0.0.1:5188"
    ) || headers
        .get("sec-fetch-site")
        .is_some_and(|site| site == "cross-site")
    {
        return Err(forbidden());
    }
    for origin in headers.get_all(header::ORIGIN) {
        let local = *origin == format!("http://{host}");
        let proxy = host.ends_with(":5187")
            && (origin == "http://localhost:5186"
                || origin == "http://127.0.0.1:5186"
                || origin == "http://127.0.0.1:5280");
        if !local && !proxy {
            return Err(forbidden());
        }
    }
    Ok(())
}

pub fn require_revision(headers: &HeaderMap) -> Outcome<String> {
    let tag = headers
        .get(header::IF_MATCH)
        .ok_or_else(|| Problem(428, "Send the latest workspace ETag with If-Match.".into()))?;
    tag.to_str()
        .map(str::to_owned)
        .map_err(|_| Problem(400, "Invalid If-Match.".into()))
}

pub async fn read_json(request: Request) -> Outcome<Value> {
    limited_json(request, 8_000_000).await
}

pub async fn limited_json(request: Request, limit: usize) -> Outcome<Value> {
    let mime = request
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|s| s.to_str().ok())
        .and_then(|s| s.split(';').next())
        .unwrap_or("")
        .trim();
    if !mime.eq_ignore_ascii_case("application/json") {
        return Err(Problem(415, "Send application/json.".into()));
    }
    let bytes = to_bytes(request.into_body(), limit)
        .await
        .map_err(|_| Problem(413, "Request body too large.".into()))?;
    serde_json::from_slice::<Value>(&bytes)
        .ok()
        .filter(Value::is_object)
        .ok_or_else(|| Problem(400, "Expected a JSON object.".into()))
}
