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
pub const APPS: [App; 11] = [
    app("linear", &["My tasks", "Projects"], None),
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
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Setup {
    pub options: Options,
    #[serde(default)]
    pub token: String,
}
impl Setup {
    pub fn validate(&self, app: App, old: Option<&Options>) -> Outcome<()> {
        let o = &self.options;
        if !o.fields.contains(&true)
            || o.targets.is_empty()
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
            || (app.scope.is_none() && old.is_none() && self.token.is_empty())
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
        let atlassian = matches!(app.id, "jira" | "confluence");
        if matches!(app.id, "gitlab" | "confluence") {
            if o.project.starts_with('0')
                || !o.project.bytes().all(|c| c.is_ascii_digit())
                || o.project.parse::<i64>().is_err()
            {
                return Err(Problem::invalid(
                    "Enter a positive numeric project or space ID.",
                ));
            }
            if app.id == "gitlab" && !o.fields[0] && !o.fields[1] {
                return Err(Problem::invalid("Choose open or merged merge requests."));
            }
        }
        if !o.label.is_empty()
            || !atlassian && (!o.email.is_empty() || (app.id != "gitlab" && !o.project.is_empty()))
            || !atlassian && app.id != "grafana" && !o.site.is_empty()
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
    pub rows: Vec<Row>,
    pub synced: i64,
    pub next: i64,
    pub paused: bool,
    pub error: Option<String>,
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
    };
    setup.options.targets = vec!["My tasks".into()];
    assert!(setup.validate(APPS[2], None).is_err());
    for link in [
        "javascript:alert(1)",
        "http://example.org",
        "https://name:pw@example.org",
    ] {
        assert!(row("", vec![], link).url.is_empty())
    }
}
