use crate::model::{Outcome, Problem};
use serde::{Deserialize, Serialize};
use url::Url;

#[derive(Clone, Copy)]
pub struct App {
    pub id: &'static str,
    pub destinations: &'static [&'static str],
    pub scope: Option<&'static str>,
}
const fn app(
    id: &'static str,
    destinations: &'static [&'static str],
    scope: Option<&'static str>,
) -> App {
    App {
        id,
        destinations,
        scope,
    }
}
pub const APPS: [App; 16] = [
    app("linear", &["My tasks", "Projects"], None),
    app("asana", &["My tasks", "Projects"], None),
    app("clickup", &["My tasks", "Projects"], None),
    app("todoist", &["My tasks"], None),
    app("slack", &["My tasks"], None),
    app("jira", &["Projects", "Delivery"], None),
    app(
        "googlemeet",
        &["Documents", "My tasks"],
        Some("https://www.googleapis.com/auth/meetings.space.readonly"),
    ),
    app(
        "googledrive",
        &["Documents", "Projects"],
        Some("https://www.googleapis.com/auth/drive.metadata.readonly"),
    ),
    app("gitlab", &["My tasks", "Projects"], None),
    app("confluence", &["Documents", "Projects"], None),
    app("notion", &["Documents"], None),
    app("grafana", &["Insights"], None),
    app("sentry", &["Insights"], None),
    app("datadog", &["Insights"], None),
    app("pagerduty", &["Insights", "Team"], None),
    app(
        "gmail",
        &["My tasks", "Documents"],
        Some("https://www.googleapis.com/auth/gmail.metadata"),
    ),
];

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Options {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        rename = "slackHistory"
    )]
    pub slack_history: Option<super::slack::Selection>,
    #[serde(
        default,
        rename = "notionPageText",
        skip_serializing_if = "Option::is_none"
    )]
    pub notion_page_text: Option<bool>,
    pub fields: [bool; 3],
    pub targets: Vec<String>,
    #[serde(default)]
    pub site: String,
    #[serde(default)]
    pub project: String,
    #[serde(default)]
    pub email: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub label: String,
}
impl Options {
    pub fn page_evidence(&self, id: &str) -> bool {
        self.fields[1]
            && match id {
                "notion" => self.notion_page_text == Some(true),
                "confluence" => self.fields[2],
                _ => false,
            }
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Setup {
    pub options: Options,
    #[serde(default)]
    pub token: String,
    #[serde(default, rename = "apiKey")]
    pub api_key: String,
    #[serde(default, rename = "applicationKey")]
    pub application_key: String,
}
impl Setup {
    pub fn validate(&self, app: App, old: Option<&Options>) -> Outcome<()> {
        let o = &self.options;
        if app.id != "datadog" && (!self.api_key.is_empty() || !self.application_key.is_empty()) {
            return Err(Problem::invalid("Datadog keys are only valid for Datadog."));
        }
        if app.id == "sentry" {
            if !o.site.is_empty()
                || o.project.len() > 50
                || o.project.is_empty()
                || !o
                    .project
                    .as_bytes()
                    .first()
                    .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
                || !o
                    .project
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
                || (self.token.is_empty() && old.is_none())
            {
                return Err(Problem::invalid(
                    "Enter a valid Sentry organization slug and bearer token.",
                ));
            }
            if old.is_some_and(|prev| prev.project != o.project) && self.token.is_empty() {
                return Err(Problem::invalid(
                    "Provide a new Sentry token to change the organization.",
                ));
            }
        }
        if app.id == "datadog" {
            if !self.token.is_empty() {
                return Err(Problem::invalid(
                    "Datadog uses separate API and application keys.",
                ));
            }
            let valid = |key: &str| {
                !key.is_empty() && key.len() <= 4096 && key.bytes().all(|b| b.is_ascii_graphic())
            };
            if (!self.api_key.is_empty() || !self.application_key.is_empty())
                && (!valid(&self.api_key) || !valid(&self.application_key))
            {
                return Err(Problem::invalid(
                    "Enter both Datadog keys, or leave both blank to keep them.",
                ));
            }
            if old.is_none() && (!valid(&self.api_key) || !valid(&self.application_key)) {
                return Err(Problem::invalid(
                    "Enter both Datadog API and application keys.",
                ));
            }
        }
        if app.id != "notion" && o.notion_page_text.is_some() {
            return Err(Problem::invalid(
                "Notion Page text is only valid for Notion.",
            ));
        }
        let history = o.slack_history.is_some();
        if o.slack_history
            .as_ref()
            .is_some_and(|h| app.id != "slack" || !h.valid())
        {
            return Err(Problem::invalid("Select up to five Slack channel IDs and five thread links. Direct messages are excluded."));
        }
        if (!history && !o.fields.contains(&true) && o.notion_page_text != Some(true))
            || (o.targets.is_empty() && (!history || o.fields[0]))
            || o.targets.len() > app.destinations.len()
            || o.targets
                .iter()
                .enumerate()
                .any(|(i, t)| !app.destinations.contains(&t.as_str()) || o.targets[..i].contains(t))
        {
            return Err(Problem::invalid("Select data and a valid destination."));
        }
        if self.token.len() > 4096
            || self.token.bytes().any(|b| !b.is_ascii_graphic())
            || (app.scope.is_some() && !self.token.is_empty())
            || (app.scope.is_none()
                && app.id != "datadog"
                && old.is_none()
                && self.token.is_empty())
        {
            return Err(Problem::invalid(
                "Provide the correct credential for this app.",
            ));
        }
        if app.id == "gmail" {
            if o.label.trim().is_empty()
                || o.label.len() > 225
                || o.label.chars().any(char::is_control)
                || o.email != old.map_or("", |prev| prev.email.as_str())
                || !o.project.is_empty()
                || !o.site.is_empty()
            {
                return Err(Problem::invalid(
                    "Enter a Gmail label. Reconnect to change accounts.",
                ));
            }
            return Ok(());
        }
        if app.id == "todoist"
            && (o.project.len() > 64 || !o.project.bytes().all(|c| c.is_ascii_alphanumeric()))
        {
            return Err(Problem::invalid(
                "Use a Todoist project ID or leave it blank.",
            ));
        }
        let atlassian = matches!(app.id, "jira" | "confluence");
        if matches!(app.id, "gitlab" | "confluence" | "asana" | "clickup") {
            if o.project.starts_with('0')
                || !o.project.bytes().all(|c| c.is_ascii_digit())
                || o.project.parse::<i64>().is_err()
            {
                return Err(Problem::invalid(
                    "Enter a positive numeric project, list or space ID.",
                ));
            }
            if app.id == "gitlab" && !o.fields[0] && !o.fields[1] {
                return Err(Problem::invalid("Choose open or merged merge requests."));
            }
        }
        if !o.label.is_empty()
            || !atlassian
                && (!o.email.is_empty()
                    || (!matches!(
                        app.id,
                        "gitlab" | "sentry" | "asana" | "clickup" | "todoist"
                    ) && !o.project.is_empty()))
            || !atlassian && !matches!(app.id, "grafana" | "sentry") && !o.site.is_empty()
        {
            return Err(Problem::invalid("Unexpected connection fields."));
        }
        if atlassian || app.id == "grafana" {
            let valid = Url::parse(&o.site).ok().is_some_and(|u| {
                let Some(host) = u.domain() else { return false };
                let suffix = if atlassian {
                    ".atlassian.net"
                } else {
                    ".grafana.net"
                };
                let cloud = host
                    .strip_suffix(suffix)
                    .is_some_and(|s| !s.is_empty() && !s.contains('.'))
                    && u.port().is_none();
                let custom = app.id == "grafana"
                    && std::env::var("WORKSPACE_GRAFANA_URL").is_ok_and(|v| v == o.site);
                u.scheme() == "https"
                    && u.origin().ascii_serialization() == o.site
                    && (cloud || custom)
            });
            if !valid {
                return Err(Problem::invalid("Check your HTTPS site origin. Self-hosted Grafana needs WORKSPACE_GRAFANA_URL."));
            }
            if old.is_some_and(|prev| prev.site != o.site || prev.email != o.email)
                && self.token.is_empty()
            {
                return Err(Problem::invalid(
                    "Provide a new token to change the site or account.",
                ));
            }
        }
        if atlassian
            && (o.email.len() > 254
                || !o.email.contains('@')
                || o.email.contains(':')
                || o.email.chars().any(char::is_whitespace)
                || o.project.is_empty()
                || o.project.len() > 50
                || !o
                    .project
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_'))
        {
            return Err(Problem::invalid(
                "Check your Atlassian email and project key or space ID.",
            ));
        }
        Ok(())
    }
}
#[derive(Default, Serialize, Deserialize)]
pub struct Snapshot {
    pub key: String,
    pub options: Option<Options>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history: Option<super::slack::History>,
    pub rows: Vec<Row>,
    pub synced: i64,
    pub next: i64,
    pub paused: bool,
    pub error: Option<String>,
}

// Only the page URLs produced by the connectors, never arbitrary HTTPS links.
pub fn notion_link(link: &str) -> Option<uuid::Uuid> {
    let url = Url::parse(link).ok()?;
    if link.len() >= 2048
        || url.as_str() != link
        || url.scheme() != "https"
        || !matches!(url.domain(), Some("www.notion.so" | "notion.so"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let slug = url.path().strip_prefix('/')?;
    if slug.contains('/') {
        return None;
    }
    let id = slug.rsplit('-').next()?;
    uuid::Uuid::parse_str(id).ok().filter(|id| !id.is_nil())
}

#[derive(Serialize, Deserialize)]
pub struct Row {
    pub title: String,
    pub detail: String,
    pub url: String,
    pub body: String,
}
pub fn row(title: &str, detail: Vec<String>, url: &str) -> Row {
    let safe = Url::parse(url).ok().filter(|u| {
        u.scheme() == "https"
            && u.username().is_empty()
            && u.password().is_none()
            && url.len() < 2048
    });
    Row {
        title: title.chars().take(240).collect(),
        detail: detail
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" · ")
            .chars()
            .take(600)
            .collect(),
        url: safe.map(String::from).unwrap_or_default(),
        body: String::new(),
    }
}

#[cfg(test)]
pub(super) fn sample() -> Options {
    Options {
        slack_history: None,
        notion_page_text: None,
        fields: [true, true, true],
        targets: vec![],
        email: String::new(),
        label: String::new(),
        site: "https://demo.atlassian.net".into(),
        project: "ENG".into(),
    }
}
#[test]
fn refuses_unsafe_links_and_wrong_destination() {
    let mut setup = Setup {
        token: "demo".into(),
        options: sample(),
        api_key: String::new(),
        application_key: String::new(),
    };
    setup.options.targets = vec!["My tasks".into()];
    assert!(setup
        .validate(*APPS.iter().find(|a| a.id == "jira").unwrap(), None)
        .is_err());
    for link in [
        "javascript:alert(1)",
        "http://example.org",
        "https://name:pw@example.org",
    ] {
        assert!(row("", vec![], link).url.is_empty())
    }
}

#[test]
fn validates_sentry_and_datadog_provider_fields() {
    let sentry_app = APPS.iter().find(|app| app.id == "sentry").copied().unwrap();
    let datadog_app = APPS
        .iter()
        .find(|app| app.id == "datadog")
        .copied()
        .unwrap();
    let mut sentry = Setup {
        options: sample(),
        token: "token".into(),
        api_key: String::new(),
        application_key: String::new(),
    };
    sentry.options.targets = vec!["Insights".into()];
    sentry.options.project = "-bad".into();
    assert!(sentry.validate(sentry_app, None).is_err());
    sentry.options.project = "acme".into();
    sentry.options.site = "https://evil.example".into();
    assert!(sentry.validate(sentry_app, None).is_err());
    let datadog = |token: &str, api_key: &str, application_key: &str| Setup {
        options: Options {
            targets: vec!["Insights".into()],
            site: String::new(),
            project: String::new(),
            ..sample()
        },
        token: token.into(),
        api_key: api_key.into(),
        application_key: application_key.into(),
    };
    assert!(datadog("token", "api", "app")
        .validate(datadog_app, None)
        .is_err());
    assert!(datadog("", "api", "").validate(datadog_app, None).is_err());
    assert!(datadog("", "api", "app")
        .validate(datadog_app, None)
        .is_ok());
}
