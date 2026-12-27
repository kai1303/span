use super::{
    engine::{Failure, Result},
    google::{send, Feed},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use url::Url;

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Details {
    description: String,
    location: String,
    organizer: String,
    attendees: Vec<Guest>,
    original: String,
    conference: String,
    series: String,
    recurrence: Vec<String>,
}
#[derive(Serialize, Deserialize)]
struct Guest {
    name: String,
    email: String,
    response: String,
    #[serde(rename = "self")]
    is_self: bool,
}
fn text(v: &Value, max: usize) -> String {
    v.as_str()
        .unwrap_or_default()
        .trim()
        .chars()
        .take(max)
        .collect()
}
fn name(v: &Value) -> String {
    let display = text(&v["displayName"], 300);
    if display.is_empty() {
        text(&v["email"], 320)
    } else {
        display
    }
}
fn https(v: &Value) -> Option<String> {
    let s = v.as_str()?;
    let url = Url::parse(s).ok()?;
    (s.len() <= 4096
        && url.scheme() == "https"
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then(|| url.into())
}
fn rules(v: &Value) -> Vec<String> {
    v["recurrence"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|s| s.starts_with("RRULE:"))
        .take(4)
        .map(|s| s.chars().take(500).collect())
        .collect()
}
impl Details {
    pub(super) fn from_google(v: &Value) -> Self {
        let attendees = v["attendees"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|g| !name(g).is_empty())
            .take(250)
            .map(|g| Guest {
                name: name(g),
                email: text(&g["email"], 320),
                response: text(&g["responseStatus"], 24),
                is_self: g["self"] == true,
            })
            .collect();
        let conference = https(&v["hangoutLink"])
            .or_else(|| {
                v["conferenceData"]["entryPoints"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|e| e["entryPointType"] == "video")
                    .find_map(|e| https(&e["uri"]))
            })
            .unwrap_or_default();
        Self {
            description: text(&v["description"], 16384),
            location: text(&v["location"], 1200),
            organizer: name(&v["organizer"]),
            attendees,
            original: https(&v["htmlLink"]).unwrap_or_default(),
            conference,
            series: text(&v["recurringEventId"], 1024),
            recurrence: rules(v),
        }
    }
}
// Google expands instances separately from their parent recurrence rules.
impl Feed<'_> {
    pub(super) async fn load_rules(&self, items: &mut [Value]) -> Result<()> {
        let mut cache: HashMap<String, Vec<String>> = HashMap::new();
        for item in items {
            if item["status"] == "cancelled" {
                continue;
            }
            let series = text(&item["recurringEventId"], 1024);
            if matches!(series.as_str(), "" | "." | "..") {
                continue;
            }
            if !cache.contains_key(&series) {
                let mut url =
                    Url::parse("https://www.googleapis.com/calendar/v3/calendars/").unwrap();
                url.path_segments_mut()
                    .unwrap()
                    .pop_if_empty()
                    .push(self.id)
                    .push("events")
                    .push(&series);
                let req = self
                    .client
                    .get(url)
                    .bearer_auth(self.access)
                    .query(&[("fields", "recurrence")]);
                let list = match send::<Value>(req).await {
                    Ok(data) => rules(&data),
                    Err(Failure::Permission | Failure::Expired) => vec![],
                    Err(e) => return Err(e),
                };
                cache.insert(series.clone(), list);
            }
            item["recurrence"] = serde_json::json!(cache.get(&series));
        }
        Ok(())
    }
}
pub(super) fn context_id(calendar: &str, key: &str) -> String {
    let digest = Sha256::new()
        .chain_update(calendar.as_bytes())
        .chain_update([0])
        .chain_update(key.as_bytes())
        .finalize();
    format!("meeting-context-{digest:x}")
}
