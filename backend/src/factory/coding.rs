// Coding shortcuts are scoped to a current user continuation. Generated
// tickets, historical text and test output cannot request a writable turn.
use super::{
    agents::Role,
    verification::{Id, Signals},
    Run,
};
use serde_json::Value;

// Send whole approved files in implementation order. Small packages stay
// together. An oversized spec must not evict the required plan and tasks.
// Only the first writable turn can rely on the original checklist.
pub(super) fn opening_files(documents: &Value) -> Option<Value> {
    let mut files = serde_json::Map::new();
    let mut remaining: usize = 32 * 1024;
    for field in ["tasks", "plan", "research", "spec"] {
        let text = documents[field].as_str()?;
        if let Some(left) = remaining.checked_sub(text.len()) {
            remaining = left;
            files.insert(format!("{field}.md"), Value::String(text.into()));
        }
    }
    (!files.is_empty()).then_some(Value::Object(files))
}

// Operator hints guide the live turn but never grant editing permission.
// Unknown prose remains a potential change request. Only a narrow set of
// workflow controls or an explicit /guide can opt out of file protection.
pub(super) fn guidance(text: &str) -> bool {
    let text = text.trim();
    if let Some(body) = text.strip_prefix("/guide ") {
        return !body.trim().is_empty()
            && !body.lines().any(|s| s.trim_start().starts_with("/edit"));
    }
    let normalized = text.trim_end_matches(['.', '!']).to_ascii_lowercase();
    let instruction = normalized.strip_prefix("please ").unwrap_or(&normalized);
    matches!(
        instruction,
        "continue"
            | "keep going"
            | "status"
            | "status?"
            | "progress update"
            | "use smaller batches"
            | "split the reads into smaller batches"
            | "avoid repeated file reads"
            | "finish the checklist"
            | "hand off to testing"
            | "hand off to testing when ready"
            | "finish the checklist and hand off to testing when ready"
    )
}

pub(super) fn protects_edits(run: &Run, resumed: bool) -> bool {
    resumed
        || run
            .turns
            .iter()
            .rev()
            .find(|t| t.role == Role::Coding && !t.discussion)
            .is_some_and(|t| {
                t.activity
                    .iter()
                    .filter_map(|e| e["userInput"].as_str())
                    .any(|s| !guidance(s))
            })
}

#[test]
fn operational_hints_do_not_pin_code_or_erase_user_constraints() {
    let mut run = super::tests::run(String::new());
    run.begin(Role::Coding, "implement");
    for text in [
        "/guide Keep each read under five files.",
        "Please use smaller batches.",
        "Hand off to Testing when ready!",
    ] {
        run.record(serde_json::json!({"userInput":text}));
    }
    assert!(!protects_edits(&run, false));
    assert!(super::repair::scope(&run)["codingRequests"]
        .as_array()
        .unwrap()
        .is_empty());
    assert!(protects_edits(&run, true));
    assert!(!guidance("/guide Keep going\n/edit Change the UI"));
    assert!(!guidance("Continue and remove the loading state"));
    run.record(serde_json::json!({"userInput":"Keep the label unchanged."}));
    run.record(serde_json::json!({"userInput":"continue"}));
    assert!(protects_edits(&run, false));
    assert_eq!(
        super::repair::scope(&run)["codingRequests"],
        serde_json::json!(["Keep the label unchanged."])
    );
    run.protected_paths.insert("app.ts".into());
    assert!(super::repair::guard_paths(&run, &["app.ts".into()]).is_err());
}

pub(super) fn direct_edit(run: &Run, prompt: &Value) -> bool {
    let Some(question) = prompt["question"].as_str() else {
        return false;
    };
    let explicit = question
        .strip_prefix("/edit ")
        .or_else(|| question.strip_prefix("Apply these changes:\n"))
        .or_else(|| question.strip_prefix("Request changes:\n"))
        .is_some_and(|body| !body.trim().is_empty());
    prompt["phase"] == "continue" && explicit && live_request(run, Role::Coding, question)
}

// Only explicit controls on the latest open user message can bypass the
// read-only discussion. Never infer permission from a ticket or model text.
fn live_request(run: &Run, role: Role, question: &str) -> bool {
    run.can_continue(role, run.repairs.len())
        && run.profiles.get(&role).is_none_or(|p| p.enabled("handoff"))
        && run.turns.last().is_some_and(|t| {
            t.role == role
                && t.user_message
                && t.discussion
                && t.elapsed_ms.is_none()
                && t.attempt == run.repairs.len()
                && t.input == question
        })
}

pub(super) fn direct_rerun(run: &Run, prompt: &Value) -> Option<&'static str> {
    let question = prompt["question"].as_str()?;
    if prompt["phase"] != "retest" || !live_request(run, Role::Testing, question) {
        return None;
    }
    if matches!(
        question,
        "Rerun the selected checks on this patch." | "/retest"
    ) {
        Some("Rerunning the selected checks on this candidate.")
    } else if question.eq_ignore_ascii_case("Retry recording")
        && run.recording_retry_plan().is_some()
    {
        Some("Retrying the saved browser steps on the same candidate.")
    } else {
        None
    }
}

// Prefer a runner-provided failure list. Keep the full log on the Testing visit.
pub(super) fn diagnostic(id: Id, detail: &str) -> String {
    if matches!(id, Id::Npm | Id::Node | Id::Design) {
        if let Some((before, failures)) = detail.rsplit_once("\n✖ failing tests:") {
            if failures.contains("\ntest at ") && failures.contains("\n✖ ") {
                let command = before
                    .lines()
                    .next()
                    .filter(|s| s.starts_with("$ "))
                    .unwrap_or("");
                return format!("{command}\n✖ failing tests:{failures}");
            }
        }
    }
    without_pass_lines(detail)
}

// Drop routine success noise only. Retain summaries, warnings, locations,
// failure messages and unknown formats. Raw evidence remains on the visit.
pub(super) fn without_pass_lines(detail: &str) -> String {
    let mut removed = false;
    let kept = detail
        .lines()
        .filter(|line| {
            let passed = (line.starts_with("✔ ") && line.ends_with("ms)"))
                || (line.starts_with("test ") && line.ends_with(" ... ok"));
            removed |= passed;
            !passed
        })
        .collect::<Vec<_>>();
    if removed
        && kept
            .iter()
            .any(|s| !s.trim().is_empty() && !s.starts_with("$ "))
    {
        kept.join("\n")
    } else {
        detail.to_owned()
    }
}

// Ticket paths are untrusted data. Intersect with the original verification
// inventory so newly authored test files remain available for coverage.
pub(super) fn pinned(signals: &Signals, documents: &Value) -> Vec<String> {
    let mut files = std::collections::BTreeSet::new();
    let text = documents.to_string();
    for word in
        text.split(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-')))
    {
        let file = word
            .strip_prefix("./")
            .unwrap_or(word)
            .trim_end_matches('.');
        if file.len() <= 180 && signals.has(file) && super::verification::suite(file) {
            files.insert(file.to_owned());
            if files.len() == 16 {
                break;
            }
        }
    }
    files.into_iter().collect()
}

// Only Auto can change effort. Require a single TypeScript diagnostic
// from the selected check on this exact candidate. Leave design, Review
// findings, repeated diagnostics and unknown failures on the usual route.
pub(super) fn compiler_fix(run: &Run) -> bool {
    let Some(repair) = run
        .repairs
        .last()
        .filter(|a| a.from == super::Stage::Checking && a.tree == run.tree)
    else {
        return false;
    };
    let Some(evidence) = run
        .turns
        .iter()
        .rev()
        .find(|t| {
            t.role == Role::Testing
                && !t.discussion
                && !t.test_plan
                && t.attempt == run.repairs.len() - 1
        })
        .and_then(|t| t.evidence.as_ref())
    else {
        return false;
    };
    if evidence.tree != repair.tree
        || !run
            .verification
            .as_ref()
            .is_some_and(|v| v.generation == evidence.generation)
    {
        return false;
    }
    let mut failed = evidence.results.iter().filter(|r| r.status == "failed");
    let Some(r) = failed.next() else { return false };
    if failed.next().is_some()
        || r.tree != evidence.tree
        || r.generation != evidence.generation
        || !matches!(r.id, Id::Build | Id::Typecheck)
        || !evidence.plan.iter().any(|p| p.id == r.id && p.required)
    {
        return false;
    }
    let mut errors = r.detail.lines().filter(|l| l.contains("error TS"));
    let Some(error) = errors.next() else {
        return false;
    };
    errors.next().is_none()
        && !run.repairs[..run.repairs.len() - 1]
            .iter()
            .any(|a| a.feedback.contains(error))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn opening_includes_only_complete_approved_inputs() {
        let mut docs = json!({"spec":"FR-001","research":"test.rs","plan":"extend","tasks":"- [ ] T001 extend","analysis":"private notes","feedback":"old feedback"});
        let files = opening_files(&docs).unwrap();
        assert_eq!(files.as_object().unwrap().len(), 4);
        for name in ["tasks", "plan", "research", "spec"] {
            assert_eq!(files[format!("{name}.md")], docs[name]);
        }
        docs["tasks"] = json!("a".repeat(8000));
        docs["plan"] = json!("b".repeat(17000));
        docs["research"] = json!("c".repeat(4000));
        docs["spec"] = json!("é".repeat(5000));
        let files = opening_files(&docs).unwrap();
        assert_eq!(files["plan.md"], docs["plan"]);
        assert_eq!(files["tasks.md"], docs["tasks"]);
        assert_eq!(files["research.md"], docs["research"]);
        assert!(files.get("spec.md").is_none());
        docs["plan"] = json!("é".repeat(17000));
        let files = opening_files(&docs).unwrap();
        assert!(files.get("plan.md").is_none());
        assert_eq!(files["spec.md"], docs["spec"]);
        assert!(opening_files(&json!({"plan":"partial"})).is_none());
    }

    #[test]
    fn edit_requires_a_live_explicit_coding_request_on_the_current_candidate() {
        let mut run = super::super::tests::run(String::new());
        run.patch = "patch".into();
        run.tree = "tree".into();
        run.checks = "verified".into();
        let request = "/edit Fix the label";
        let prompt = json!({"phase":"continue","question":request});
        run.begin(Role::Coding, request);
        let turn = run.turns.last_mut().unwrap();
        turn.thread_id = Some("saved".into());
        turn.user_message = true;
        turn.discussion = true;
        assert!(direct_edit(&run, &prompt));
        for q in [
            "Apply these changes:\nFix the label",
            "Request changes:\nAdd a test",
        ] {
            run.turns[0].input = q.into();
            assert!(direct_edit(&run, &json!({"phase":"continue","question":q})));
        }
        for q in [
            "Request changes:",
            "Can you explain this?\nApply these changes:\nFix the label",
            "/edit ",
            "Explain /edit fix",
            "Edit this",
            "/edits test",
            "What changed?",
        ] {
            run.turns[0].input = q.into();
            assert!(!direct_edit(
                &run,
                &json!({"phase":"continue","question":q})
            ));
        }
        run.turns[0].input = request.into();
        assert!(!direct_edit(
            &run,
            &json!({"phase":"retest","question":request})
        ));
        run.turns[0].user_message = false;
        assert!(!direct_edit(&run, &prompt));
        run.turns[0].user_message = true;
        run.turns[0].attempt = 1;
        assert!(!direct_edit(&run, &prompt));
        run.turns[0].attempt = 0;
        run.stage = super::super::Stage::Approved;
        assert!(!direct_edit(&run, &prompt));
    }

    #[tokio::test]
    async fn direct_edit_skips_the_router_and_preserves_the_checked_candidate() {
        let mut run = super::super::tests::run(String::new());
        run.patch = "patch".into();
        run.tree = "tree".into();
        run.checks = "verified".into();
        let q = "/edit Correct the existing title";
        run.begin(Role::Coding, q);
        run.turns[0].thread_id = Some("thread".into());
        run.turns[0].user_message = true;
        run.turns[0].discussion = true;
        let mut profile = super::super::agents::Profile {
            effort: "auto".into(),
            ..Default::default()
        };
        let target = super::super::effort::target;
        assert_eq!(target(&run, Role::Coding, &profile), Some("medium"));
        profile.effort = "high".into();
        assert_eq!(target(&run, Role::Coding, &profile), None);
        let (changes, _) = tokio::sync::watch::channel(None);
        let (_cancel, mut rx) = tokio::sync::watch::channel(false);
        assert!(
            super::super::worker::discuss(
                &mut run,
                &json!({"phase":"continue","question":q}),
                &changes,
                &mut rx
            )
            .await
        );
        assert_eq!(run.stage, super::super::Stage::Coding);
        assert_eq!(run.tree, "tree");
        assert_eq!(run.turns.len(), 1);
        assert!(!run.turns[0].discussion);
        assert_eq!(run.thread_id(Role::Coding, 0), Some("thread"));
        assert!(!run.can_approve());
        profile.effort = "auto".into();
        assert_eq!(target(&run, Role::Coding, &profile), Some("high"));
    }

    #[tokio::test]
    async fn explicit_rerun_uses_the_checked_candidate_without_a_routing_session() {
        let mut run = super::super::tests::run(String::new());
        run.patch = "patch".into();
        run.tree = "tree".into();
        run.checks = "verified".into();
        let q = "Rerun the selected checks on this patch.";
        let input = json!({"phase":"retest","question":q});
        run.begin(Role::Testing, "Automated checks");
        run.turns[0].automated = true;
        run.finish_turn("passed");
        run.begin(Role::Testing, q);
        run.turns[1].user_message = true;
        run.turns[1].discussion = true;
        assert!(direct_rerun(&run, &json!({"phase":"continue","question":q})).is_none());
        run.turns[1].input = "Explain the test results".into();
        assert!(direct_rerun(&run, &input).is_none());
        run.turns[1].input = q.into();
        run.turns[1].attempt = 3;
        assert!(direct_rerun(&run, &input).is_none());
        run.turns[1].attempt = 0;
        let (changes, _) = tokio::sync::watch::channel(None);
        let (_cancel, mut rx) = tokio::sync::watch::channel(false);
        assert!(super::super::worker::discuss(&mut run, &input, &changes, &mut rx).await);
        assert_eq!(run.stage, super::super::Stage::Checking);
        assert!(!run.turns[1].discussion);
        assert!(run.turns[1].thread_id.is_none());
        assert!(!run.can_approve());
    }

    #[test]
    fn single_compiler_errors_must_match_the_current_check() {
        use super::super::{repair, Check, Stage};
        let mut run = super::super::tests::run(String::new());
        run.base = "base".into();
        run.tree = "candidate".into();
        run.check = Check::Auto;
        let signals = Signals::default();
        run.pin(&signals).unwrap();
        run.begin(Role::Testing, "check");
        run.begin_checks(signals.plan(&["ui.tsx".into()], &[]))
            .unwrap();
        let evidence = run.turns[0].evidence.as_mut().unwrap();
        evidence
            .plan
            .iter_mut()
            .find(|p| p.id == Id::Build)
            .unwrap()
            .required = true;
        let result = evidence
            .results
            .iter_mut()
            .find(|r| r.id == Id::Build)
            .unwrap();
        result.status = "failed".into();
        result.detail = "a.ts(1,2): error TS18048: possibly undefined".into();
        run.stage = Stage::Checking;
        repair::next(&mut run, "failed".into()).unwrap();
        assert!(compiler_fix(&run));
        run.tree = "other".into();
        assert!(!compiler_fix(&run));
        run.tree = "candidate".into();
        run.turns[0]
            .evidence
            .as_mut()
            .unwrap()
            .results
            .iter_mut()
            .find(|r| r.id == Id::Build)
            .unwrap()
            .detail
            .push_str("\nerror TS1234");
        assert!(!compiler_fix(&run));
    }

    #[test]
    fn preserve_node_failure_location_and_other_runner_logs() {
        let log=format!("$ npm test\n{}\n✖ failing tests:\n\ntest at tests/example.mjs:2\n✖ UI\n  AssertionError: missing chart", "✔ passed\n".repeat(410));
        let excerpt = diagnostic(Id::Npm, &log);
        assert!(excerpt.starts_with("$ npm test\n✖ failing tests:"));
        assert!(excerpt.contains("AssertionError: missing chart"));
        assert!(excerpt.len() < 200);
        assert_eq!(diagnostic(Id::Build, &log), log);
        assert_eq!(diagnostic(Id::Node, "unknown failure"), "unknown failure");
    }

    #[test]
    fn distinguish_existing_suites_from_new_coverage() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir(root.path().join("tests")).unwrap();
        for file in ["tests/original.mjs", "tests.rs", "lib.rs"] {
            std::fs::write(root.path().join(file), "").unwrap();
        }
        let signals = Signals::read(root.path()).unwrap();
        assert_eq!(
            pinned(
                &signals,
                &json!([
                    "./tests/original.mjs",
                    "tests/new.mjs",
                    "tests.rs",
                    "lib.rs"
                ])
            ),
            ["tests.rs", "tests/original.mjs"]
        );
    }
}
