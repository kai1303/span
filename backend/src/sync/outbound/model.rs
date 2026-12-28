use super::departure::Departure;
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
use chrono::{Local, NaiveDateTime, TimeZone};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Gmail,
    Github,
    Linear,
    Slack,
    Jira,
    GoogleMeet,
    GoogleCalendar,
    GoogleDrive,
    Notion,
    Grafana,
    PagerDuty,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Preview {
    pub title: String,
    pub description: Option<String>,
    pub start: Option<String>,
    pub end: Option<String>,
}
impl Preview {
    pub fn build(row: &Value, body: bool) -> Outcome<Self> {
        let title = row["title"].as_str().unwrap_or("").trim();
        if title.is_empty() || title.chars().count() > 256 || title.chars().any(char::is_control) {
            return Err(Problem::invalid(
                "Use a single-line title of 1 to 256 characters.",
            ));
        }
        let mut value = Self {
            title: title.into(),
            description: None,
            start: None,
            end: None,
        };
        match row["kind"].as_str() {
            Some("issue")
                if !row["labels"].as_array().is_some_and(|labels| {
                    labels.iter().any(|s| {
                        s.as_str()
                            .is_some_and(|s| s.eq_ignore_ascii_case("milestone"))
                    })
                }) =>
            {
            }
            Some("document") if !row["category"].as_str().is_some_and(|s|s.eq_ignore_ascii_case("meeting notes"))=>{}
            Some(kind @ ("deployment"|"incident"))=>{
                let when=row[kind]["at"].as_i64().and_then(chrono::DateTime::from_timestamp_millis)
                  .ok_or_else(||Problem::invalid("Save an event time before publishing."))?;
                value.start=Some(when.to_rfc3339());
            }
            Some("meeting") if !body => {
                let local = format!(
                    "{} {}",
                    row["start"].as_str().unwrap_or(""),
                    row["time"].as_str().unwrap_or("")
                );
                let start = NaiveDateTime::parse_from_str(&local, "%Y-%m-%d %H:%M")
                    .ok()
                    .and_then(|t| Local.from_local_datetime(&t).single())
                    .ok_or_else(|| Problem::invalid("Choose an unambiguous local meeting time."))?;
                let minutes = row["minutes"]
                    .as_i64()
                    .filter(|m| (1..=1440).contains(m))
                    .ok_or_else(|| Problem::invalid("Check the meeting duration."))?;
                value.start = Some(start.to_rfc3339());
                value.end = Some((start + chrono::Duration::minutes(minutes)).to_rfc3339());
            }
            _ => {
                return Err(Problem::invalid(
                    "Choose a saved task, meeting, document, deployment or incident. Meeting notes stay private.",
                ))
            }
        }
        if body {
            let text = row["body"].as_str().unwrap_or("");
            if text.trim().is_empty() || text.len() > 16000 {
                return Err(Problem::invalid(
                    "Include up to 16 KB of nonempty text or publish only the title.",
                ));
            }
            value.description = Some(text.into());
        }
        Ok(value)
    }
    pub fn fingerprint(&self) -> String {
        format!("{:x}", Sha256::digest(json!(self).to_string()))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Publish {
    #[serde(default)]
    pub departure: Option<Departure>,
    pub provider: Provider,
    pub target: String,
    pub preview: Preview,
    pub version: u64,
    pub overwrite: bool,
    #[serde(default, rename = "confirmSend")]
    pub confirm_send: Option<String>,
}
#[derive(Deserialize, Default)]
struct Github {
    viewer: Value,
    selection: Option<Value>,
    paused: bool,
}
#[derive(Deserialize, Default)]
struct App {
    options: Option<Value>,
    key: String,
    paused: bool,
}
impl App {
    fn active(&self) -> bool {
        self.options.is_some() && !self.paused && !self.key.is_empty()
    }
}
#[derive(Default, Serialize)]
pub struct Choices {
    pub gmail: Option<String>,
    #[serde(skip)]
    pub gmail_key: String,
    pub repos: Vec<String>,
    pub linear: bool,
    pub slack: bool,
    pub jira: Option<String>,
    pub googlemeet: bool,
    pub googledrive: bool,
    pub notion: bool,
    pub grafana: Option<String>,
    pub pagerduty: bool,
    #[serde(skip)]
    pub drive_key: String,
    #[serde(skip)]
    pub notion_key: String,
    #[serde(skip)]
    pub grafana_key: String,
    #[serde(skip)]
    pub pagerduty_key: String,
    #[serde(skip)]
    pub slack_key: String,
    #[serde(skip)]
    pub jira_key: String,
    #[serde(skip)]
    pub jira_email: String,
    #[serde(skip)]
    pub meet_key: String,
    pub calendar: Option<String>,
    #[serde(skip)]
    pub github_user: String,
    #[serde(skip)]
    pub linear_key: String,
    #[serde(skip)]
    pub google_key: String,
}
fn mailbox(s: &str) -> bool {
    let Some((user, domain)) = s.split_once('@') else {
        return false;
    };
    s.len() <= 254
        && (1..=64).contains(&user.len())
        && !user.starts_with('.')
        && !user.ends_with('.')
        && !user.contains("..")
        && user
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._+-".contains(&b))
        && domain.contains('.')
        && domain.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}
pub(super) fn mail_target(target: &str) -> Option<(bool, &str, &str)> {
    let (mode, addresses) = target.split_once(':')?;
    let (from, to) = addresses.split_once(':')?;
    (matches!(mode, "draft" | "send") && mailbox(from) && mailbox(to)).then_some((
        mode == "send",
        from,
        to,
    ))
}
fn identifier(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}
pub(super) fn jira_parts(target: &str) -> Option<(&str, &str)> {
    let (site, project) = target.rsplit_once('/')?;
    let tenant = site
        .strip_prefix("https://")?
        .strip_suffix(".atlassian.net")?;
    if tenant.is_empty()
        || !tenant
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        || project.is_empty()
        || project.len() > 50
        || !project
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
    {
        return None;
    }
    Some((site, project))
}
pub(super) fn dashboard(target: &str) -> Option<(&str, &str)> {
    let (site, uid) = target.rsplit_once("/d/")?;
    let parsed = url::Url::parse(site).ok()?;
    let cloud = parsed
        .domain()?
        .strip_suffix(".grafana.net")
        .is_some_and(|s| !s.is_empty() && !s.contains('.') && parsed.port().is_none());
    let configured = std::env::var("WORKSPACE_GRAFANA_URL").is_ok_and(|v| v == site);
    if parsed.scheme() != "https"
        || parsed.origin().ascii_serialization() != site
        || !(cloud || configured)
        || uid.is_empty()
        || uid.len() > 40
        || !uid
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return None;
    }
    Some((site, uid))
}
impl Choices {
    fn add_gmail(&mut self, mail: App) {
        if mail.active() {
            self.gmail = mail
                .options
                .as_ref()
                .and_then(|o| o["email"].as_str())
                .filter(|s| mailbox(s))
                .map(str::to_owned);
            self.gmail_key = mail.key;
        }
    }

    pub async fn load(store: &Store, row: &Value) -> Outcome<Self> {
        let mut choices = Self::default();
        if row["kind"] == "person" {
            let (_, mail, _) = store.stream::<App>("apps/gmail").await?;
            choices.add_gmail(mail);
        } else if row["kind"] == "document" {
            let ((_, drive, _), (_, notion, _), (_, mail, _)) = tokio::try_join!(
                store.stream::<App>("apps/googledrive"),
                store.stream::<App>("apps/notion"),
                store.stream::<App>("apps/gmail")
            )?;
            choices.add_gmail(mail);
            choices.googledrive = drive.active();
            choices.drive_key = drive.key;
            choices.notion = notion.active();
            choices.notion_key = notion.key;
        } else if row["kind"] == "deployment" || row["kind"] == "incident" {
            let (_, grafana, _) = store.stream::<App>("apps/grafana").await?;
            if grafana.active() {
                choices.grafana = grafana
                    .options
                    .as_ref()
                    .and_then(|o| o["site"].as_str())
                    .filter(|s| dashboard(&format!("{s}/d/test")).is_some())
                    .map(str::to_owned);
                choices.grafana_key = grafana.key;
            }
            if row["kind"] == "incident" {
                let (_, pd, _) = store.stream::<App>("apps/pagerduty").await?;
                choices.pagerduty = pd.active();
                choices.pagerduty_key = pd.key;
            }
        } else if row["kind"] == "meeting" {
            let ((_, c, _), (_, meet, _)) = tokio::try_join!(
                store.stream::<super::super::Connection>(super::super::SOURCE),
                store.stream::<App>("apps/googlemeet")
            )?;
            choices.googlemeet = meet.active();
            choices.meet_key = meet.key;
            if !c.paused && !c.blocked && !c.account.is_empty() {
                choices.calendar = c
                    .calendars
                    .iter()
                    .find(|cal| cal.primary && c.selected.contains(&cal.id))
                    .map(|cal| cal.id.clone());
                choices.google_key = c.account;
            }
        } else {
            let ((_, gh, _), (_, linear, _), (_, slack, _), (_, jira, _), (_, mail, _)) = tokio::try_join!(
                store.stream::<Github>("github/pull-requests"),
                store.stream::<App>("apps/linear"),
                store.stream::<App>("apps/slack"),
                store.stream::<App>("apps/jira"),
                store.stream::<App>("apps/gmail")
            )?;
            choices.add_gmail(mail);
            if let Some(s) = gh.selection.filter(|_| !gh.paused) {
                choices.github_user = gh.viewer["id"].as_str().unwrap_or_default().into();
                choices.repos = serde_json::from_value(s["repos"].clone()).unwrap_or_default();
            }
            choices.linear = linear.active();
            choices.slack = slack.active();
            choices.slack_key = slack.key;
            if jira.active() {
                let options = jira.options.unwrap_or_default();
                if let (Some(site), Some(project), Some(email)) = (
                    options["site"].as_str(),
                    options["project"].as_str(),
                    options["email"].as_str(),
                ) {
                    let target = format!("{site}/{project}");
                    if jira_parts(&target).is_some() && !email.is_empty() {
                        choices.jira = Some(target);
                        choices.jira_key = jira.key;
                        choices.jira_email = email.into();
                    }
                }
            }
            choices.linear_key = linear.key;
        }
        Ok(choices)
    }
    pub fn binding(&self, provider: Provider, target: &str) -> Outcome<String> {
        let key = match provider {
            Provider::Gmail
                if mail_target(target)
                    .is_some_and(|(_, from, _)| self.gmail.as_deref() == Some(from)) =>
            {
                &self.gmail_key
            }
            Provider::Github if self.repos.iter().any(|r| r == target) => &self.github_user,
            Provider::Linear
                if self.linear
                    && !target.is_empty()
                    && target.len() <= 32
                    && target
                        .bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_') =>
            {
                &self.linear_key
            }
            Provider::Slack
                if self.slack
                    && (8..=32).contains(&target.len())
                    && target.starts_with(['C', 'G'])
                    && identifier(target) =>
            {
                &self.slack_key
            }
            Provider::Jira
                if self.jira.as_deref() == Some(target) && jira_parts(target).is_some() =>
            {
                &self.jira_key
            }
            Provider::GoogleDrive if self.googledrive && target == "My Drive" => &self.drive_key,
            Provider::Notion
                if self.notion
                    && uuid::Uuid::parse_str(target)
                        .is_ok_and(|id| id.to_string() == target && !id.is_nil()) =>
            {
                &self.notion_key
            }
            Provider::Grafana
                if dashboard(target)
                    .is_some_and(|(site, _)| Some(site) == self.grafana.as_deref()) =>
            {
                &self.grafana_key
            }
            Provider::PagerDuty
                if self.pagerduty
                    && (6..=32).contains(&target.len())
                    && target.as_bytes()[0].is_ascii_uppercase()
                    && identifier(target) =>
            {
                &self.pagerduty_key
            }
            Provider::GoogleMeet if self.googlemeet && target == "Google Meet" => &self.meet_key,
            Provider::GoogleCalendar if self.calendar.as_deref() == Some(target) => {
                &self.google_key
            }
            _ => {
                return Err(Problem::invalid(
                    "Choose an active connection and a valid destination.",
                ))
            }
        };
        if key.is_empty() {
            return Err(Problem::invalid("Reconnect the app and retry."));
        }
        Ok(format!("{:x}", Sha256::digest(key.as_bytes())))
    }
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Link {
    pub id: String,
    pub url: String,
    pub stamp: String,
    pub destination: String,
}
#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Queued,
    Authorizing,
    Sending,
    Sent,
    Failed,
    Conflict,
    Uncertain,
}
impl Phase {
    pub fn active(self) -> bool {
        matches!(self, Self::Queued | Self::Authorizing | Self::Sending)
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Job {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub departure: Option<Departure>,
    pub id: String,
    pub record: String,
    pub provider: Provider,
    pub target: String,
    pub binding: String,
    pub fingerprint: String,
    pub description: bool,
    pub phase: Phase,
    pub at: i64,
    pub message: String,
    pub link: Option<Link>,
    pub conflict: Option<String>,
}
impl Job {
    pub fn public(&self) -> Value {
        json!({"departure":self.departure,"id":self.id,"record":self.record,"provider":self.provider,"target":self.target,"phase":self.phase,
            "at":self.at,"message":self.message,"url":self.link.as_ref().map(|l|&l.url),"description":self.description,"overwrite":self.conflict.is_some()})
    }
    pub fn expected(&self) -> Option<&str> {
        self.conflict
            .as_deref()
            .or_else(|| self.link.as_ref().map(|l| l.stamp.as_str()))
    }
}
#[derive(Default, Serialize, Deserialize)]
pub struct Ledger {
    pub jobs: Vec<Job>,
    pub history: Vec<Value>,
}
impl Ledger {
    pub fn enqueue(&mut self, record: &str, request: Publish, binding: String) -> Outcome<Job> {
        if request.provider == Provider::Gmail {
            let (send, _, to) = mail_target(&request.target)
                .ok_or_else(|| Problem::invalid("Check the Gmail recipient."))?;
            if request.confirm_send.as_deref() != send.then_some(to)
                || send && request.preview.description.is_none()
            {
                return Err(Problem::invalid(
                    "Include the message and confirm the Gmail recipient before sending.",
                ));
            }
        } else if request.confirm_send.is_some() {
            return Err(Problem::invalid("Unexpected email confirmation."));
        }
        let index = self.jobs.iter().position(|j| {
            j.record == record
                && j.provider == request.provider
                && j.target == request.target
                && j.departure == request.departure
        });
        let previous = index.map(|i| &self.jobs[i]);
        let fingerprint = request.preview.fingerprint();
        if let Some(old) = previous {
            if old.phase.active() || old.phase == Phase::Uncertain {
                return Err(Problem(
                    409,
                    "Check the current delivery before publishing again.".into(),
                ));
            }
            if old.phase == Phase::Sent
                && (old.fingerprint == fingerprint || request.provider == Provider::GoogleMeet)
            {
                return Err(Problem(
                    409,
                    "These fields have already been published.".into(),
                ));
            }
            if old.binding != binding && old.link.is_some() && request.provider == Provider::Github
            {
                return Err(Problem(
                    409,
                    "The linked account changed. Check the original destination.".into(),
                ));
            }
        }
        if request.overwrite != previous.is_some_and(|j| j.conflict.is_some()) {
            return Err(Problem(
                409,
                "Review the remote changes before replacing them.".into(),
            ));
        }
        let job = Job {
            departure: request.departure,
            id: uuid::Uuid::new_v4().to_string(),
            record: record.into(),
            provider: request.provider,
            target: request.target,
            binding,
            fingerprint,
            description: request.preview.description.is_some(),
            phase: if matches!(
                request.provider,
                Provider::GoogleCalendar
                    | Provider::GoogleMeet
                    | Provider::GoogleDrive
                    | Provider::Gmail
            ) {
                Phase::Authorizing
            } else {
                Phase::Queued
            },
            at: super::super::now(),
            message: String::new(),
            link: previous
                .filter(|_| request.provider != Provider::Gmail)
                .and_then(|j| j.link.clone()),
            conflict: previous.and_then(|j| j.conflict.clone()),
        };
        if let Some(i) = index {
            self.jobs.remove(i);
        }
        self.jobs.insert(0, job.clone());
        Ok(job)
    }
    pub fn log(&mut self, job: &Job) {
        self.history.insert(0, job.public());
        self.history.truncate(100);
    }
}
