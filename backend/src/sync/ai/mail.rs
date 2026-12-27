use super::{sources::INVALID, Result};
use crate::sync::apps::{
    gmail::{label_id, thread_row},
    model::{Options, Row},
    providers::{list, read, str_at},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::HashSet;
const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

// Exclude files and nested attached messages. HTML-only mail uses Gmail's text snippet.
fn plain(part: &Value, depth: u8) -> Option<String> {
    if depth > 5 || !str_at(part, "/filename").is_empty() || !part["body"]["attachmentId"].is_null()
    {
        return None;
    }
    if part["headers"].as_array().is_some_and(|hs| {
        hs.iter().any(|h| {
            str_at(h, "/name").eq_ignore_ascii_case("Content-Disposition")
                && str_at(h, "/value").to_lowercase().contains("attachment")
        })
    }) {
        return None;
    }
    match str_at(part, "/mimeType") {
        "text/plain" => {
            let bytes = URL_SAFE_NO_PAD
                .decode(str_at(part, "/body/data").trim_end_matches('='))
                .ok()?;
            let text = String::from_utf8(bytes).ok()?;
            if text.trim().is_empty() {
                return None;
            }
            Some(text.chars().take(1400).collect())
        }
        kind if kind.starts_with("multipart/") => part["parts"]
            .as_array()?
            .iter()
            .find_map(|child| plain(child, depth + 1)),
        _ => None,
    }
}
pub(super) async fn messages(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let get = |path: &str| http.get(format!("{API}/{path}")).bearer_auth(key);
    let profile = read(get("profile").query(&[("fields", "emailAddress")])).await?;
    if o.email.is_empty() || !str_at(&profile, "/emailAddress").eq_ignore_ascii_case(&o.email) {
        return Err("Sign in with the connected Gmail account.");
    }
    let labels = read(get("labels").query(&[("fields", "labels(id,name,type)")])).await?;
    let label = label_id(&labels, o.label.trim())?;
    let page = read(get("messages").query(&[
        ("maxResults", "6"),
        ("labelIds", label),
        ("fields", "messages(id,threadId)"),
    ]))
    .await?;
    if page == json!({}) {
        return Ok(vec![]);
    }
    let mut rows = vec![];
    let mut seen = HashSet::new();
    for item in list(&page, "/messages")?.iter().take(6) {
        let id = str_at(item, "/id");
        let thread = str_at(item, "/threadId");
        if [id, thread]
            .iter()
            .any(|v| v.is_empty() || v.len() > 64 || !v.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Err(INVALID);
        }
        if !seen.insert(thread) {
            continue;
        }
        let msg = read(get(&format!("messages/{id}")).query(&[
            ("format", "full"),
            (
                "fields",
                "id,threadId,labelIds,internalDate,snippet,payload",
            ),
        ]))
        .await?;
        if msg["id"] != id || msg["threadId"] != thread {
            return Err(INVALID);
        }
        if let Some(mut row) = thread_row(&json!({"id":thread,"messages":[msg]}), thread, label, o)?
        {
            row.body = plain(&msg["payload"], 0)
                .unwrap_or_else(|| str_at(&msg, "/snippet").chars().take(500).collect());
            rows.push(row);
        }
    }
    Ok(rows)
}
#[test]
fn skips_attachments() {
    let payload = json!({"mimeType":"multipart/mixed","parts":[{"mimeType":"text/plain","filename":"secret.txt","body":{"data":"c2VjcmV0"}},{"mimeType":"text/plain","body":{"data":"aGVsbG8="}}]});
    assert_eq!(plain(&payload, 0).as_deref(), Some("hello"));
}
