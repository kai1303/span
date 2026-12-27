use super::engine::{Connector, Failure, Page, Result};
use chrono::{DateTime, Days, NaiveDate, Utc};
use reqwest::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

#[derive(Clone, Serialize, Deserialize)]
pub struct Calendar {
    pub id: String,
    pub summary: String,
    #[serde(default)]
    pub primary: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CalendarList {
    #[serde(default)]
    items: Vec<Calendar>,
    next_page_token: Option<String>,
}

pub fn http() -> Result<Client> {
    Client::builder()
        .no_proxy()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(25))
        .build()
        .map_err(|_| Failure::Config)
}
pub async fn send<T: serde::de::DeserializeOwned>(req: RequestBuilder) -> Result<T> {
    let response = req.send().await.map_err(|_| Failure::Retry(0))?;
    let retry = response
        .headers()
        .get("retry-after")
        .and_then(|n| n.to_str().ok()?.parse().ok())
        .unwrap_or(0);
    let status = response.status().as_u16();
    if status == 403 {
        let error = response.json::<Value>().await.unwrap_or_default();
        return Err(
            match error
                .pointer("/error/errors/0/reason")
                .and_then(Value::as_str)
            {
                Some("rateLimitExceeded" | "userRateLimitExceeded") => Failure::Retry(retry),
                _ => Failure::Permission,
            },
        );
    }
    match status {
        200 => response.json().await.map_err(|_| Failure::Invalid),
        410 => Err(Failure::Expired),
        400 | 401 => Err(Failure::Auth),
        404 => Err(Failure::Permission),
        429 | 500..=599 => Err(Failure::Retry(retry)),
        _ => Err(Failure::Invalid),
    }
}

pub async fn discover(client: &Client, access: &str) -> Result<Vec<Calendar>> {
    let mut all = vec![];
    let mut next = None::<String>;
    for _ in 0..25 {
        let mut req = client
            .get("https://www.googleapis.com/calendar/v3/users/me/calendarList")
            .bearer_auth(access)
            .query(&[
                ("minAccessRole", "reader"),
                ("maxResults", "250"),
                ("fields", "items(id,summary,primary),nextPageToken"),
            ]);
        if let Some(t) = next {
            req = req.query(&[("pageToken", t)])
        }
        let page: CalendarList = send(req).await?;
        all.extend(
            page.items
                .into_iter()
                .filter(|c| !c.id.is_empty() && c.id.len() <= 1024 && c.id != "." && c.id != ".."),
        );
        next = page.next_page_token;
        if next.is_none() {
            all.sort_by_key(|c| !c.primary);
            return Ok(all);
        }
    }
    Err(Failure::Invalid)
}

pub struct Feed<'a> {
    pub client: &'a Client,
    pub access: &'a str,
    pub id: &'a str,
    pub now: DateTime<Utc>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Response {
    #[serde(default)]
    items: Vec<Value>,
    next_page_token: Option<String>,
    next_sync_token: Option<String>,
}
#[derive(Serialize, Deserialize)]
pub struct Event {
    #[serde(default)]
    pub details: super::event_detail::Details,
    pub title: String,
    pub start: String,
    pub end: String,
    pub all_day: bool,
    pub busy: bool,
    #[serde(default)]
    pub visibility: String,
}
impl Feed<'_> {
    fn bounds(&self) -> (DateTime<Utc>, DateTime<Utc>) {
        (self.now - Days::new(90), self.now + Days::new(90))
    }
    pub(super) fn request(&self, cursor: Option<&str>, next: Option<&str>) -> RequestBuilder {
        let mut url = Url::parse("https://www.googleapis.com/calendar/v3/calendars/").unwrap();
        url.path_segments_mut()
            .unwrap()
            .pop_if_empty()
            .push(self.id)
            .push("events");
        let mut req = self.client.get(url).bearer_auth(self.access).query(&[
            ("maxResults", "250"),
            ("singleEvents", "true"),
            ("showDeleted", "true"),
            ("timeZone", "UTC"),
            (
                "fields",
                "items(id,summary,status,visibility,start,end,transparency,description,location,organizer(displayName,email),attendees(displayName,email,responseStatus,self),htmlLink,hangoutLink,conferenceData(entryPoints(entryPointType,uri)),recurringEventId),nextPageToken,nextSyncToken",
            ),
        ]);
        if let Some(t) = cursor {
            req = req.query(&[("syncToken", t)])
        } else {
            let (min, max) = self.bounds();
            req = req.query(&[("timeMin", min.to_rfc3339()), ("timeMax", max.to_rfc3339())]);
        }
        if let Some(t) = next {
            req = req.query(&[("pageToken", t)])
        }
        req
    }
    pub(super) fn change(&self, value: Value) -> Result<(String, Option<String>)> {
        let id = value["id"].as_str().ok_or(Failure::Invalid)?.to_owned();
        if value["status"] == "cancelled" {
            return Ok((id, None));
        }
        let all_day = value["start"]["date"].is_string();
        let field = if all_day { "date" } else { "dateTime" };
        let part = |name: &str| value[name][field].as_str().ok_or(Failure::Invalid);
        let (start, end) = (part("start")?, part("end")?);
        let (min, max) = self.bounds();
        let parse = |v: &str| -> Result<DateTime<Utc>> {
            if all_day {
                let d = NaiveDate::parse_from_str(v, "%Y-%m-%d").map_err(|_| Failure::Invalid)?;
                Ok(d.and_hms_opt(0, 0, 0).unwrap().and_utc())
            } else {
                DateTime::parse_from_rfc3339(v)
                    .map(|t| t.to_utc())
                    .map_err(|_| Failure::Invalid)
            }
        };
        let (a, b) = (parse(start)?, parse(end)?);
        if b <= a || b <= min || a >= max {
            return Ok((id, None));
        }
        let event = Event {
            details: super::event_detail::Details::from_google(&value),
            start: start.into(),
            end: end.into(),
            all_day,
            visibility: value["visibility"].as_str().unwrap_or("default").to_owned(),
            busy: value["transparency"] != "transparent",
            title: value["summary"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Busy")
                .chars()
                .take(400)
                .collect(),
        };
        Ok((
            id,
            Some(serde_json::to_string(&event).map_err(|_| Failure::Invalid)?),
        ))
    }
}
impl Connector for Feed<'_> {
    fn mapper(&self) -> u32 {
        3
    }
    async fn page(&self, cursor: Option<&str>, next: Option<&str>) -> Result<Page> {
        let mut response: Response = send(self.request(cursor, next)).await?;
        self.load_rules(&mut response.items).await?;
        Ok(Page {
            next: response.next_page_token,
            cursor: response.next_sync_token,
            changes: response
                .items
                .into_iter()
                .map(|v| self.change(v))
                .collect::<Result<_>>()?,
        })
    }
}
