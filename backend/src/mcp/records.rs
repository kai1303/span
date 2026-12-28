use super::{
    entities::{fields as public_fields, neighbors, KINDS},
    Result,
};
use crate::{domain::activity::reportable_records, model::Snapshot};
use reqwest::{Client, Method};
use rmcp::schemars::{self, JsonSchema};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::BTreeSet, time::Duration};

const OFFLINE: &str = "Cannot reach the local Span API. Start the API and retry.";
const STALE: &str = "Workspace changed. Read the latest revision and review the change again.";
const MISSING: &str = "Record not found in this workspace.";

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Find {
    query: Option<String>,
    /// task, project, document, link, meeting, risk, stakeholder, decision, commitment, objective, initiative, budget, metric, service, deployment or incident. Omit for all visible kinds.
    kind: Option<String>,
    status: Option<String>,
    /// Filter tasks by the exact project ID.
    project_id: Option<String>,
    offset: Option<usize>,
    /// From 1 to 25, default 10.
    limit: Option<usize>,
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Get {
    id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NewTask {
    revision: u64,
    title: String,
    description: Option<String>,
    project_id: Option<String>,
    /// Optional due date in YYYY-MM-DD format.
    due: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ChangeStatus {
    revision: u64,
    id: String,
    /// Backlog, Planned, In Progress, Completed or Canceled.
    status: String,
}

#[derive(Clone)]
pub struct Workspace {
    client: Client,
    base: String,
    space: String,
}

fn visible(snapshot: &Snapshot) -> BTreeSet<&str> {
    reportable_records(&snapshot.data.items, KINDS)
}

pub(super) fn record<'a>(snapshot: &'a Snapshot, id: &str) -> Result<&'a Value> {
    visible_record(snapshot, id, &visible(snapshot))
}

fn visible_record<'a>(
    snapshot: &'a Snapshot,
    id: &str,
    allowed: &BTreeSet<&str>,
) -> Result<&'a Value> {
    if !allowed.contains(id) {
        return Err(MISSING);
    }
    snapshot
        .data
        .items
        .iter()
        .find(|row| row["id"] == id)
        .ok_or(MISSING)
}

impl Workspace {
    pub fn new(space: &str) -> Result<Self> {
        if !matches!(space, "personal" | "example" | "ic" | "ic-example") {
            return Err("Choose one Span workspace: example, personal, ic-example or ic.");
        }
        let port = if std::env::var_os("WORKSPACE_TEST_DB").is_some() {
            5188
        } else {
            5187
        };
        let client = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(5))
            .build()
            .map_err(|_| OFFLINE)?;
        Ok(Self {
            client,
            base: format!("http://127.0.0.1:{port}/api/v1/workspaces/{space}"),
            space: space.into(),
        })
    }

    async fn load(&self, expected: Option<u64>) -> Result<Snapshot> {
        let response = self
            .client
            .get(&self.base)
            .send()
            .await
            .map_err(|_| OFFLINE)?;
        if !response.status().is_success() {
            return Err(OFFLINE);
        }
        let snapshot: Snapshot = response.json().await.map_err(|_| OFFLINE)?;
        if expected.is_some_and(|r| r != snapshot.revision) {
            return Err(STALE);
        }
        Ok(snapshot)
    }

    pub async fn search(&self, filter: Find) -> Result<Value> {
        let limit = filter.limit.unwrap_or(10);
        if !(1..=25).contains(&limit) {
            return Err("Limit must be between 1 and 25.");
        }
        let kind = match filter.kind.as_deref() {
            Some("task") => Some("issue"),
            Some("initiative") => Some("strategy"),
            Some(k) if KINDS.contains(&k) => Some(k),
            None => None,
            _ => return Err("Choose a public Span record kind."),
        };
        let query = filter.query.unwrap_or_default().trim().to_lowercase();
        let snapshot = self.load(None).await?;
        let visible = visible(&snapshot);
        let rows = snapshot.data.items.iter().filter(|r| {
            visible.contains(r["id"].as_str().unwrap_or_default())
                && kind.is_none_or(|k| r["kind"] == k)
                && filter.status.as_ref().is_none_or(|s| r["status"] == *s)
                && filter
                    .project_id
                    .as_ref()
                    .is_none_or(|p| r["kind"] == "issue" && r["projectId"] == *p)
                && ["title", "id"].iter().any(|key| {
                    r[*key]
                        .as_str()
                        .is_some_and(|v| v.to_lowercase().contains(&query))
                })
        });
        let offset = filter.offset.unwrap_or_default();
        let mut items = Vec::with_capacity(limit);
        let mut total = 0;
        for row in rows {
            if total >= offset && items.len() < limit {
                items.push(public_fields(row, false));
            }
            total += 1;
        }
        Ok(json!({"workspace":self.space,"revision":snapshot.revision,"total":total,"items":items}))
    }

    pub async fn get(&self, get: Get) -> Result<Value> {
        let snapshot = self.load(None).await?;
        let allowed = visible(&snapshot);
        let row = visible_record(&snapshot, &get.id, &allowed)?;
        let related = neighbors(&snapshot, &allowed, &get.id);
        Ok(
            json!({"workspace":self.space,"revision":snapshot.revision,"record":public_fields(row,true),"relationships":related}),
        )
    }

    pub async fn task(&self, task: NewTask, save: bool) -> Result<Value> {
        let snapshot = self.load(Some(task.revision)).await?;
        let title = task.title.trim();
        let body = task.description.unwrap_or_default();
        if title.is_empty() || title.encode_utf16().count() > 500 || body.len() > 8000 {
            return Err("Use a title of 1–500 characters and a description up to 8000 bytes.");
        }
        let mut fields = json!({"title":title,"body":body,"status":"Backlog"});
        if let Some(id) = task.project_id {
            if record(&snapshot, &id)?["kind"] != "project" {
                return Err(MISSING);
            }
            fields["projectId"] = json!(id);
        }
        if let Some(date) = task.due {
            if !chrono::NaiveDate::parse_from_str(&date, "%Y-%m-%d")
                .is_ok_and(|d| d.to_string() == date)
            {
                return Err("Use a valid YYYY-MM-DD due date.");
            }
            fields["target"] = json!(date);
        }
        if !save {
            return Ok(json!({"draft":fields,"saved":false}));
        }
        self.write(Method::POST, "/tasks", task.revision, fields)
            .await
    }

    pub async fn update_draft(&self, update: super::update::TaskUpdate) -> Result<Value> {
        let snapshot = self.load(Some(update.revision)).await?;
        update.preview(&self.space, snapshot)
    }

    pub async fn record_draft(&self, update: super::update::RecordUpdate) -> Result<Value> {
        let snapshot = self.load(Some(update.revision)).await?;
        update.preview(&self.space, snapshot)
    }

    pub async fn status(&self, change: ChangeStatus) -> Result<Value> {
        let snapshot = self.load(Some(change.revision)).await?;
        if record(&snapshot, &change.id)?["kind"] != "issue" {
            return Err(MISSING);
        }
        self.write(
            Method::PATCH,
            &format!("/tasks/{}", change.id),
            change.revision,
            json!({"status":change.status}),
        )
        .await
    }

    async fn write(
        &self,
        method: Method,
        path: &str,
        revision: u64,
        fields: Value,
    ) -> Result<Value> {
        let response = self
            .client
            .request(method, format!("{}{path}", self.base))
            .header("If-Match", format!("\"{revision}\""))
            .json(&fields)
            .send()
            .await
            .map_err(|_| "Write outcome unknown. Check the workspace before retrying.")?;
        match response.status().as_u16() {
            412 => return Err(STALE),
            200 | 201 => (),
            _ => return Err("Span rejected the change. Check the task fields and current status."),
        }
        let row: Value = response
            .json()
            .await
            .map_err(|_| "Check the workspace before retrying.")?;
        Ok(json!({"workspace":self.space,"revision":revision+1,"record":public_fields(&row,false)}))
    }
}
