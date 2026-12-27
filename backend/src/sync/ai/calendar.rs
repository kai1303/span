use super::{sources::INVALID, Result};
use crate::{
    store::Store,
    sync::{
        apps::{
            model::{row, Row},
            providers::str_at,
        },
        engine::Checkpoint,
        now, stream,
    },
};
use chrono::{DateTime, NaiveDate};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

// Best effort filtering of common invitation boilerplate, never fetch embedded resources.
fn agenda(raw: &str) -> String {
    static MARKUP: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?is)<!--.*?-->|<script\b[^>]*>.*?</script>|<style\b[^>]*>.*?</style>|<[^>]*>")
            .unwrap()
    });
    static CONTACT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)(?:\b(?:https?://|www\.|mailto:|tel:|meet\.google\.com/|zoom\.us/)\S+|\S+@\S+|\b(?:meeting\s*(?:id|code)|access\s*code|pass(?:code|word)|pin|dial[- ]?in)\b[^\n]*|\+?\d[\d ().-]{7,}\d)"
    ).unwrap()
    });
    let text = raw
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&#64;", "@")
        .replace("&quot;", "\"")
        .replace("&#39;", "'");
    let plain = MARKUP.replace_all(&text, "\n");
    let clean = CONTACT.replace_all(&plain, " ");
    clean.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn excerpt(v: &Value) -> String {
    let mut parts = vec![];
    if !str_at(v, "/details/conference").is_empty() {
        parts.push("Video conferencing available.".to_owned());
    } else if !str_at(v, "/details/location").is_empty() {
        parts.push("Location provided in invitation.".to_owned());
    }
    let description = agenda(str_at(v, "/details/description"));
    if !description.is_empty() {
        parts.push(description);
    }
    let text = parts.join(" ");
    let total = text.chars().count();
    if total <= 1400 {
        return text;
    }
    // Keep closing prep instructions even when an invitation starts with long boilerplate.
    format!(
        "{} … {}",
        text.chars().take(960).collect::<String>(),
        text.chars().skip(total - 437).collect::<String>()
    )
}

pub(super) fn interview(record: &Value) -> bool {
    let title = str_at(record, "/title").to_lowercase().replace('_', " ");
    let notes = str_at(record, "/excerpt").to_lowercase();
    title
        .split(|c: char| !c.is_alphanumeric())
        .any(|word| word == "interview")
        && ![
            "cancelled",
            "canceled",
            "rescheduled from",
            "hold",
            "reminder",
            "no prep",
            "declined",
            "debrief",
            "out of office",
        ]
        .iter()
        .any(|term| title.contains(term))
        && ![
            "no prep",
            "nothing to prepare",
            "interview has been cancelled",
            "interview has been canceled",
        ]
        .iter()
        .any(|term| notes.contains(term))
}

fn upcoming(v: &Value, at: i64, details: bool) -> Option<(i64, Row)> {
    // Exclude older cached records with unknown visibility, too.
    if !matches!(str_at(v, "/visibility"), "default" | "public") {
        return None;
    }
    if v["status"] == "cancelled"
        || v["details"]["attendees"].as_array().is_some_and(|guests| {
            guests
                .iter()
                .any(|g| g["self"] == true && g["response"] == "declined")
        })
    {
        return None;
    }
    let start = str_at(v, "/start");
    let timestamp = if v["all_day"] == true {
        NaiveDate::parse_from_str(start, "%Y-%m-%d")
            .ok()?
            .and_hms_opt(0, 0, 0)?
            .and_utc()
            .timestamp()
    } else {
        DateTime::parse_from_rfc3339(start).ok()?.timestamp()
    };
    if timestamp < at {
        return None;
    }
    let mut event = row(
        str_at(v, "/title"),
        vec![start.into(), str_at(v, "/end").into()],
        str_at(v, "/details/original"),
    );
    if details {
        event.body = excerpt(v);
    }
    Some((timestamp, event))
}
pub(super) async fn events(
    store: &Store,
    account: &str,
    settings: &Value,
    details: bool,
) -> Result<Vec<Row>> {
    let mut events = vec![];
    let at = now();
    for id in settings["selected"].as_array().ok_or(INVALID)? {
        let (_, _, items) = store
            .stream::<Checkpoint>(&stream(account, id.as_str().ok_or(INVALID)?))
            .await
            .map_err(|_| INVALID)?;
        for (_, value) in items {
            let v: Value = serde_json::from_str(&value).map_err(|_| INVALID)?;
            if let Some(event) = upcoming(&v, at, details) {
                events.push(event);
            }
        }
    }
    events.sort_by_key(|(t, _)| *t);
    Ok(events.into_iter().take(6).map(|(_, row)| row).collect())
}
#[test]
fn only_upcoming_visible_events() {
    let mut v = serde_json::json!({"start":"2029-01-01T10:00:00Z","title":"Sync","details":{"description":"secret","attendees":["secret"]}});
    assert!(upcoming(&v, 0, true).is_none());
    v["visibility"] = "private".into();
    assert!(upcoming(&v, 0, true).is_none());
    v["visibility"] = "default".into();
    let (t, r) = upcoming(&v, 0, false).unwrap();
    assert!(!serde_json::to_string(&r).unwrap().contains("secret"));
    assert!(upcoming(&v, t + 1, true).is_none());
}

#[test]
fn details_are_opt_in_and_bounded() {
    let mut event = serde_json::json!({"visibility":"public","title":"Interview","start":"2030-01-01T12:00:00Z","details":{
        "description":"<p>Discuss&nbsp;delivery &amp; hiring</p><a href='https://secret'>Read spec</a><script>secret</script> Contact secret@example.org\nPasscode: secret\nhttps://example.org/secret +1 (800) 555-0101",
        "conference":"https://secret","organizer":"secret","location":"secret","attendees":[{"name":"secret","self":false,"response":"declined"}]}});
    assert!(upcoming(&event, 0, false).unwrap().1.body.is_empty());
    let row = upcoming(&event, 0, true).unwrap().1;
    assert_eq!(
        row.body,
        "Video conferencing available. Discuss delivery & hiring Read spec Contact"
    );
    assert!(!serde_json::to_string(&row).unwrap().contains("secret"));
    event["details"]["description"] = format!("{} Prepare a demo", "文".repeat(4000)).into();
    let body = upcoming(&event, 0, true).unwrap().1.body;
    assert_eq!(body.chars().count(), 1400);
    assert!(body.ends_with("Prepare a demo"));
    event["details"]["attendees"][0]["self"] = true.into();
    assert!(upcoming(&event, 0, true).is_none());
    event["visibility"] = "confidential".into();
    event["details"]["attendees"] = Value::Null;
    assert!(upcoming(&event, 0, true).is_none());
}
