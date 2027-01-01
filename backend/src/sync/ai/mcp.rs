// A private transport per run. No TCP listener, config-supplied servers or model-provided URLs.
use super::sources::{Access, APPS};
use crate::sync::apps::model::Row;
use rmcp::{
    handler::server::router::tool::ToolRouter, model::CallToolRequestParams, tool, tool_handler,
    tool_router, ServerHandler, ServiceExt,
};
use std::{collections::HashMap, sync::Arc, time::Duration};

const UNAVAILABLE: &str = "Could not start the local MCP tools.";
#[derive(Clone)]
struct Reads {
    selected: Arc<HashMap<String, Access>>,
    isolated: bool,
    mail: Option<Arc<str>>,
    calendar_details: bool,
    tool_router: ToolRouter<Self>,
}
impl Reads {
    async fn read(&self, app: &str) -> String {
        let result = if let Some(source) = self.selected.get(app) {
            tokio::time::timeout(
                Duration::from_secs(55),
                source.collect(self.isolated, self.mail.as_deref(), self.calendar_details),
            )
            .await
            .unwrap_or(Err("The source timed out."))
        } else {
            Err("This source was not selected.")
        };
        serde_json::to_string(&result).expect("text rows")
    }
}
#[tool_router]
impl Reads {
    #[tool(
        description = "Read selected Span document excerpts",
        annotations(read_only_hint = true)
    )]
    async fn documents(&self) -> String {
        self.read("documents").await
    }
    #[tool(
        description = "Read the selected Gmail label",
        annotations(read_only_hint = true)
    )]
    async fn gmail(&self) -> String {
        self.read("gmail").await
    }
    #[tool(
        description = "Read selected Slack excerpts from mentions or scoped channel and thread history",
        annotations(read_only_hint = true)
    )]
    async fn slack(&self) -> String {
        self.read("slack").await
    }
    #[tool(
        description = "Read pull requests in selected GitHub repositories",
        annotations(read_only_hint = true)
    )]
    async fn github(&self) -> String {
        self.read("github").await
    }
    #[tool(
        description = "Read up to six synced Asana task titles and selected metadata",
        annotations(read_only_hint = true)
    )]
    async fn asana(&self) -> String {
        self.read("asana").await
    }
    #[tool(
        description = "Read up to six synced ClickUp task titles and selected metadata",
        annotations(read_only_hint = true)
    )]
    async fn clickup(&self) -> String {
        self.read("clickup").await
    }
    #[tool(
        description = "Read up to six synced Todoist task titles and selected metadata",
        annotations(read_only_hint = true)
    )]
    async fn todoist(&self) -> String {
        self.read("todoist").await
    }
    #[tool(
        description = "Read assigned Linear issues",
        annotations(read_only_hint = true)
    )]
    async fn linear(&self) -> String {
        self.read("linear").await
    }
    #[tool(
        description = "Read GitLab. Up to 6 open or merged requests in one project, with descriptions if enabled.",
        annotations(read_only_hint = true)
    )]
    async fn gitlab(&self) -> String {
        self.read("gitlab").await
    }
    #[tool(
        description = "Read Jira. 6 active sprint issues with status, due dates, descriptions and selected blocker or carryover details.",
        annotations(read_only_hint = true)
    )]
    async fn jira(&self) -> String {
        self.read("jira").await
    }
    #[tool(
        description = "Read Confluence. 6 recently edited pages from one space. Includes excerpts if Page text is enabled.",
        annotations(read_only_hint = true)
    )]
    async fn confluence(&self) -> String {
        self.read("confluence").await
    }
    #[tool(
        description = "Read Notion. 6 recently edited shared pages. Metadata only except for explicitly selected Knowledge excerpts.",
        annotations(read_only_hint = true)
    )]
    async fn notion(&self) -> String {
        self.read("notion").await
    }
    #[tool(
        description = "Read Google Meet. Up to 5 synced meetings, including selected transcript excerpts and action items.",
        annotations(read_only_hint = true)
    )]
    async fn googlemeet(&self) -> String {
        self.read("googlemeet").await
    }
    #[tool(
        description = "Read Google Drive. 6 synced files. Selected names and dates only. File contents stay in Drive.",
        annotations(read_only_hint = true)
    )]
    async fn googledrive(&self) -> String {
        self.read("googledrive").await
    }
    #[tool(
        description = "Read Google Calendar. Next 6 synced events across selected calendars. Include description excerpts and meeting format only with this run’s permission. Exclude private and declined events.",
        annotations(read_only_hint = true)
    )]
    async fn googlecalendar(&self) -> String {
        self.read("googlecalendar").await
    }
    #[tool(
        description = "Read Grafana. Up to 6 alerts with selected states and service labels.",
        annotations(read_only_hint = true)
    )]
    async fn grafana(&self) -> String {
        self.read("grafana").await
    }
    #[tool(
        description = "Read Sentry. Up to 6 unresolved issues with project, level and last-seen details.",
        annotations(read_only_hint = true)
    )]
    async fn sentry(&self) -> String {
        self.read("sentry").await
    }
    #[tool(
        description = "Read Datadog US1. Up to 6 monitors with overall state and monitor links.",
        annotations(read_only_hint = true)
    )]
    async fn datadog(&self) -> String {
        self.read("datadog").await
    }
    #[tool(
        description = "Read PagerDuty. Up to 6 recent incidents and on-call entries with selected severity and resolution details.",
        annotations(read_only_hint = true)
    )]
    async fn pagerduty(&self) -> String {
        self.read("pagerduty").await
    }
}
#[tool_handler(router=self.tool_router)]
impl ServerHandler for Reads {}

pub(super) async fn collect(
    selected: HashMap<String, Access>,
    isolated: bool,
    mail: Option<String>,
    calendar_details: bool,
) -> super::Result<Vec<(String, std::result::Result<Vec<Row>, String>)>> {
    let mut tool_router = Reads::tool_router();
    for id in APPS.into_iter().chain(["documents"]) {
        if !selected.contains_key(id) {
            tool_router.remove_route(id)
        }
    }
    let server = Reads {
        selected: Arc::new(selected),
        isolated,
        mail: mail.map(Arc::from),
        calendar_details,
        tool_router,
    };
    let (left, right) = tokio::io::duplex(65536);
    let (server, client) = tokio::join!(server.serve(left), ().serve(right));
    let _server = server.map_err(|_| UNAVAILABLE)?;
    let client = client.map_err(|_| UNAVAILABLE)?;
    let tools = client.list_all_tools().await.map_err(|_| UNAVAILABLE)?;
    let mut tasks = tokio::task::JoinSet::new();
    for tool in tools {
        let name = tool.name.to_string();
        if !(APPS.contains(&name.as_str()) || name == "documents")
            || !tool
                .annotations
                .is_some_and(|a| a.read_only_hint == Some(true))
        {
            return Err(UNAVAILABLE);
        }
        let peer = client.peer().clone();
        tasks.spawn(async move {
            let response = peer
                .call_tool(CallToolRequestParams::new(name.clone()))
                .await
                .map_err(|_| UNAVAILABLE)?;
            let content = response
                .content
                .first()
                .and_then(|c| c.as_text())
                .ok_or(UNAVAILABLE)?;
            let rows = serde_json::from_str(&content.text).map_err(|_| UNAVAILABLE)?;
            Ok::<_, &'static str>((name, rows))
        });
    }
    let mut replies = vec![];
    while let Some(result) = tasks.join_next().await {
        replies.push(result.map_err(|_| UNAVAILABLE)??)
    }
    let _ = client.cancel().await;
    replies.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(replies)
}
