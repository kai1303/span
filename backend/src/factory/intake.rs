//! One read-only Codex turn per message. Only the host can select the
//! response shape, validate the whole revision and expose it for approval.
use super::{agents::Role, dispatch, native, spec_kit, verification::Signals, Run};
use serde_json::{json, Value};
use std::path::Path;
use tokio::sync::watch;

type Result<T> = std::result::Result<T, &'static str>;
const INVALID: &str = "Incomplete Spec Kit step. No new plan or tasks were approved.";

pub(super) const SKILL: &str = "speckit-intake";
const BODY: &str = include_str!("native/intake.md");

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Mode {
    Discussion,
    Package,
    Breakdown,
}

impl Mode {
    pub(super) fn select(kit: &Value) -> Self {
        if kit["phase"] == "tasks" {
            Self::Breakdown
        } else if kit["designAgreed"] == true {
            Self::Package
        } else {
            Self::Discussion
        }
    }

    fn marker(self) -> &'static str {
        match self {
            Self::Discussion => "speckit-discussion",
            Self::Package => "speckit-package",
            Self::Breakdown => "speckit-breakdown",
        }
    }

    fn fields(self) -> &'static [&'static str] {
        match self {
            Self::Discussion => &["research", "spec", "plan", "questions", "explanation"],
            Self::Package => &[
                "research",
                "spec",
                "plan",
                "tasks",
                "analysis",
                "policyCases",
                "browserScenario",
                "questions",
                "explanation",
            ],
            Self::Breakdown => &[
                "tasks",
                "analysis",
                "policyCases",
                "browserScenario",
                "questions",
                "explanation",
            ],
        }
    }

    pub(super) fn contract(self) -> (&'static str, Value) {
        let instruction = match self {
            Self::Discussion => "Discussion only. Keep the saved summary under 200 words total: research (paths or what remains unknown), spec (short FR-001 style decisions), plan (proposed approach). No formal documents or checklist. Keep the reply natural.",
            Self::Package => "Package the agreed scope in this turn. Return concise Markdown: research (<2 KiB), spec (<4 KiB), plan including a short requirements checklist (<5 KiB), tasks (<8 KiB), analysis (<1 KiB). Preserve existing requirement IDs. Use exact paths and selected runner names.",
            Self::Breakdown => "Breakdown only. Add tasks (<8 KiB) and a brief analysis for the exact supplied design. Never revise it.",
        };
        let mut contract = spec_kit::schema(self.fields());
        if self != Self::Discussion {
            super::intake_acceptance::schema(&mut contract);
        }
        (instruction, contract)
    }

    // Do not rely on provider schema enforcement or a model's own verdict.
    pub(super) fn finish(
        self,
        mut answer: Value,
        prior: &Value,
        signals: Option<&Signals>,
        check: super::Check,
    ) -> Result<String> {
        let fields = answer.as_object().ok_or(INVALID)?;
        if fields.len() != self.fields().len()
            || self.fields().iter().any(|k| !fields.contains_key(*k))
        {
            return Err(INVALID);
        }
        let questions = answer["questions"].as_array().ok_or(INVALID)?;
        if questions.len() > 1 {
            return Err(INVALID);
        }
        let mut blocked = !questions.is_empty();
        if self != Self::Discussion && !blocked {
            let spec = if self == Self::Breakdown {
                &prior["spec"]
            } else {
                &answer["spec"]
            };
            answer["tasks"] = json!(super::intake_acceptance::expand_ranges(
                answer["tasks"].as_str().ok_or(INVALID)?,
                spec.as_str().ok_or(INVALID)?
            )?);
        }
        if self != Self::Discussion {
            super::intake_acceptance::apply(&mut answer, signals, check, blocked)?;
        }
        if self != Self::Discussion && !blocked {
            let tasks = answer["tasks"].as_str().ok_or(INVALID)?;
            let mut ids = std::collections::HashSet::new();
            if tasks.len() > 12 * 1024
                || spec_kit::task_lines(tasks).any(|line| !ids.insert(&line[6..10]))
            {
                return Err(INVALID);
            }
            if let Some((id, path)) =
                signals.and_then(|base| task_conflicts(base, tasks).into_iter().next())
            {
                let path = &path[..path.floor_char_boundary(path.len().min(220))];
                let question = format!("{id} proposes editing {path}, which is reserved for verification. How should we adjust the task?");
                answer["explanation"] = json!("The proposed task would change a file reserved for verification. The design is saved.");
                answer["questions"] = json!([{"question":question,"options":["Use a new file and keep the existing verification files unchanged","Revisit the design"],"recommendFirst":true}]);
                blocked = true;
            }
        }
        if blocked {
            let obj = answer.as_object_mut().ok_or(INVALID)?;
            obj.remove("tasks");
            obj.remove("analysis");
            if self == Self::Breakdown {
                for key in ["spec", "research", "plan"] {
                    answer[key] = prior[key].clone();
                }
            }
        } else if self == Self::Breakdown {
            answer.as_object_mut().ok_or(INVALID)?.remove("questions");
        }
        Ok(answer.to_string())
    }
}

pub(super) fn known_step(name: &str) -> bool {
    matches!(
        name,
        "speckit-discussion"
            | "speckit-package"
            | "speckit-breakdown"
            | "speckit-specify"
            | "speckit-clarify"
            | "speckit-plan"
            | "speckit-checklist"
            | "speckit-tasks"
            | "speckit-analyze"
    )
}

// Only flag explicit edit instructions. Reading a pinned file for reference
// is legitimate. Candidate verification remains authoritative for every edit.
fn task_conflicts<'a>(base: &Signals, tasks: &'a str) -> Vec<(&'a str, &'a str)> {
    let verification = native::verification_tasks(tasks);
    let mut conflicts = Vec::new();
    for line in spec_kit::task_lines(tasks) {
        let id = &line[6..10];
        if verification.contains_key(id) {
            continue;
        }
        let mut editing = false;
        let mut previous = String::new();
        for word in super::intake_map::words(&line[10..]) {
            let token = word.to_ascii_lowercase();
            match token.as_str() {
                "add" | "write" | "create" | "modify" | "change" | "update" | "edit" | "expand"
                | "extend" | "refactor" | "remove" | "replace" | "delete" | "rename"
                | "implement" | "patch" | "adjust" | "fix" | "cover" | "append" => {
                    editing = !matches!(previous.as_str(), "not" | "never" | "without")
                }
                "preserve" | "preserving" | "reference" | "referencing" | "read" | "inspect"
                | "following" | "using" | "like" | "based" | "without" | "keep" | "run"
                | "verify" | "against" | "from" | "unchanged" => editing = false,
                _ if editing && base.frozen(word) => conflicts.push((id, word)),
                _ => {}
            }
            previous = token;
        }
    }
    conflicts
}

pub(super) async fn prepare(
    run: &mut Run,
    changes: &watch::Sender<Option<Run>>,
    root: &Path,
    mut prompt: Value,
    signals: Option<&Signals>,
) -> Result<String> {
    let kit = &mut prompt["specKit"];
    let mode = Mode::select(kit);
    let prior = if mode == Mode::Breakdown {
        kit["design"].clone()
    } else {
        kit["previous"]["documents"].clone()
    };
    if kit["fromSummary"] == true
        && run
            .profiles
            .get(&Role::Intake)
            .is_none_or(|p| p.enabled("source"))
    {
        let paths = super::intake_map::inspected(run);
        if !paths.is_empty() {
            kit["alreadyRead"] = json!(paths.into_iter().take(32).collect::<Vec<_>>());
        }
    }
    kit["skill"] = json!(SKILL);
    kit["mode"] = json!(mode.marker());
    native::prepare_intake(root)?;
    let path = native::stage_intake(root, SKILL, BODY, &prior)?;
    run.record(json!({"intakeStep":mode.marker()}));
    changes.send_replace(Some(run.clone()));
    let mut session = dispatch::start(
        run,
        changes,
        Role::Intake,
        root,
        prompt,
        Some((SKILL, &path)),
    )
    .await?;
    let raw = dispatch::output(&mut session, run, changes, false).await?;
    mode.finish(
        serde_json::from_str(&raw).map_err(|_| INVALID)?,
        &prior,
        signals,
        run.check,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::{spec_kit::SpecDecision, tests::run, Check, Stage};

    #[test]
    fn frozen_tasks_are_caught_before_analysis_without_blocking_reference_reads() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("tests")).unwrap();
        for f in ["tests/a.test.mjs", "tests/b.mjs", "tsconfig.json", "src.rs"] {
            std::fs::write(dir.path().join(f), "{}").unwrap();
        }
        let signals = Signals::read(dir.path()).unwrap();
        let tasks = "- [ ] T001 Add mapping tests in `tests/a.test.mjs` and `tests/b.mjs` FR-001
- [ ] T002 Update ./tsconfig.json FR-001
- [ ] T003 Add tests/new.mjs following tests/a.test.mjs
- [ ] T004 Edit src.rs and preserve tests/b.mjs
- [ ] T005 [Testing] Run node --test tests/a.test.mjs
- [ ] T006 Do not edit tests/a.test.mjs";
        assert_eq!(
            task_conflicts(&signals, tasks),
            [
                ("T001", "tests/a.test.mjs"),
                ("T001", "tests/b.mjs"),
                ("T002", "tsconfig.json")
            ]
        );
    }

    #[test]
    fn only_explicit_agreement_requests_a_package() {
        let mut kit = json!({"previous":{"documents":{"spec":"FR-001"}},"feedback":"yes"});
        assert_eq!(Mode::select(&kit), Mode::Discussion);
        kit["designAgreed"] = json!(true);
        assert_eq!(Mode::select(&kit), Mode::Package);
        kit["phase"] = json!("tasks");
        assert_eq!(Mode::select(&kit), Mode::Breakdown);
        let answer = json!({"policyCases":[],"browserScenario":"","spec":"FR-001","research":"repo","plan":"plan","tasks":"- [ ] T001 FR-001","analysis":"ok","questions":[],"explanation":"done"});
        assert!(Mode::Discussion
            .finish(answer.clone(), &Value::Null, None, Check::Node)
            .is_err());
        assert!(Mode::Breakdown
            .finish(answer.clone(), &Value::Null, None, Check::Node)
            .is_err());
        let mut duplicate = answer.clone();
        duplicate["tasks"] = json!("- [ ] T001 FR-001\n- [ ] T001 FR-002");
        assert!(Mode::Package
            .finish(duplicate, &Value::Null, None, Check::Node)
            .is_err());
        assert!(Mode::Package
            .finish(answer, &Value::Null, None, Check::Node)
            .is_ok());
    }

    #[test]
    fn agreement_after_reload_materializes_the_summary_and_waits_for_approval() {
        let request = json!({"title":"Export"});
        let mut kit = spec_kit::Dossier::new(request.clone(), "Use CSV").unwrap();
        let short = json!({"research":"export.rs","spec":"FR-001 CSV","plan":"Export data","questions":[],"explanation":"We can keep the header."});
        kit.record_intake(&short.to_string()).unwrap();
        let mut row = run("demo".into());
        row.stage = Stage::SpecReview;
        row.spec_kit = Some(serde_json::from_value(serde_json::to_value(kit).unwrap()).unwrap());
        assert!(
            spec_kit::decide(&mut row, SpecDecision::Approve { revision: 1 }, &request).is_err()
        );
        let prompt =
            spec_kit::decide(&mut row, SpecDecision::Tasks { revision: 1 }, &request).unwrap();
        let kit = &prompt["specKit"];
        assert_eq!(Mode::select(kit), Mode::Package);
        assert_eq!(kit["previous"]["documents"]["spec"], "FR-001 CSV");
        assert_eq!(kit["intake"], "Use CSV");
        let mut full = json!({"research":"export.rs","spec":"FR-001 CSV with headers","plan":"Serialize column names before rows","tasks":"- [ ] T001 FR-002","analysis":"ok","questions":[],"explanation":"Review the header test."});
        let kit = row.spec_kit.as_mut().unwrap();
        assert!(kit.record_intake(&full.to_string()).is_err());
        assert_eq!(kit.discussion_state()["revision"], 1);
        full["tasks"] = json!("- [ ] T001 Implement FR-001 in export.rs");
        kit.record_intake(&full.to_string()).unwrap();
        assert!(kit.tasks_ready());
        assert!(kit.handoff(Check::Node).is_err());
        assert_eq!(kit.approved, None);
        row.stage = Stage::SpecReview;
        assert!(
            spec_kit::decide(&mut row, SpecDecision::Approve { revision: 1 }, &request).is_err()
        );
        let handoff =
            spec_kit::decide(&mut row, SpecDecision::Approve { revision: 2 }, &request).unwrap();
        assert_eq!(
            handoff["specKit"]["approved"]["documents"]["plan"],
            full["plan"]
        );
    }

    #[test]
    fn open_decisions_and_frozen_edits_never_publish_tasks() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("tsconfig.json"), "{}").unwrap();
        let base = Signals::read(dir.path()).unwrap();
        let mut reply = json!({"policyCases":[],"browserScenario":"","research":"repo","spec":"FR-001 CSV","plan":"plan","tasks":"- [ ] T001 Edit tsconfig.json FR-001","analysis":"ok","questions":[],"explanation":"done"});
        for explicit in [false, true] {
            if explicit {
                reply["questions"] = json!([{"question":"Which format?","options":["CSV","JSON"],"recommendFirst":false}]);
            }
            let output = Mode::Package
                .finish(reply.clone(), &Value::Null, Some(&base), Check::Auto)
                .unwrap();
            let mut kit = spec_kit::Dossier::new(json!({"title":"Export"}), "").unwrap();
            kit.design_agreed = true;
            kit.record_intake(&output).unwrap();
            assert!(!kit.tasks_ready());
            assert!(!kit.discussion_state()["questions"]
                .as_str()
                .unwrap()
                .is_empty());
            assert!(kit.handoff(Check::Node).is_err());
        }
    }

    #[test]
    fn native_inputs_are_pinned_and_isolated() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("checkout");
        let path = root.join(".agents/skills/speckit-specify");
        std::fs::create_dir_all(&path).unwrap();
        std::fs::write(path.join("SKILL.md"), "untrusted").unwrap();
        std::fs::create_dir_all(root.join(".specify/memory")).unwrap();
        std::fs::write(root.join(".specify/memory/constitution.md"), "Rules").unwrap();
        std::fs::write(root.join(".specify/extensions.yml"), "untrusted").unwrap();
        native::prepare_intake(&root).unwrap();
        let path =
            native::stage_intake(&root, SKILL, BODY, &json!({"spec":"FR-001 Example"})).unwrap();
        let content = std::fs::read_to_string(path).unwrap();
        assert!(content.contains(&format!("name: \"{SKILL}\"")));
        assert!(content.contains(&format!("version: \"{}\"", spec_kit::VERSION)));
        assert!(!root.join(".specify/extensions.yml").exists());
        assert!(!root.join(".specify/scripts").exists());
        assert_eq!(
            std::fs::read_to_string(root.join(".specify/memory/constitution.md")).unwrap(),
            "Rules"
        );
        assert_eq!(
            std::fs::read_to_string(root.join("specs/001-span/spec.md")).unwrap(),
            "FR-001 Example"
        );
    }

    #[test]
    fn clarification_and_analysis_can_pause_without_granting_approval() {
        let request = json!({"title":"Export data"});
        let mut kit = spec_kit::Dossier::new(request.clone(), "").unwrap();
        let mut draft = json!({"research":"Use existing export","spec":"FR-001 Export","plan":"","questions":[{"question":"What format?","options":["CSV","PDF"],"recommendFirst":false}],"explanation":"What format?"});
        kit.record_reply(&draft.to_string()).unwrap();
        assert!(!kit.tasks_ready());
        let mut row = run("demo".into());
        row.stage = Stage::SpecReview;
        row.spec_kit = Some(kit);
        assert!(spec_kit::decide(&mut row, SpecDecision::Tasks { revision: 1 }, &request).is_err());
        assert!(
            spec_kit::decide(&mut row, SpecDecision::Approve { revision: 1 }, &request).is_err()
        );
        draft["plan"] = json!("Export as CSV");
        draft["questions"] = json!([]);
        row.spec_kit
            .as_mut()
            .unwrap()
            .record_reply(&draft.to_string())
            .unwrap();
        spec_kit::decide(&mut row, SpecDecision::Tasks { revision: 2 }, &request).unwrap();
        let kit = row.spec_kit.as_mut().unwrap();
        draft["questions"] =
            json!([{"question":"What delimiter?","options":["Comma","Tab"],"recommendFirst":true}]);
        draft["spec"] = json!("FR-002 Rewrite");
        assert!(kit.record_reply(&draft.to_string()).is_err());
        draft["spec"] = json!("FR-001 Export");
        kit.record_reply(&draft.to_string()).unwrap();
        assert!(!kit.tasks_ready());
        assert!(kit.handoff(Check::Node).is_err());
        assert_eq!(kit.discussion_state()["questions"], "What delimiter?");
    }
}
