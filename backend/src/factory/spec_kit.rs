// Planning and coverage use structured data. Coding materializes the approved
// documents for GitHub's native Codex skill in a fresh disposable checkout.
use super::{Check, Run, Stage};
use crate::model::{Outcome, Problem};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub(super) const VERSION: &str = "1.5.1";
const INVALID: &str = "Spec Kit returned an incomplete draft. No implementation was started.";
pub(super) static REQUIREMENT: std::sync::LazyLock<regex::Regex> =
    std::sync::LazyLock::new(|| regex::Regex::new(r"\bFR-[0-9]{3}\b").unwrap());
const LIMIT: usize = 48 * 1024;

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct Dossier {
    version: String,
    request: Value,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    intake: String,
    revisions: Vec<Revision>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    preparing_tasks: bool,
    // One planning request only. Never carried into a later revision or coding approval.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) design_agreed: bool,
    feedback: String,
    pub(super) approved: Option<usize>,
    pub(super) review: String,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
struct Revision {
    // Older drafts are complete plans. A conversation summary still needs
    // its full package when the user agrees, even via the tasks action.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    summary: bool,
    feedback: String,
    documents: Documents,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    clarifications: Vec<Clarification>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Clarification {
    question: String,
    options: Vec<String>,
    recommend_first: bool,
}

// Keep the plain question text for older sessions, MCP and the coding gate.
// Only new planner responses carry structured choices.
fn parse_draft(output: &str) -> Result<(Documents, Vec<Clarification>), &'static str> {
    if output.len() > LIMIT {
        return Err(INVALID);
    }
    let mut draft: Value = serde_json::from_str(output).map_err(|_| INVALID)?;
    let mut choices: Vec<Clarification> = vec![];
    if draft["questions"].is_array() {
        choices = serde_json::from_value(draft["questions"].take()).map_err(|_| INVALID)?;
        if choices.len() > 3 {
            return Err(INVALID);
        }
        let mut seen = std::collections::HashSet::new();
        for entry in &mut choices {
            entry.question = entry.question.trim().to_string();
            if entry.question.is_empty()
                || entry.question.len() > 480
                || entry.question.contains(char::is_control)
                || !seen.insert(entry.question.to_lowercase())
                || !(2..=4).contains(&entry.options.len())
            {
                return Err(INVALID);
            }
            let mut labels = std::collections::HashSet::new();
            for label in &mut entry.options {
                *label = label.trim().to_string();
                if label.is_empty()
                    || label.len() > 220
                    || label.contains(char::is_control)
                    || !labels.insert(label.to_lowercase())
                {
                    return Err(INVALID);
                }
            }
        }
        draft["questions"] = json!(choices
            .iter()
            .map(|q| q.question.as_str())
            .collect::<Vec<_>>()
            .join("\n"));
    }
    let documents = serde_json::from_value(draft).map_err(|_| INVALID)?;
    Ok((documents, choices))
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
struct Documents {
    research: String,
    spec: String,
    plan: String,
    #[serde(default)]
    tasks: String,
    #[serde(default)]
    analysis: String,
    questions: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, tag = "action", rename_all = "camelCase")]
pub enum SpecDecision {
    Tasks {
        revision: usize,
    },
    Approve {
        revision: usize,
    },
    Revise {
        revision: usize,
        feedback: String,
        #[serde(default, rename = "designAgreed")]
        design_agreed: bool,
    },
}

pub(super) fn schema(fields: &[&str]) -> Value {
    let mut properties = json!({});
    for &key in fields {
        properties[key] = json!({"type":"string"});
    }
    if fields.contains(&"questions") {
        properties["questions"] = json!({
            "type":"array", "maxItems":1,
            "items":{
                "type":"object", "additionalProperties":false,
                "required":["question","options","recommendFirst"],
                "properties":{
                    "question":{"type":"string"},
                    "options":{"type":"array","minItems":2,"maxItems":4,"items":{"type":"string"}},
                    "recommendFirst":{"type":"boolean"}
                }
            }
        });
    }
    json!({"type":"object","additionalProperties":false,"properties":properties,"required":fields})
}

pub(super) fn task_lines(tasks: &str) -> impl Iterator<Item = &str> {
    static TASK: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"^- \[ \] T[0-9]{3} +\S").unwrap());
    tasks.lines().filter(|line| TASK.is_match(line))
}

impl Documents {
    fn valid_checklist(&self) -> bool {
        let covered: std::collections::HashSet<_> = task_lines(&self.tasks)
            .flat_map(|line| REQUIREMENT.find_iter(line).map(|id| id.as_str()))
            .collect();
        self.ready()
            && !covered.is_empty()
            && !self
                .tasks
                .to_ascii_uppercase()
                .contains("NEEDS CLARIFICATION")
            && REQUIREMENT
                .find_iter(&self.spec)
                .all(|id| covered.contains(id.as_str()))
    }

    fn ready(&self) -> bool {
        self.questions.trim().is_empty()
            && !self.plan.trim().is_empty()
            && !self.tasks.trim().is_empty()
            && !self.analysis.trim().is_empty()
    }
}

impl Dossier {
    // Requirement numbers are local to a revision. Never return the prose or draft IDs.
    pub(super) fn requirements(&self, plan: &str) -> Vec<Value> {
        let Some(revision) = self
            .revisions
            .last()
            .filter(|_| self.approved == Some(self.revisions.len()))
        else {
            return vec![];
        };
        fn references(text: &str) -> std::collections::BTreeSet<&str> {
            REQUIREMENT.find_iter(text).map(|m| m.as_str()).collect()
        }
        let planned = references(plan);
        let reviewed = references(&self.review);
        references(&revision.documents.spec)
            .into_iter()
            .map(|id| {
                json!({
                    "id": id,
                    "inTestPlan": planned.contains(id),
                    "inReview": reviewed.contains(id),
                })
            })
            .collect()
    }

    pub(super) fn discussion_brief(&self) -> String {
        format!(
            "{}\n{}",
            self.request["description"].as_str().unwrap_or_default(),
            self.intake
        )
    }
    pub(super) fn discussion_spec(&self) -> Option<&str> {
        self.revisions.last().map(|r| r.documents.spec.as_str())
    }

    pub fn new(request: Value, intake: &str) -> Outcome<Self> {
        let intake = intake.trim();
        if intake.len() > 3000 || intake.contains('\0') {
            return Err(Problem::invalid(
                "Provide intake notes of up to 3,000 bytes.",
            ));
        }
        Ok(Self {
            version: VERSION.into(),
            request,
            intake: intake.into(),
            revisions: vec![],
            preparing_tasks: false,
            design_agreed: false,
            feedback: String::new(),
            approved: None,
            review: String::new(),
        })
    }

    pub fn proposal(&self, check: Check) -> Value {
        let mut prompt = self.request.clone();
        prompt["specKit"] = json!({
            "version":VERSION,"phase":"triage","checks":check,
            "previous":self.revisions.last(),
            "intake":self.intake,
            "feedback":self.feedback
        });
        if self.design_agreed {
            prompt["specKit"]["designAgreed"] = json!(true);
        }
        prompt
    }

    pub(super) fn record_intake(&mut self, output: &str) -> Result<String, &'static str> {
        let summary = !self.design_agreed && !self.preparing_tasks;
        let reply = self.record_reply(output)?;
        self.revisions.last_mut().ok_or(INVALID)?.summary = summary;
        Ok(reply)
    }

    // Only publish the chat reply once the accompanying documents pass validation.
    // Keep conversational text out of the approved implementation documents.
    pub(super) fn record_reply(&mut self, output: &str) -> Result<String, &'static str> {
        if output.len() > LIMIT {
            return Err(INVALID);
        }
        let mut data: Value = serde_json::from_str(output).map_err(|_| INVALID)?;
        let reply = data
            .as_object_mut()
            .and_then(|fields| fields.remove("explanation"))
            .ok_or(INVALID)?;
        let text = reply.as_str().ok_or(INVALID)?.trim();
        if text.is_empty() || text.len() > 4096 || text.contains('\0') {
            return Err(INVALID);
        }
        if self.preparing_tasks && data.get("questions").is_some() {
            // Analysis can reopen a decision, never rewrite the agreed design.
            let prior = &self.revisions.last().ok_or(INVALID)?.documents;
            if !data["questions"].as_array().is_some_and(|q| q.len() == 1)
                || data["spec"] != prior.spec
                || data["research"] != prior.research
                || data["plan"] != prior.plan
            {
                return Err(INVALID);
            }
        }
        let documents = data.to_string();
        if self.preparing_tasks && data.get("questions").is_none() {
            self.record_tasks(&documents)?;
        } else {
            self.record(&documents)?;
        }
        Ok(text.to_owned())
    }

    pub fn record(&mut self, output: &str) -> Result<(), &'static str> {
        let (docs, clarifications) = parse_draft(output)?;
        if (docs.questions.trim().is_empty() && docs.plan.trim().is_empty())
            || [&docs.research, &docs.spec]
                .iter()
                .any(|s| s.trim().is_empty())
            || (if self.design_agreed && docs.questions.trim().is_empty() {
                !docs.valid_checklist()
            } else {
                !docs.tasks.is_empty() || !docs.analysis.is_empty()
            })
            || (docs.questions.trim().is_empty()
                && (!REQUIREMENT.is_match(&docs.spec)
                    || [&docs.spec, &docs.plan]
                        .iter()
                        .any(|s| s.to_ascii_uppercase().contains("NEEDS CLARIFICATION"))))
        {
            return Err(INVALID);
        }
        self.preparing_tasks = false;
        self.design_agreed = false;
        self.revisions.push(Revision {
            summary: false,
            feedback: std::mem::take(&mut self.feedback),
            documents: docs,
            clarifications,
        });
        Ok(())
    }

    // A task turn may append a checklist and analysis only. Never let it rewrite the agreed design.
    pub fn record_tasks(&mut self, output: &str) -> Result<(), &'static str> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Checklist {
            tasks: String,
            analysis: String,
        }
        if !self.preparing_tasks || output.len() > LIMIT {
            return Err(INVALID);
        }
        let Checklist { tasks, analysis } = serde_json::from_str(output).map_err(|_| INVALID)?;
        let previous = self.revisions.last().ok_or(INVALID)?;
        let mut documents = previous.documents.clone();
        if !documents.tasks.is_empty() {
            return Err(INVALID);
        }
        documents.tasks = tasks;
        documents.analysis = analysis;
        if !documents.valid_checklist() {
            return Err(INVALID);
        }
        if serde_json::to_vec(&documents).map_err(|_| INVALID)?.len() > LIMIT {
            return Err(INVALID);
        }
        self.preparing_tasks = false;
        self.design_agreed = false;
        self.revisions.push(Revision {
            summary: false,
            documents,
            feedback: String::new(),
            clarifications: vec![],
        });
        Ok(())
    }

    // Approval still uses the unique snapshot index. A separate tasks-only turn
    // copies the previous design exactly and has no revision feedback.
    pub(super) fn design_version(&self) -> usize {
        self.revisions
            .iter()
            .enumerate()
            .filter(|(i, r)| *i == 0 || !r.feedback.is_empty() || r.documents.tasks.is_empty())
            .count()
    }

    pub(super) fn tasks_ready(&self) -> bool {
        self.revisions.last().is_some_and(|r| r.documents.ready())
    }

    pub(super) fn discussion_state(&self) -> Value {
        let draft = self.revisions.last().map(|r| &r.documents);
        json!({"revision":self.revisions.len(), "designVersion":self.design_version(), "tasksReady":draft.is_some_and(Documents::ready),
            "questions":draft.map(|d|super::transcript::clean(&d.questions))})
    }

    fn approved_revision(&self) -> Result<&Revision, &'static str> {
        self.revisions
            .last()
            .filter(|r| {
                self.approved == Some(self.revisions.len())
                    && self.version == VERSION
                    && r.documents.ready()
            })
            .ok_or("Approve the current specification before coding.")
    }

    pub(super) fn approved_tasks(&self) -> Result<&str, &'static str> {
        Ok(&self.approved_revision()?.documents.tasks)
    }

    pub fn handoff(&self, check: Check) -> Result<Value, &'static str> {
        let approved = self.approved_revision()?;
        let mut prompt = self.request.clone();
        prompt["specKit"] = json!({
            "version":VERSION,"phase":"implement","checks":check,
            "revision":self.approved,"approved":approved
        });
        Ok(prompt)
    }
}

// The board version protects against concurrent writes. The explicit document
// revision also guards dialogs left open while background refreshes advance it.
pub(super) fn decide(run: &mut Run, decision: SpecDecision, current: &Value) -> Outcome<Value> {
    let tasks = matches!(decision, SpecDecision::Tasks { .. });
    let (revision, feedback) = match decision {
        SpecDecision::Tasks { revision } | SpecDecision::Approve { revision } => (revision, None),
        SpecDecision::Revise {
            revision,
            feedback,
            design_agreed,
        } => (revision, Some((feedback, design_agreed))),
    };
    let conflict = || Problem(409, "Refresh and review the current specification.".into());
    let kit = run.spec_kit.as_mut().ok_or_else(conflict)?;
    if run.stage != Stage::SpecReview
        || kit.version != VERSION
        || revision != kit.revisions.len()
        || kit.approved.is_some()
    {
        return Err(conflict());
    }
    if current != &kit.request {
        return Err(Problem(
            409,
            "The ticket changed. Start a new run for the updated ticket.".into(),
        ));
    }
    let latest = kit.revisions.last().ok_or_else(conflict)?;
    if (tasks || feedback.is_some())
        && kit
            .revisions
            .iter()
            .map(|r| serde_json::to_vec(r).unwrap().len())
            .sum::<usize>()
            > 256 * 1024
    {
        return Err(Problem(
            409,
            "Specification history is full. Start a new run.".into(),
        ));
    }
    run.error.clear();
    if tasks {
        if !latest.documents.questions.trim().is_empty() || !latest.documents.tasks.is_empty() {
            return Err(Problem(409,"Resolve design questions first. A prepared checklist requires a new design revision before regeneration.".into()));
        }
        if latest.summary {
            kit.design_agreed = true;
            let mut prompt = kit.proposal(run.check);
            prompt["specKit"]["fromSummary"] = json!(true);
            run.stage = Stage::Planning;
            run.event("Preparing the specification, plan and tasks");
            return Ok(prompt);
        }
        kit.preparing_tasks = true;
        let mut prompt = kit.request.clone();
        prompt["specKit"] = json!({"version":VERSION,"phase":"tasks","checks":run.check,
            "revision":revision, "design":latest.documents});
        run.stage = Stage::Planning;
        let version = kit.design_version();
        run.event(&format!("Preparing tasks for design v{version}"));
        return Ok(prompt);
    }
    if let Some((notes, agreed)) = feedback {
        let notes = notes.trim();
        if notes.is_empty() || notes.len() > 3000 {
            return Err(Problem::invalid(
                "Provide revision notes of up to 3,000 bytes.",
            ));
        }
        kit.feedback = notes.into();
        kit.design_agreed = agreed;
        run.stage = Stage::Planning;
        Ok(kit.proposal(run.check))
    } else {
        if !latest.documents.questions.trim().is_empty() {
            return Err(Problem(
                409,
                "Answer the open questions and request a revision before coding.".into(),
            ));
        }
        if !latest.documents.ready() {
            return Err(Problem(
                409,
                "Generate and review tasks before starting Coding and Testing.".into(),
            ));
        }
        kit.approved = Some(revision);
        let prompt = kit.handoff(run.check).map_err(|_| conflict())?;
        run.stage = Stage::Preparing;
        let version = kit.design_version();
        run.event(&format!("Specification v{version} approved"));
        Ok(prompt)
    }
}

pub(super) fn review_prompt(run: &Run) -> Result<Value, &'static str> {
    let kit = run.spec_kit.as_ref().ok_or(INVALID)?;
    let mut prompt = kit.handoff(run.check)?;
    prompt["specKit"]["phase"] = json!("converge");
    prompt["specKit"]["guidance"] = json!(include_str!("spec-kit/review.md"));
    prompt["patch"] = json!(run.patch);
    if let Some(documents) = prompt["specKit"]["approved"]["documents"].as_object_mut() {
        documents
            .retain(|key, _| matches!(key.as_str(), "spec" | "plan" | "tasks" | "constitution"));
    }
    Ok(prompt)
}
