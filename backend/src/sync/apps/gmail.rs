#[cfg(not(test))]
use super::providers::read;
use super::{
    model::{row, Options, Row},
    providers::{flag, list, str_at, Result, INVALID},
};
use reqwest::Client;
use serde_json::Value;
use std::collections::HashSet;
#[cfg(test)]
use tests::read;

const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";
const LABEL: &str = "Check the Gmail label name. Drafts, spam and trash are excluded.";

pub(in crate::sync) fn label_id<'a>(labels: &'a Value, name: &str) -> Result<&'a str> {
    let rows = list(labels, "/labels")?;
    let item = rows
        .iter()
        .find(|v| str_at(v, "/name") == name)
        .or_else(|| {
            rows.iter()
                .find(|v| v["type"] == "system" && str_at(v, "/name").eq_ignore_ascii_case(name))
        })
        .ok_or(LABEL)?;
    match str_at(item, "/id") {
        "" | "DRAFT" | "SPAM" | "TRASH" => Err(LABEL),
        id => Ok(id),
    }
}
fn thread_id(v: &Value) -> Result<&str> {
    let id = str_at(v, "/id");
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(INVALID);
    }
    Ok(id)
}
fn header(m: &Value, key: &str) -> String {
    m.pointer("/payload/headers")
        .and_then(Value::as_array)
        .and_then(|hs| {
            hs.iter()
                .find(|h| str_at(h, "/name").eq_ignore_ascii_case(key))
        })
        .map(|h| {
            str_at(h, "/value")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        })
        .unwrap_or_default()
}
pub(in crate::sync) fn thread_row(
    thread: &Value,
    id: &str,
    label: &str,
    o: &Options,
) -> Result<Option<Row>> {
    if thread_id(thread)? != id {
        return Err(INVALID);
    }
    let mut latest = None;
    let mut unread = false;
    for m in list(thread, "/messages")? {
        if m.get("labelIds").is_none() {
            continue;
        }
        let labels = list(m, "/labelIds")?;
        if !labels.iter().any(|l| l == label)
            || labels
                .iter()
                .any(|l| matches!(l.as_str(), Some("SPAM" | "TRASH" | "DRAFT")))
        {
            continue;
        }
        unread |= labels.iter().any(|l| l == "UNREAD");
        let time = str_at(m, "/internalDate").parse::<i64>().ok().or_else(|| {
            chrono::DateTime::parse_from_rfc2822(&header(m, "Date"))
                .ok()
                .map(|date| date.timestamp_millis())
        });

        if latest.is_none_or(|(t, _)| time >= t) {
            latest = Some((time, m))
        }
    }
    let Some((time, m)) = latest else {
        return Ok(None);
    };
    let title = header(m, "Subject");
    let [sender, date, status] = o.fields;
    let mut detail = vec![];
    if sender {
        detail.push(header(m, "From"))
    }
    if date {
        if let Some(instant) = time.and_then(chrono::DateTime::from_timestamp_millis) {
            detail.push(
                instant
                    .with_timezone(&chrono::Local)
                    .format("%b %-d, %Y · %H:%M")
                    .to_string(),
            )
        }
    }
    detail.push(flag(status && unread, "Unread"));
    let mut url = url::Url::parse("https://mail.google.com/mail/").unwrap();
    url.query_pairs_mut().append_pair("authuser", &o.email);
    url.set_fragment(Some(&format!("all/{id}")));
    Ok(Some(row(
        if title.is_empty() {
            "(No subject)"
        } else {
            &title
        },
        detail,
        url.as_str(),
    )))
}

pub async fn fetch(http: &Client, access: &str, o: &mut Options) -> Result<Vec<Row>> {
    let get = |path: &str| http.get(format!("{API}/{path}")).bearer_auth(access);
    let profile = read(get("profile").query(&[("fields", "emailAddress")])).await?;
    let email = str_at(&profile, "/emailAddress").to_ascii_lowercase();
    if !email.contains('@')
        || email.len() > 254
        || email.chars().any(char::is_control)
        || (!o.email.is_empty() && o.email != email)
    {
        return Err("Check the connected Gmail account.");
    }
    o.email = email;
    let labels = read(get("labels").query(&[("fields", "labels(id,name,type)")])).await?;
    let label = label_id(&labels, o.label.trim())?;
    let page = read(get("threads").query(&[
        ("labelIds", label),
        ("maxResults", "25"),
        ("fields", "threads(id)"),
    ]))
    .await?;
    if page.get("threads").is_none() && page.as_object().is_some_and(|v| v.is_empty()) {
        return Ok(vec![]);
    }
    let mut seen = HashSet::new();
    let mut rows = vec![];
    for item in list(&page, "/threads")?.iter().take(25) {
        let id = thread_id(item)?;
        if !seen.insert(id) {
            continue;
        }
        let mut request = get(&format!("threads/{id}")).query(&[
            ("format", "metadata"),
            ("metadataHeaders", "Subject"),
            (
                "fields",
                "id,messages(labelIds,internalDate,payload(headers))",
            ),
        ]);
        if o.fields[1] {
            request = request.query(&[("metadataHeaders", "Date")])
        }
        if o.fields[0] {
            request = request.query(&[("metadataHeaders", "From")])
        }
        if let Some(row) = thread_row(&read(request).await?, id, label, o)? {
            rows.push(row)
        }
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    pub(super) async fn read(req: reqwest::RequestBuilder) -> Result<Value> {
        let req = req.build().unwrap();
        assert_eq!(req.method(), reqwest::Method::GET);
        assert_eq!(req.url().host_str(), Some("gmail.googleapis.com"));
        assert_eq!(req.headers()["authorization"], "Bearer fixture");
        let query = req.url().query_pairs().collect::<Vec<_>>();
        let param = |key: &str| query.iter().find(|(k, _)| k == key).unwrap().1.as_ref();
        assert!(!param("fields").contains("body"));
        Ok(match req.url().path() {
            "/gmail/v1/users/me/profile" => json!({"emailAddress":"Owner@example.org"}),
            "/gmail/v1/users/me/labels" => {
                json!({"labels":[{"id":"Label_9","name":"Team/Roadmap"}]})
            }
            "/gmail/v1/users/me/threads" => {
                assert_eq!(param("labelIds"), "Label_9");
                assert_eq!(param("maxResults"), "25");
                assert_eq!(param("fields"), "threads(id)");
                json!({"threads":[{"id":"1abc"},{"id":"1abc"}]})
            }
            "/gmail/v1/users/me/threads/1abc" => {
                assert_eq!(param("format"), "metadata");
                assert_eq!(
                    query
                        .iter()
                        .filter(|(k, _)| k == "metadataHeaders")
                        .map(|(_, v)| v.as_ref())
                        .collect::<Vec<_>>(),
                    vec!["Subject", "Date"]
                );
                json!({"id":"1abc","messages":[{},{"labelIds":["Label_9"],"payload":{"headers":[{"name":"Subject","value":"Release"},{"name":"Date","value":"Fri, 18 Dec 2026 11:30:00 +0000"}]}}]})
            }
            _ => panic!("unexpected Gmail request"),
        })
    }
    #[tokio::test]
    async fn gmail_transport_scopes_reads_and_verifies_identity() {
        let mut options = super::super::model::sample();
        options.label = "Team/Roadmap".into();
        options.fields = [false, true, true];
        let http = Client::new();
        let rows = fetch(&http, "fixture", &mut options).await.unwrap();
        assert_eq!(options.email, "owner@example.org");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].title, "Release");
        assert!(rows[0].detail.contains("2026"));
        options.email = "someone@example.org".into();
        assert!(fetch(&http, "fixture", &mut options).await.is_err());
    }
    #[test]
    fn gmail_selects_only_matching_metadata() {
        let mut o = super::super::model::sample();
        o.email = "owner+work@example.org".into();
        let msg = |label: &str, time: &str, subject: &str| json!({"labelIds":[label,"UNREAD"],"internalDate":time,"snippet":"private","payload":{"headers":[{"name":"from","value":"Alex"},{"name":"subject","value":subject}]}});
        let thread = json!({"id":"abc1","messages":[msg("INBOX","2","Review"),msg("SENT","4","private"),msg("INBOX","1","Old")]});
        let result = thread_row(&thread, "abc1", "INBOX", &o).unwrap().unwrap();
        assert_eq!(result.title, "Review");
        assert!(result.detail.contains("Alex") && result.detail.contains("Unread"));
        assert!(result.url.ends_with("owner%2Bwork%40example.org#all/abc1"));
        assert!(result.body.is_empty());
        assert!(!serde_json::to_string(&result).unwrap().contains("private"));
        o.fields = [false, false, true];
        assert_eq!(
            thread_row(&thread, "abc1", "INBOX", &o)
                .unwrap()
                .unwrap()
                .detail,
            "Unread"
        );
        assert!(thread_row(&thread, "abc1", "STARRED", &o)
            .unwrap()
            .is_none());
        assert!(thread_row(&thread, "bad", "INBOX", &o).is_err());
    }
    #[test]
    fn gmail_labels_are_not_search_expressions() {
        let labels = json!({"labels":[{"type":"system","name":"INBOX","id":"INBOX"},{"name":"Team/A","id":"Label_1"},{"name":"SPAM","id":"SPAM"}]});
        assert_eq!(label_id(&labels, "Inbox").unwrap(), "INBOX");
        assert_eq!(label_id(&labels, "Team/A").unwrap(), "Label_1");
        for name in ["SPAM", "in:anywhere", ""] {
            assert!(label_id(&labels, name).is_err())
        }
        assert!(thread_id(&json!({"id":"../profile"})).is_err())
    }
}
