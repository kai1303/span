use super::{Result, Source};
use crate::store::Store;
use crate::sync::{
    apps::{
        model::{row, Options, Row},
        providers::{list, read, str_at},
    },
    github, google, oauth,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

pub(super) const CHANGED: &str = "Connection changed. Review the selected sources and run again.";
pub(super) const INVALID: &str = "Could not read the selected data. Check access and sync again.";
pub(super) const APPS: [&str; 18] = [
    "gmail",
    "slack",
    "github",
    "linear",
    "gitlab",
    "jira",
    "confluence",
    "notion",
    "googlemeet",
    "googledrive",
    "googlecalendar",
    "grafana",
    "sentry",
    "datadog",
    "pagerduty",
    "asana",
    "clickup",
    "todoist",
];

pub(super) struct Access {
    pub(super) knowledge: Option<super::knowledge_input::Scope>,
    pub source: Source,
    pub keychain: oauth::Access,
    settings: Value,
    // Only the Keychain entry ID or GitHub viewer ID. Never serialized to MCP.
    identity: String,
    cached: Value,
    failed: bool,
    store: Store,
}

pub(super) async fn load(store: &Store, id: &str) -> Result<Option<Access>> {
    if !APPS.contains(&id) {
        return Err(CHANGED);
    }
    let (_, data, _) = store
        .stream::<Value>(&stream_name(id))
        .await
        .map_err(|_| "Connection status unavailable.")?;
    from_head(store, id, data, true)
}
fn stream_name(id: &str) -> String {
    match id {
        "github" => "github/pull-requests".into(),
        "googlecalendar" => super::super::SOURCE.into(),
        _ => format!("apps/{id}"),
    }
}
fn from_head(store: &Store, id: &str, mut data: Value, knowledge: bool) -> Result<Option<Access>> {
    if data["paused"] != false {
        return Ok(None);
    }
    let history = knowledge && id == "slack" && data["options"]["slackHistory"].is_object();
    let (identity, settings, scope) = if id == "github" {
        let Some(repos) = data["selection"]["repos"]
            .as_array()
            .filter(|r| !r.is_empty() && r.len() <= 10)
        else {
            return Ok(None);
        };
        let names = repos.iter().filter_map(Value::as_str).collect::<Vec<_>>();
        if names.len() != repos.len() {
            return Err(INVALID);
        }
        (
            str_at(&data, "/viewer/id"),
            data["selection"].clone(),
            names.join(", "),
        )
    } else if id == "googlecalendar" {
        let Some(selected) = data["selected"].as_array().filter(|s| !s.is_empty()) else {
            return Ok(None);
        };
        if data["blocked"] == true {
            return Ok(None);
        }
        (
            str_at(&data, "/account"),
            json!({"selected":selected}),
            format!("Selected calendars · {}", selected.len()),
        )
    } else {
        let settings = &data["options"];
        if !settings.is_object() {
            return Ok(None);
        }
        let scope = match id {
            "gmail" => format!(
                "{} · {}",
                str_at(settings, "/email"),
                str_at(settings, "/label")
            ),
            "slack" if history => {
                let selection: crate::sync::apps::slack::Selection =
                    serde_json::from_value(settings["slackHistory"].clone())
                        .map_err(|_| INVALID)?;
                if !selection.valid() {
                    return Err(INVALID);
                }
                let mut parts = vec!["Channel history".to_owned()];
                if !selection.channels.is_empty() {
                    parts.push(selection.channels.join(", "));
                }
                match selection.threads.len() {
                    0 => (),
                    1 => parts.push("1 pinned thread".into()),
                    n => parts.push(format!("{n} pinned threads")),
                }
                parts.join(" · ")
            }
            "slack" if settings["fields"][0] != true => return Ok(None),
            "slack" => "Recent mentions".into(),
            "linear" => "Assigned issues".into(),
            "jira" | "confluence" => format!(
                "{} · {}",
                str_at(settings, "/site"),
                str_at(settings, "/project")
            ),
            "todoist" if str_at(settings, "/project").is_empty() => "All active tasks".into(),
            "clickup" => format!("List {}", str_at(settings, "/project")),
            "gitlab" | "asana" | "todoist" => format!("Project {}", str_at(settings, "/project")),
            "grafana" => str_at(settings, "/site").into(),
            "sentry" => format!("Sentry organization {}", str_at(settings, "/project")),
            "datadog" => "US1 monitors".into(),
            "pagerduty" => "Incidents and rotations".into(),
            "googlemeet" | "googledrive" => "Last successful import".into(),
            "notion" => "Shared pages".into(),
            _ => return Err(INVALID),
        };
        (str_at(&data, "/key"), settings.clone(), scope)
    };
    if identity.is_empty() {
        return Ok(None);
    }
    let binding = format!(
        "{:x}",
        Sha256::digest(json!([id, identity, settings]).to_string())
    );
    let source = Source {
        id: id.to_owned(),
        binding,
        scope,
    };
    Ok(Some(Access {
        knowledge: None,
        source,
        keychain: oauth::Access::Scheduled,
        identity: identity.to_owned(),
        settings,
        store: store.clone(),
        failed: !data["error"].is_null(),
        cached: data[if history { "history" } else { "rows" }].take(),
    }))
}
pub(super) async fn available(store: &Store) -> Result<HashMap<String, Access>> {
    Ok(catalog(store).await?.0)
}

// Use one snapshot for both selectors. General AI sync can only see mentions,
// even when the user has selected channel history for Knowledge.
pub(super) async fn catalog(store: &Store) -> Result<(HashMap<String, Access>, Option<Source>)> {
    let names = APPS.map(stream_name);
    let mut heads = store.stream_heads(&names).await.map_err(|_| INVALID)?;
    let mut results = HashMap::new();
    let mut slack = None;
    for (id, name) in APPS.into_iter().zip(names) {
        if let Some(mut data) = heads.remove(&name) {
            if id == "slack" {
                // Selector metadata requires the binding, never the excerpts.
                data["history"].take();
                let metadata =
                    json!({"key":data["key"],"options":data["options"],"paused":data["paused"]});
                slack = from_head(store, id, metadata, true)?.map(|a| a.source);
            }
            if let Some(access) = from_head(store, id, data, false)? {
                results.insert(id.to_owned(), access);
            }
        }
    }
    Ok((results, slack))
}

// The same gate serves the selector, scheduled refresh and each MCP read.
fn page_rows(id: &str, settings: &Value, cached: &Value) -> Vec<Row> {
    use crate::sync::apps::model::{notion_link, Setup, APPS as INTEGRATIONS};
    let Some(app) = INTEGRATIONS.into_iter().find(|app| app.id == id) else {
        return vec![];
    };
    let Ok(setup) = serde_json::from_value::<Setup>(json!({"options": settings})) else {
        return vec![];
    };
    let options = &setup.options;
    if !options.page_evidence(id) || setup.validate(app, Some(options)).is_err() {
        return vec![];
    }
    let prefix = format!("{}/wiki/pages/viewpage.action?pageId=", options.site);
    cached
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|value| serde_json::from_value::<Row>(value.clone()).ok())
        .filter(|row| match id {
            "notion" => notion_link(&row.url).is_some(),
            "confluence" => row.url.strip_prefix(&prefix).is_some_and(|page| {
                page.bytes().all(|b| b.is_ascii_digit()) && page.parse::<u64>().is_ok_and(|n| n > 0)
            }),
            _ => false,
        })
        .filter_map(|mut row| {
            row.body = row.body.trim().chars().take(1400).collect();
            (!row.body.is_empty()).then_some(row)
        })
        .take(6)
        .collect()
}

impl Access {
    pub(super) fn documents(store: &Store, scope: super::knowledge_input::Scope) -> Self {
        Self {
            knowledge: Some(scope),
            store: store.clone(),
            source: Source {
                id: "documents".into(),
                scope: "Selected Span documents".into(),
                binding: "documents".into(),
            },
            keychain: oauth::Access::Scheduled,
            settings: Value::Null,
            identity: String::new(),
            cached: Value::Null,
            failed: false,
        }
    }

    pub(super) fn slack_history(&self) -> bool {
        self.source.id == "slack" && self.settings["slackHistory"].is_object()
    }

    pub(super) fn knowledge_ready(&self) -> bool {
        match self.source.id.as_str() {
            "slack" => self.settings["fields"][0] == true || self.slack_history(),
            "googlemeet" => self.settings["fields"][1] == true,
            id @ ("notion" | "confluence") => {
                !self.failed && !page_rows(id, &self.settings, &self.cached).is_empty()
            }
            _ => false,
        }
    }

    pub(super) fn imported(&self) -> Result<Vec<Row>> {
        if self.slack_history() {
            let saved: Option<crate::sync::apps::slack::History> =
                serde_json::from_value(self.cached.clone()).map_err(|_| INVALID)?;
            return Ok(saved.unwrap_or_default().rows());
        }
        if matches!(self.source.id.as_str(), "notion" | "confluence") {
            if self.failed {
                return Err(CHANGED);
            }
            return Ok(page_rows(&self.source.id, &self.settings, &self.cached));
        }
        let mut rows: Vec<Row> =
            serde_json::from_value(self.cached.clone()).map_err(|_| INVALID)?;
        rows.retain(|row| !row.body.trim().is_empty());
        rows.truncate(if self.source.id == "slack" { 40 } else { 5 });
        Ok(rows)
    }

    pub async fn collect(
        &self,
        isolated: bool,
        mail: Option<&str>,
        calendar_details: bool,
    ) -> Result<Vec<Row>> {
        if let Some(scope) = &self.knowledge {
            return scope.read(&self.store, self).await;
        }
        let id = self.source.id.as_str();
        if id == "googlecalendar" {
            return super::calendar::events(
                &self.store,
                &self.identity,
                &self.settings,
                calendar_details,
            )
            .await;
        }
        let task_import = matches!(id, "asana" | "clickup" | "todoist");
        if task_import && self.failed {
            return Err(CHANGED);
        }
        if isolated
            || task_import
            || matches!(id, "googlemeet" | "googledrive")
            || (id == "gmail" && mail.is_none())
        {
            return serde_json::from_value::<Vec<Row>>(self.cached.clone())
                .map(|mut rows| {
                    rows.truncate(6);
                    if id == "notion" || task_import {
                        for row in &mut rows {
                            row.body.clear();
                        }
                    }
                    rows
                })
                .map_err(|_| INVALID);
        }
        if id == "github" {
            return self.pulls().await;
        }
        let http = google::http().map_err(|_| INVALID)?;
        let mut options: Options =
            serde_json::from_value(self.settings.clone()).map_err(|_| INVALID)?;
        // Page text is a separate import and Knowledge permission, not a general AI tool.
        if id == "notion" {
            options.notion_page_text = None;
        }
        if id == "gmail" {
            return super::mail::messages(&http, mail.ok_or(INVALID)?, &options).await;
        }
        let key = oauth::read_key(self.identity.clone(), self.keychain)
            .await
            .map_err(|_| "Allow access to the connected app in Keychain.")?;
        match id {
            "slack" | "gitlab" | "jira" | "notion" | "confluence" | "grafana" | "sentry"
            | "datadog" | "pagerduty" => {
                use crate::sync::apps::providers;
                let mut rows = if id == "jira" {
                    providers::jira(&http, &key, &options, true).await?
                } else {
                    providers::fetch(id, &http, &key, &mut options).await?
                };
                if id == "pagerduty" && rows.iter().any(|r| !r.detail.starts_with("On call")) {
                    let mut on_call = 0;
                    rows.retain(|r| {
                        if r.detail.starts_with("On call") {
                            on_call += 1;
                            on_call <= 2
                        } else {
                            true
                        }
                    });
                }
                rows.truncate(6);
                Ok(rows)
            }
            "linear" => {
                let query = r#"query AiSync {viewer {assignedIssues(first:6,orderBy:updatedAt){nodes{
                    identifier title url description dueDate state{name} project{name}
                    comments(last:2){nodes{body}}
                }}}}"#;
                let reply = read(
                    http.post("https://api.linear.app/graphql")
                        .header("Authorization", key)
                        .json(&json!({"query":query})),
                )
                .await?;
                if !reply["errors"].is_null() {
                    return Err(INVALID);
                }
                linear(&reply)
            }
            _ => Err(CHANGED),
        }
    }

    async fn pulls(&self) -> Result<Vec<Row>> {
        let query = r#"query AiSync($owner:String!,$repo:String!){
            viewer{id} repository(owner:$owner,name:$repo){nameWithOwner
              pullRequests(first:2,states:[OPEN],orderBy:{field:UPDATED_AT,direction:DESC}){
                nodes{number title bodyText isDraft reviewDecision createdAt comments(last:2){nodes{bodyText}}}
              }
              merged:pullRequests(first:3,states:[MERGED],orderBy:{field:UPDATED_AT,direction:DESC}){
                nodes{number title bodyText mergedAt comments(last:2){nodes{bodyText}}}
              }
            }
        }"#;
        let mut pulls = vec![];
        for entry in self.settings["repos"].as_array().ok_or(INVALID)? {
            let repo = entry.as_str().ok_or(INVALID)?;
            let (owner, name) = repo.split_once('/').ok_or(INVALID)?;
            let data =
                github::provider::query(self.store.role, query, json!({"owner":owner,"repo":name}))
                    .await?;
            pulls.extend(pull_rows(&data, &self.identity, repo)?);
        }
        Ok(pulls)
    }
}
fn pull_rows(data: &Value, identity: &str, repo: &str) -> Result<Vec<Row>> {
    let mut pulls = vec![];
    if data["viewer"]["id"] != identity
        || !str_at(data, "/repository/nameWithOwner").eq_ignore_ascii_case(repo)
    {
        return Err(CHANGED);
    }
    for (path, merged, limit) in [
        ("/repository/pullRequests/nodes", false, 2),
        ("/repository/merged/nodes", true, 3),
    ] {
        for pr in list(data, path)?.iter().take(limit) {
            let n = pr["number"].as_u64().ok_or(INVALID)?;
            let mut r = row(
                &format!("{repo} #{n} {}", str_at(pr, "/title")),
                vec![
                    if merged {
                        "Merged".into()
                    } else if pr["isDraft"] == true {
                        "Draft".into()
                    } else {
                        "Open".into()
                    },
                    str_at(pr, "/reviewDecision").into(),
                    str_at(pr, if merged { "/mergedAt" } else { "/createdAt" }).into(),
                ],
                &format!("https://github.com/{repo}/pull/{n}"),
            );
            r.body = context(pr, "bodyText", "bodyText");
            pulls.push(r);
        }
    }
    Ok(pulls)
}
fn context(node: &Value, field: &str, comment: &str) -> String {
    let text = node[field].as_str().unwrap_or_default();
    let n = text.chars().count();
    let mut parts = vec![if n > 798 {
        format!(
            "{} … {}",
            text.chars().take(420).collect::<String>(),
            text.chars().skip(n - 375).collect::<String>()
        )
    } else {
        text.into()
    }];
    if let Some(comments) = node["comments"]["nodes"].as_array() {
        for item in comments.iter().take(2) {
            if let Some(text) = item[comment].as_str() {
                parts.push(text.chars().take(300).collect())
            }
        }
    }
    parts.join("\n")
}
fn linear(v: &Value) -> Result<Vec<Row>> {
    Ok(list(v, "/data/viewer/assignedIssues/nodes")?
        .iter()
        .take(6)
        .map(|n| {
            let mut r = row(
                &format!("{} {}", str_at(n, "/identifier"), str_at(n, "/title")),
                vec![
                    str_at(n, "/state/name").into(),
                    str_at(n, "/project/name").into(),
                    str_at(n, "/dueDate").into(),
                ],
                str_at(n, "/url"),
            );
            r.body = context(n, "description", "body");
            r
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn task_imports_only_share_current_scoped_metadata() {
        let store = Store::disconnected(crate::store::Role::Manager);
        for id in ["asana", "clickup", "todoist"] {
            let task = json!({"title":"Review","detail":"Due tomorrow","body":"private","url":""});
            let mut head = json!({
                "options":{"project":"42","fields":[true,true,false]},
                "paused":false,"key":"fixture","rows":vec![task; 10]
            });
            let access = from_head(&store, id, head.clone(), false).unwrap().unwrap();
            let rows = access.collect(false, None, false).await.unwrap();
            assert_eq!(rows.len(), 6);
            assert!(rows
                .iter()
                .all(|r| r.body.is_empty() && r.detail == "Due tomorrow"));
            head["options"]["project"] = json!("43");
            let changed = from_head(&store, id, head.clone(), false).unwrap().unwrap();
            assert_ne!(changed.source.binding, access.source.binding);
            head["error"] = json!("Refresh failed");
            let failed = from_head(&store, id, head.clone(), false).unwrap().unwrap();
            assert!(failed.collect(false, None, false).await.is_err());
            head["paused"] = json!(true);
            assert!(from_head(&store, id, head, false).unwrap().is_none());
        }
    }

    #[test]
    fn pages_require_provider_settings_both_permissions_and_a_safe_link() {
        for id in ["notion", "confluence"] {
            let app = crate::sync::apps::page_fixture(id);
            let settings = &app["options"];
            let rows = &app["rows"];
            let allowed = page_rows(id, settings, rows);
            assert_eq!(allowed.len(), 1);
            assert_eq!(allowed[0].body, "Payment migration depends on Ledger.");
            let mut disabled = settings.clone();
            disabled["fields"][1] = json!(false);
            assert!(page_rows(id, &disabled, rows).is_empty());
            disabled = settings.clone();
            if id == "notion" {
                disabled.as_object_mut().unwrap().remove("notionPageText");
            } else {
                disabled["fields"][2] = json!(false);
            }
            assert!(page_rows(id, &disabled, rows).is_empty());
            let mut foreign = settings.clone();
            if id == "notion" {
                foreign["site"] = json!("https://demo.atlassian.net");
            } else {
                foreign["notionPageText"] = json!(true);
            }
            assert!(page_rows(id, &foreign, rows).is_empty());
            let mut invalid = rows.clone();
            invalid[0]["body"] = json!("  ");
            assert!(page_rows(id, settings, &invalid).is_empty());
            for link in [
                "",
                "javascript:alert(1)",
                "https://demo.atlassian.net/wiki/pages/viewpage.action?pageId=1&token=x",
                "https://wrong.atlassian.net/wiki/pages/viewpage.action?pageId=1",
                "https://name:pw@www.notion.so/12345678123442348234123456789abc",
                "https://www.notion.so.example.org/12345678123442348234123456789abc",
                "http://www.notion.so/12345678123442348234123456789abc",
                "https://www.notion.so/login",
            ] {
                invalid = rows.clone();
                invalid[0]["url"] = json!(link);
                assert!(page_rows(id, settings, &invalid).is_empty());
            }
        }
    }

    #[test]
    fn github_limits_reads_to_original_repository_and_account() {
        let data = json!({"viewer":{"id":"viewer"},"repository":{"nameWithOwner":"demo/tools","pullRequests":{"nodes":[
            {"number":42,"title":"Release","bodyText":"Details","reviewDecision":"REVIEW_REQUIRED","comments":{"nodes":[{"bodyText":"Check the release"}]}}
        ]},"merged":{"nodes":[{"number":41,"title":"Deploy","mergedAt":"2030-01-01","bodyText":format!("{}Check logs","a".repeat(1700))}]}}});
        assert!(pull_rows(&data, "other", "demo/tools").is_err());
        assert!(pull_rows(&data, "viewer", "demo/other").is_err());
        let rows = pull_rows(&data, "viewer", "demo/tools").unwrap();
        assert!(rows[1].detail.contains("Merged"));
        assert!(rows[1].body.ends_with("Check logs"));
        assert_eq!(rows[0].url, "https://github.com/demo/tools/pull/42");
        assert_eq!(rows[0].body, "Details\nCheck the release");
        assert!(rows[0].detail.contains("REVIEW_REQUIRED"));
    }
    #[test]
    fn linear_keeps_dates_and_limits_comments() {
        let node = json!({"title":"Deploy","identifier":"ENG-42","state":{"name":"Blocked"},"dueDate":"2030-05-15","description":"Summary","comments":{"nodes":[{"body":"One"},{"body":"Two"},{"body":"Three"}]}});
        let data = json!({"data":{"viewer":{"assignedIssues":{"nodes":vec![node;10]}}}});
        let rows = linear(&data).unwrap();
        assert_eq!(rows.len(), 6);
        assert_eq!(rows[0].body, "Summary\nOne\nTwo");
        assert_eq!(rows[0].title, "ENG-42 Deploy");
        assert!(rows[0].detail.contains("2030-05-15"));
    }
}
