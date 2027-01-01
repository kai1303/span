// Only the private Agent connection receives this capability. The model sees
// bounded projections and repository numbers or exact GitHub names, never checkout paths or patches.
use super::{
    records::{record, visible, Workspace},
    Result,
};
use crate::model::Snapshot;
use rmcp::schemars::{self, JsonSchema};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot};

pub const READ: [&str; 3] = [
    "factory_inspect_repository",
    "factory_discover_context",
    "factory_get_session",
];
pub const WRITE: [&str; 4] = [
    "factory_generate_tasks",
    "factory_generate_spec",
    "factory_revise_spec",
    "factory_start_coding",
];
pub struct Review {
    pub details: Value,
    pub decision: oneshot::Sender<bool>,
}
pub type Reviews = mpsc::UnboundedSender<Review>;

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Discover {
    /// Optional ticket ID or words from its title. Omit to list open tickets.
    query: Option<String>,
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Lookup {
    /// Exact session ID from discovery. Omit for recent sessions.
    session: Option<String>,
}
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum QualityCheck {
    Patch,
    Node,
    Npm,
    Auto,
}
#[derive(Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum Repository {
    Local(usize),
    GitHub(String),
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Inspect {
    /// Exact registered local number or GitHub name from discovery.
    repository: Repository,
    /// Factory version from discovery.
    version: u64,
    /// Relative path, or . for the repository root.
    path: String,
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Generate {
    /// True only when the user accepts the complete proposed design in this message. Include tasks unless a decision is still open.
    #[serde(default, rename = "designAgreed")]
    design_agreed: bool,
    ticket: String,
    /// Default node. Use patch, npm or auto (Autonomous) only if the user requests this check.
    check: Option<QualityCheck>,
    /// Copy the repository field from discovery: local number or exact GitHub owner/name.
    repository: Repository,
    /// Factory version from discovery.
    version: u64,
    /// The user's requirements, up to 3000 bytes.
    intake: String,
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Revise {
    /// True only when the user accepts the whole design including these changes, not just a single answer.
    #[serde(default, rename = "designAgreed")]
    design_agreed: bool,
    session: String,
    revision: usize,
    feedback: String,
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Start {
    session: String,
    revision: usize,
}

const STALE: &str = "Factory changed. Check the session and ticket again.";
const MISSING: &str = "No matching visible session.";
const OFFLINE: &str = "Cannot reach the local factory.";
const DECLINED: &str = "User declined. Do not retry.";

struct Board {
    snapshot: Snapshot,
    data: Value,
}
fn short(v: &Value, limit: usize) -> String {
    v.as_str().unwrap_or_default().chars().take(limit).collect()
}
fn rows(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn repository(path: &Value) -> String {
    path.as_str()
        .unwrap_or_default()
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .chars()
        .take(96)
        .collect()
}
// A checklist is a new immutable approval snapshot, but keeps its source design number.
fn design_version(revisions: &[Value]) -> usize {
    revisions
        .iter()
        .enumerate()
        .filter(|(i, row)| {
            *i == 0
                || row["feedback"]
                    .as_str()
                    .is_some_and(|text| !text.is_empty())
                || !row["documents"]["tasks"]
                    .as_str()
                    .is_some_and(|text| !text.is_empty())
        })
        .count()
}
fn session(run: &Value) -> Value {
    let revisions = rows(&run["specKit"]["revisions"]);
    let mut out = json!({"id":run["id"],"ticket":run["task"],"title":short(&run["title"],180),
        "stage":run["stage"],"repository":repository(&run["path"]),"revision":revisions.len(),"designVersion":design_version(revisions),
        "href":format!("#/factory?run={}",run["id"].as_str().unwrap_or_default())});
    if run["stage"] == "specReview" {
        if let Some(draft) = revisions.last() {
            out["tasksReady"] = json!(
                ["tasks", "analysis"]
                    .iter()
                    .all(|key| draft["documents"][key]
                        .as_str()
                        .is_some_and(|s| !s.trim().is_empty()))
                    && draft["documents"]["questions"]
                        .as_str()
                        .is_some_and(|s| s.trim().is_empty())
            );
            out["questions"] = json!(short(&draft["documents"]["questions"], 700));
        }
    }
    out
}
impl Board {
    fn repository_name(&self, path: &Value) -> String {
        let value = path.as_str().unwrap_or_default();
        value
            .strip_prefix("github:")
            .or_else(|| self.data["origins"].get(value)?.as_str())
            .map(str::to_owned)
            .unwrap_or_else(|| repository(path))
    }
    fn describe(&self, run: &Value) -> Value {
        let mut data = session(run);
        data["repository"] = json!(self.repository_name(&run["path"]));
        data
    }
    fn find(&self, id: &str) -> Result<&Value> {
        let run = rows(&self.data["runs"])
            .iter()
            .find(|r| r["id"] == id && r["stage"] != "discarded")
            .ok_or(MISSING)?;
        record(&self.snapshot, run["task"].as_str().ok_or(MISSING)?)?;
        Ok(run)
    }
    fn recent(&self) -> Vec<Value> {
        let allowed = visible(&self.snapshot);
        rows(&self.data["runs"])
            .iter()
            .filter(|r| {
                r["stage"] != "discarded"
                    && r["task"].as_str().is_some_and(|id| allowed.contains(id))
            })
            .take(10)
            .map(|run| self.describe(run))
            .collect()
    }
}

impl Workspace {
    async fn factory_board(&self) -> Result<Board> {
        if self.reviews.is_none() || !matches!(self.space.as_str(), "personal" | "ic") {
            return Err(OFFLINE);
        }
        let snapshot = self.load(None).await?;
        let response = self
            .client
            .get(format!("{}/factory", self.base))
            .send()
            .await
            .map_err(|_| OFFLINE)?;
        if !response.status().is_success() {
            return Err(OFFLINE);
        }
        if response.headers().get("etag").and_then(|v| v.to_str().ok())
            != Some(format!("\"{}\"", snapshot.revision).as_str())
        {
            return Err(STALE);
        }
        let data = response.json().await.map_err(|_| OFFLINE)?;
        Ok(Board { snapshot, data })
    }
    pub async fn discover(&self, filter: Discover) -> Result<Value> {
        let query = filter.query.unwrap_or_default().to_lowercase();
        if query.len() > 500 {
            return Err("Use a shorter ticket search.");
        }
        let board = self.factory_board().await?;
        let allowed = visible(&board.snapshot);
        let public = |row: &&Value| row["id"].as_str().is_some_and(|id| allowed.contains(id));
        let items = &board.snapshot.data.items;
        let mut ranked = Vec::new();
        for row in items.iter().filter(public).filter(|r| {
            r["kind"] == "issue" && r["status"] != "Completed" && r["status"] != "Canceled"
        }) {
            let title = short(&row["title"], 500).to_lowercase();
            let score = if short(&row["id"], 100).to_lowercase() == query {
                usize::MAX
            } else {
                query
                    .split_whitespace()
                    .filter(|word| title.contains(word))
                    .count()
            };
            if query.trim().is_empty() || score > 0 {
                ranked.push((score, row))
            }
        }
        ranked.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
        let tickets: Vec<_> = ranked
            .iter()
            .take(12)
            .map(|(_, r)| {
                let project = r["projectId"].as_str().filter(|p| !p.is_empty());
                let documents: Vec<_> = items
                    .iter()
                    .filter(public)
                    .filter(|doc| {
                        doc["kind"] == "document"
                            && project.is_some()
                            && doc["projectId"] == r["projectId"]
                    })
                    .take(3)
                    .map(|d| json!({"id":d["id"],"title":short(&d["title"],100)}))
                    .collect();
                json!({"id":r["id"],"title":short(&r["title"],180),"documents":documents})
            })
            .collect();
        let available = rows(&board.data["available"]);
        let mut repositories: Vec<_> = rows(&board.data["repositories"])
            .iter()
            .enumerate()
            .filter_map(|(i, path)| {
                let mut row = json!({"repository":i+1,"name":repository(path)});
                if let Some(slug) = path.as_str().and_then(|p| board.data["origins"].get(p)) {
                    if available.contains(slug) {
                        return None;
                    }
                    row["github"] = slug.clone();
                }
                Some(row)
            })
            .collect();
        repositories.extend(available.iter().map(|slug|json!({"repository":slug,"name":repository(slug),"github":slug,"cloneIfMissing":true})));
        Ok(
            json!({"version":board.data["version"],"tickets":tickets,"total":ranked.len(),"repositories":repositories,"sessions":board.recent()}),
        )
    }
    pub async fn lookup(&self, input: Lookup) -> Result<Value> {
        let board = self.factory_board().await?;
        if let Some(id) = input.session {
            let run = board.find(&id)?;
            let mut data = board.describe(run);
            if let Some(draft) = rows(&run["specKit"]["revisions"]).last() {
                data["specExcerpt"] = json!(short(&draft["documents"]["spec"], 6000));
                data["planExcerpt"] = json!(short(&draft["documents"]["plan"], 4000));
                data["tasksExcerpt"] = json!(short(&draft["documents"]["tasks"], 6000));
                data["analysisExcerpt"] = json!(short(&draft["documents"]["analysis"], 2000));
            }
            return Ok(data);
        }
        Ok(json!({"sessions":board.recent()}))
    }
    pub async fn inspect(&self, input: Inspect) -> Result<Value> {
        let board = self.factory_board().await?;
        if board.data["version"] != input.version {
            return Err(STALE);
        }
        if rows(&board.data["profiles"]["intake"]["disabled"])
            .iter()
            .any(|v| v == "source")
        {
            return Err("Repository inspection is disabled for Intake.");
        }
        let local = rows(&board.data["repositories"]);
        let repo = match input.repository {
            Repository::Local(n) => local.get(n.checked_sub(1).ok_or(STALE)?),
            Repository::GitHub(slug) => local.iter().find(|v| {
                v.as_str()
                    .is_some_and(|path| board.data["origins"][path] == slug)
            }),
        }
        .and_then(Value::as_str)
        .ok_or("No registered local copy. Do not clone during discussion.")?
        .to_owned();
        let display = board.repository_name(&json!(repo));
        let entry = repository(&json!(input.path));
        let mut result = tokio::task::spawn_blocking(move || {
            crate::factory::inspect_repository(&repo, &input.path)
        })
        .await
        .map_err(|_| OFFLINE)??;
        result["repository"] = json!(display);
        result["entry"] = json!(entry);
        Ok(result)
    }
    pub async fn generate(&self, input: Generate) -> Result<Value> {
        let board = self.factory_board().await?;
        if board.data["version"] != input.version {
            return Err(STALE);
        }
        let row = record(&board.snapshot, &input.ticket)?;
        if row["kind"] != "issue" || row["status"] == "Completed" || row["status"] == "Canceled" {
            return Err("Choose an open ticket.");
        }
        let path = match input.repository {
            Repository::Local(n) => rows(&board.data["repositories"])
                .get(n.checked_sub(1).ok_or(STALE)?)
                .and_then(Value::as_str)
                .ok_or(STALE)?
                .to_owned(),
            Repository::GitHub(slug)
                if rows(&board.data["available"]).iter().any(|v| v == &slug) =>
            {
                format!("github:{slug}")
            }
            _ => return Err(STALE),
        };
        let notes = input.intake.trim();
        if notes.len() > 3000 || notes.contains('\0') {
            return Err("Shorten the requirements.");
        }
        let check = input.check.unwrap_or(QualityCheck::Node);
        let mut body = json!({"task":input.ticket,"path":path,"specKit":true,"designAgreed":input.design_agreed,"check":check,"intake":notes});
        if let Some(chat) = &self.triage_chat {
            body["triageChat"] = json!(chat);
            body["intakeSelection"] = json!(self.intake_selection);
        }
        let preview = path.starts_with("github:").then(|| {
            json!({
                "action": "generate", "title": row["title"], "task": input.ticket,
                "path": path, "notes": notes, "check": check, "designAgreed": input.design_agreed
            })
        });
        let display = board.repository_name(&body["path"]);
        let mut result = self.submit_factory(&board, None, body, preview).await?;
        result["repository"] = json!(display);
        Ok(result)
    }
    pub async fn revise(&self, input: Revise) -> Result<Value> {
        let feedback = input.feedback.trim();
        if feedback.is_empty() || feedback.len() > 3000 || feedback.contains('\0') {
            return Err("Provide revision feedback up to 3000 bytes.");
        }
        self.spec_action(
            input.session,
            input.revision,
            "revise",
            Some((feedback, input.design_agreed)),
        )
        .await
    }
    pub async fn generate_tasks(&self, input: Start) -> Result<Value> {
        self.spec_action(input.session, input.revision, "tasks", None)
            .await
    }
    pub async fn start_coding(&self, input: Start) -> Result<Value> {
        self.spec_action(input.session, input.revision, "approve", None)
            .await
    }
    async fn spec_action(
        &self,
        id: String,
        revision: usize,
        action: &str,
        notes: Option<(&str, bool)>,
    ) -> Result<Value> {
        let board = self.factory_board().await?;
        let run = board.find(&id)?;
        let drafts = rows(&run["specKit"]["revisions"]);
        if run["stage"] != "specReview"
            || revision == 0
            || drafts.len() != revision
            || !run["specKit"]["approved"].is_null()
        {
            return Err(STALE);
        }
        if action != "approve"
            && run["triageChat"]
                .as_str()
                .is_some_and(|owner| self.triage_chat.as_deref() != Some(owner))
        {
            return Err("Continue in this draft's original Intake conversation.");
        }
        let mut body = json!({"revision":revision,"action":action});
        if action != "approve" && self.intake_selection.is_some() {
            body["intakeSelection"] = json!(self.intake_selection);
        }
        if let Some((feedback, agreed)) = notes {
            body["designAgreed"] = json!(agreed);
            body["feedback"] = json!(feedback);
        } else if !drafts[revision - 1]["documents"]["questions"]
            .as_str()
            .is_some_and(|s| s.trim().is_empty())
        {
            return Err("Resolve the open design questions first.");
        } else if action == "tasks" && session(run)["tasksReady"] == true {
            return Err("Tasks are already prepared for this design.");
        } else if action == "approve" && session(run)["tasksReady"] != true {
            return Err("Generate and review tasks before starting Coding and Testing.");
        }
        let preview = (!matches!(action, "revise" | "tasks")).then(|| {
            json!({
                "action": action, "session": id, "revision": revision,
                "title": run["title"], "path": run["path"], "task": run["task"],
                "check": run["check"], "base": run["base"], "notes": ""
            })
        });
        let mut result = self
            .submit_factory(&board, Some(&id), body, preview)
            .await?;
        result["requestedRevision"] = json!(revision);
        result["designVersion"] = json!(design_version(drafts));
        result["repository"] = json!(board.repository_name(&run["path"]));
        if action == "approve" {
            result["check"] = run["check"].clone();
        }
        Ok(result)
    }
    async fn submit_factory(
        &self,
        board: &Board,
        id: Option<&str>,
        body: Value,
        review: Option<Value>,
    ) -> Result<Value> {
        if body.to_string().len() > 4096 {
            return Err("Shorten the request.");
        }
        if let Some(details) = review {
            let (decision, wait) = oneshot::channel();
            self.reviews
                .as_ref()
                .ok_or(OFFLINE)?
                .send(Review { details, decision })
                .map_err(|_| OFFLINE)?;
            if !wait.await.map_err(|_| "Review expired.")? {
                return Err(DECLINED);
            }
        }
        let suffix = id
            .map(|id| format!("/{id}/specification"))
            .unwrap_or_default();
        let response = self
            .client
            .post(format!("{}/factory/runs{suffix}", self.base))
            .header("If-Match", format!("\"{}\"", board.snapshot.revision))
            .header(
                "X-Factory-Version",
                board.data["version"].as_u64().ok_or(STALE)?,
            )
            .json(&body)
            .send()
            .await
            .map_err(|_| "Outcome unknown. Check the factory before retrying.")?;
        match response.status().as_u16() {
            202 => (),
            409 | 412 => {
                return Err("Factory busy or stale. Check the latest session before retrying.")
            }
            _ => return Err("Factory rejected the request. Review the ticket and repository."),
        }
        let data: Value = response.json().await.map_err(|_| OFFLINE)?;
        if id.is_none() {
            if let Some((index, queued)) = rows(&data["queue"])
                .iter()
                .enumerate()
                .find(|(_, q)| q["task"] == body["task"])
            {
                return Ok(json!({
                    "id":queued["id"], "ticket":queued["task"], "title":short(&queued["title"],180),
                    "stage":"queued", "position":index + 1, "href":"#/factory"
                }));
            }
        }
        let run = rows(&data["runs"])
            .iter()
            .find(|r| match id {
                Some(id) => r["id"] == id,
                None => r["task"] == body["task"],
            })
            .ok_or(MISSING)?;
        Ok(session(run))
    }
}
