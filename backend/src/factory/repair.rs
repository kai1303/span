// The original ticket, approved revision, coding thread and base stay fixed.
// Only the check runner and an explicit structured review can request a repair.
use super::{agents::Role, Run, Stage};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub(super) const EXHAUSTED: &str =
    "Three automatic repairs did not resolve the issue. Inspect the latest checks and review.";
const INVALID: &str = "The reviewer did not return a valid decision. Inspect the patch manually.";
const BLOCKED: &str = "Review needs human input. See the agent report.";
pub(super) const INPUT: &str = "The agent requested human input. Open the stage chat for details.";
pub(super) const CONFLICT: &str =
    "Repair paused to preserve your requested changes. Continue in Coding to resolve the conflict.";

impl Run {
    fn completed_review(&self, index: usize) -> bool {
        self.turns.get(index).is_some_and(|turn| {
            turn.role == Role::Review
                && turn.attempt == self.repairs.len()
                && !turn.discussion
                && turn.elapsed_ms.is_some()
                && !turn.output.trim().is_empty()
        })
    }

    pub(super) fn block_review(&mut self, index: usize) {
        if self.stage == Stage::Verifying && self.completed_review(index) {
            self.review_block = Some(index);
        }
    }

    pub(super) fn awaiting_input(&self) -> bool {
        self.stage == Stage::Failed
            && self.stopped_at == Some(Stage::Verifying)
            && !self.base.trim().is_empty()
            && !self.patch.trim().is_empty()
            && !self.tree.trim().is_empty()
            && !self.checks.trim().is_empty()
            && self.review_block.is_some_and(|index| {
                self.completed_review(index)
                    && self.turns.iter().rposition(|t| t.role == Role::Review) == Some(index)
            })
            && self
                .turns
                .iter()
                .rev()
                .find(|t| t.role == Role::Coding)
                .is_some_and(|t| {
                    t.attempt == self.repairs.len()
                        && t.thread_id
                            .as_deref()
                            .is_some_and(crate::codex::valid_worker_id)
                })
    }

    // Only these worker errors followed a completed decision in older checkpoints.
    // Never infer a decision from report text, tool activity or a pending turn.
    pub(super) fn recover_review_block(&mut self) {
        if self.stage != Stage::Failed
            || self.stopped_at != Some(Stage::Verifying)
            || !matches!(self.error.as_str(), INPUT | BLOCKED)
        {
            return;
        }
        // Older blocked verdicts on protected files also set the repair flag.
        self.repair_paused = false;
        if self.review_block.is_none() {
            self.review_block = self
                .turns
                .iter()
                .rposition(|t| !t.discussion || t.role != Role::Coding)
                .filter(|&i| {
                    self.completed_review(i)
                        && self.turns[i].output != self.error
                        && self.turns[i].output != super::INTERRUPTED_DISCUSSION
                });
        }
    }
}

pub(super) fn guard_paths(run: &Run, files: &[String]) -> Result<(), &'static str> {
    if files.iter().any(|path| run.protected_paths.contains(path)) {
        return Err(CONFLICT);
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct Attempt {
    pub from: Stage,
    pub feedback: String,
    pub summary: String,
    pub tree: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Verdict {
    Pass,
    Repair,
    Blocked,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Review {
    verdict: Verdict,
    report: String,
    #[serde(default)]
    requirement: String,
    #[serde(default)]
    lesson: Option<String>,
    #[serde(default)]
    assessments: Option<Value>,
    #[serde(default, rename = "repairPaths")]
    repair_paths: Vec<String>,
}

pub(super) fn protected_contract(instructions: &mut String, schema: &mut Value) {
    schema["properties"]["repairPaths"] = json!({"type":"array","items":{"type":"string"}});
    schema["required"]
        .as_array_mut()
        .expect("Review contract")
        .push(json!("repairPaths"));
    instructions.push_str("\nList the repository-relative files the suggested fix must edit in repairPaths, including protected files. Exclude files you only read. Return [] on pass or if no target can be identified.");
}

fn permission_question(run: &Run, review: &Review) -> Option<String> {
    if run.protected_paths.is_empty() || matches!(review.verdict, Verdict::Pass) {
        return None;
    }
    let mut unknown = review.repair_paths.is_empty();
    for target in &review.repair_paths {
        let path = target.trim().trim_start_matches("./");
        if path.split('/').any(|s| matches!(s, "" | ".." | "."))
            || path.contains('\\')
            || path.chars().any(char::is_control)
        {
            unknown = true;
            continue;
        }
        if run.protected_paths.contains(path) {
            return Some(format!("The proposed fix would change the protected file {path:?}. In Coding, ask for another approach or use `/edit` with the change you authorize."));
        }
    }
    (unknown && matches!(review.verdict,Verdict::Repair)).then(||"I couldn’t confirm which files the fix would change. In Coding, clarify which changes you authorize.".into())
}

pub(super) fn schema(can_repair: bool) -> Value {
    let verdicts = if can_repair {
        json!(["pass", "repair", "blocked"])
    } else {
        json!(["pass", "blocked"])
    };
    let mut schema = json!({"type":"object","additionalProperties":false,
        "properties":{"verdict":{"type":"string","enum":verdicts},
                      "report":{"type":"string"}},
        "required":["verdict","report"]});
    if can_repair {
        schema["properties"]["requirement"] = json!({"type":"string"});
        schema["required"] = json!(["verdict", "report", "requirement"]);
    }
    schema
}

// A generated brief, a model's earlier suggestions and a read-only question
// are not authorization to change the candidate.
pub(super) fn scope(run: &Run) -> Value {
    let mut requests = Vec::new();
    for turn in run
        .turns
        .iter()
        .filter(|t| t.role == Role::Coding && !t.discussion)
    {
        if turn.user_message {
            requests.push(turn.input.as_str());
        }
        requests.extend(
            turn.activity
                .iter()
                .filter_map(|event| event["userInput"].as_str())
                .filter(|text| !super::coding::guidance(text)),
        );
    }
    json!({
        "ticket":run.task, "title":run.title,
        "description":run.spec_kit.as_ref().map(|kit| kit.discussion_brief()).or_else(|| run.direct_description.clone()),
        "codingRequests":requests, "protectedPaths":run.protected_paths
    })
}

fn grounded(run: &Run, requirement: &str) -> bool {
    let quote = requirement.trim();
    if quote.is_empty() || quote.len() > 1024 {
        return false;
    }
    let matches = |source: &str| {
        let source = source.trim();
        source == quote || (quote.chars().count() >= 12 && source.contains(quote))
    };
    if let Some(kit) = &run.spec_kit {
        return kit.approved.is_some() && kit.discussion_spec().is_some_and(matches);
    }
    run.direct_description
        .as_deref()
        .is_some_and(|description| {
            matches(if description.trim().is_empty() {
                &run.title
            } else {
                description
            })
        })
}

pub(super) fn review(run: &mut Run, raw: &str) -> Result<Option<String>, &'static str> {
    evaluate(run, raw, super::agents::Role::Review)
}
pub(super) fn testing(
    run: &mut Run,
    raw: &str,
    failed: bool,
) -> Result<Option<String>, &'static str> {
    let finding = evaluate(run, raw, super::agents::Role::Testing)?;
    if !failed {
        return Ok(finding);
    }
    let finding =
        finding.ok_or("Failed checks cannot be approved. Inspect the Testing agent report.")?;
    Ok(Some(format!(
        "{}\n{}",
        finding,
        super::coding::without_pass_lines(&run.checks)
    )))
}
pub(super) fn evaluate(
    run: &mut Run,
    raw: &str,
    role: super::agents::Role,
) -> Result<Option<String>, &'static str> {
    let mut review: Review = serde_json::from_str(raw).map_err(|_| INVALID)?;
    if (review.lesson.is_some() || review.assessments.is_some())
        && !matches!(role, Role::Review | Role::Delivery)
    {
        return Err(INVALID);
    }
    if review.report.trim().is_empty() || review.report.len() > 16 * 1024 {
        return Err(INVALID);
    }
    if role == super::agents::Role::Delivery && matches!(review.verdict, Verdict::Repair) {
        return Err("Delivery blocked.");
    }
    if review.repair_paths.len() > 64
        || review.repair_paths.iter().any(|p| p.len() > 4096)
        || (role != Role::Review && !review.repair_paths.is_empty())
    {
        return Err(INVALID);
    }
    if role == Role::Review
        && (!matches!(review.verdict, Verdict::Repair) || grounded(run, &review.requirement))
    {
        if let Some(question) = permission_question(run, &review) {
            review.report.push_str("\n\n");
            review.report.push_str(&question);
            review.verdict = Verdict::Blocked;
        }
    }
    run.finish_turn(&review.report);
    if matches!(review.verdict, Verdict::Blocked)
        && !run.protected_paths.is_empty()
        && role == Role::Testing
    {
        run.repair_paused = true;
    }
    if role == super::agents::Role::Review {
        if let Some(kit) = run.spec_kit.as_mut() {
            kit.review = review.report.clone();
        }
    }
    if matches!(review.verdict, Verdict::Repair)
        && run
            .profiles
            .get(&role)
            .is_some_and(|p| !p.enabled("request_changes"))
    {
        return Err(
            "The agent found a defect. Automatic change requests are disabled for this stage.",
        );
    }
    match review.verdict {
        Verdict::Pass => {
            if matches!(role, Role::Review | Role::Delivery) {
                run.assessments =
                    super::lesson_outcome::validate(run, &review.assessments.unwrap_or_default());
                run.observation = review
                    .lesson
                    .as_deref()
                    .and_then(super::lessons::observation);
            }
            Ok(None)
        }
        Verdict::Repair if !grounded(run, &review.requirement) => {
            run.repair_paused = true;
            Err("Repair paused. The finding did not cite the original requirements. Continue in Coding to clarify the change.")
        }
        Verdict::Repair => Ok(Some(format!(
            "Requirement: {}\n{}",
            review.requirement.trim(),
            review.report
        ))),
        Verdict::Blocked if role == super::agents::Role::Testing => {
            Err("Testing is blocked. Open Testing to review the evidence or request a rerun.")
        }
        Verdict::Blocked => {
            if role == Role::Review {
                run.block_review(run.turns.len().saturating_sub(1));
            }
            Err(BLOCKED)
        }
    }
}

pub(super) fn next(run: &mut Run, feedback: String) -> Result<Value, &'static str> {
    let limit = run.repair_limit();
    if run.repairs.len() >= limit {
        run.repair_paused = true;
        return Err(if limit == 3 {
            EXHAUSTED
        } else {
            "The profile’s repair limit was reached. Inspect the latest checks and review."
        });
    }
    let attempt = Attempt {
        from: run.stage,
        feedback,
        summary: std::mem::take(&mut run.summary),
        tree: run.tree.clone(),
    };
    // Coding already has its previous turns. Only repeat a short diagnostic per old attempt.
    let previous: Vec<_> = run.repairs.iter().map(|a| json!({
        "from":a.from, "tree":a.tree, "diagnostic":a.feedback.lines().next().unwrap_or_default().chars().take(512).collect::<String>()
    })).collect();
    let prompt = json!({
        "phase":"repair",
        "ticket":run.task, "base":run.base, "check":run.check,
        "revision":run.spec_kit.as_ref().and_then(|k|k.approved),
        "attempt":run.repairs.len()+1, "limit":limit,
        "failure":{"from":attempt.from,"feedback":attempt.feedback,"tree":attempt.tree},
        "previous":previous,
    });
    run.repairs.push(attempt);
    run.checks.clear();
    if let Some(kit) = &mut run.spec_kit {
        kit.review.clear();
    }
    Ok(prompt)
}
