// Review consumes the last completed Testing visit for this candidate. A retry
// may append Review visits, never replace or re-stamp a Testing result.
use super::{agents::Role, browser, transcript::Turn, verification, worker, Check, Run, Stage};
use serde_json::{json, Value};

// Navigation derived from the pinned tasks and the just-checked candidate.
// In particular, a test tagged with an FR is a lead, not a coverage decision.
pub(super) fn focus(run: &Run, paths: &[String]) -> Value {
    use super::{
        intake_map::words,
        signals,
        spec_kit::{task_lines, REQUIREMENT},
        verification::Id,
    };
    use std::collections::{BTreeMap, BTreeSet};
    let mut focus = json!({"interfaces":signals::architecture(&run.patch)});
    if let Some(kit) = &run.spec_kit {
        if let (Ok(tasks), Some(spec)) = (kit.approved_tasks(), kit.discussion_spec()) {
            let mut links = BTreeMap::new();
            let approved = REQUIREMENT
                .find_iter(spec)
                .map(|m| m.as_str())
                .collect::<BTreeSet<_>>();
            let changed: BTreeSet<_> = paths.iter().map(String::as_str).collect();
            let mut remaining = 4096usize;
            for line in task_lines(tasks) {
                let ids = REQUIREMENT
                    .find_iter(line)
                    .map(|m| m.as_str())
                    .filter(|id| approved.contains(id))
                    .collect::<BTreeSet<_>>();
                if ids.is_empty() {
                    continue;
                }
                let files = words(line)
                    .filter(|p| changed.contains(p))
                    .take(8)
                    .collect::<BTreeSet<_>>();
                let link = json!({"requirements":ids,"changed":files});
                let Some(left) = remaining.checked_sub(link.to_string().len() + 10) else {
                    break;
                };
                remaining = left;
                links.insert(&line[6..10], link);
            }
            focus["tasks"] = json!(links);
            let mut labels = BTreeMap::new();
            if let Some(test) = run.tested_candidate() {
                if let Some(e) = &test.evidence {
                    for r in &e.results {
                        if r.status == "passed" && matches!(r.id, Id::Npm | Id::Node | Id::Design) {
                            for label in signals::passed_labels(&r.detail)
                                .intersection(&approved)
                                .take(64)
                            {
                                labels.insert(*label, format!("{:?}", r.id));
                            }
                        }
                    }
                } else if matches!(run.check, Check::Node | Check::Npm) {
                    for label in signals::passed_labels(&run.checks)
                        .intersection(&approved)
                        .take(64)
                    {
                        labels.insert(*label, format!("{:?}", run.check));
                    }
                }
            }
            focus["passingTestLabels"] = json!(labels);
        }
    }
    if let Some((index, previous)) = run.turns.iter().enumerate().rev().find(|(_, t)| {
        t.role == Role::Review
            && !t.discussion
            && t.elapsed_ms.is_some()
            && !t.output.trim().is_empty()
    }) {
        let edits=run.turns[index+1..].iter().filter(|t|t.role==Role::Coding && !t.discussion && t.changed_files.is_some())
            .rev().take(3).map(|t|json!({"files":t.changed_files,"report":&t.output[..t.output.floor_char_boundary(t.output.len().min(640))]})).collect::<Vec<_>>();
        if !edits.is_empty() {
            focus["previousReview"] = json!({"report":&previous.output[..previous.output.floor_char_boundary(previous.output.len().min(1800))],"subsequentEdits":edits});
        }
    }
    focus
}

impl Run {
    pub(super) fn tested_candidate(&self) -> Option<&Turn> {
        let test = self
            .turns
            .iter()
            .rev()
            .find(|t| !t.discussion && !t.test_plan && t.role != Role::Review)?;
        (test.role == Role::Testing
            && test.attempt == self.repairs.len()
            && test.checked
            && test.elapsed_ms.is_some()
            && !test.output.trim().is_empty()
            && test
                .checked_tree
                .as_ref()
                .is_none_or(|tree| tree == &self.tree)
            && (self.check != Check::Auto || self.valid_generation(test)))
        .then_some(test)
    }

    pub(super) fn retry_review(&mut self, tree: &str, attempt: usize) -> bool {
        if self.stage != Stage::Failed
            || self.stopped_at != Some(Stage::Verifying)
            || self.repair_paused
            || self.review_block.is_some()
            || self.base.is_empty()
            || self.patch.is_empty()
            || self.checks.trim().is_empty()
            || tree.is_empty()
            || tree != self.tree
            || attempt != self.repairs.len()
            || self
                .spec_kit
                .as_ref()
                .is_some_and(|kit| kit.approved.is_none() || !kit.review.is_empty())
            || !self.turns.last().is_some_and(|t| {
                t.role == Role::Review
                    && t.attempt == attempt
                    && !t.discussion
                    && !t.checked
                    && t.elapsed_ms.is_some()
            })
            || self.tested_candidate().is_none()
        {
            return false;
        }
        self.error.clear();
        self.stopped_at = None;
        self.stage = Stage::Verifying;
        self.begin(
            Role::Review,
            "Retry Review using the saved Testing results.",
        );
        self.event("Retrying Review on the checked patch");
        true
    }

    pub(super) fn attach_testing(&self, prompt: &mut Value) -> Result<(), &'static str> {
        let test = self.tested_candidate().ok_or(verification::STALE)?;
        let recordings = browser::review_recordings(&self.id, test);
        if (test.recording_required || self.browser_required()) && recordings.is_empty() {
            return Err("The saved screen recording is unavailable. Rerun Testing before Review.");
        }
        // Only forward bounded numeric lines, never arbitrary runner output or host paths.
        let counts: Vec<_> = self
            .checks
            .lines()
            .filter(|line| {
                let mut fields = line.split_whitespace();
                matches!(fields.next(), Some("ℹ" | "#"))
                    && matches!(
                        fields.next(),
                        Some("tests" | "pass" | "fail" | "skipped" | "cancelled" | "todo")
                    )
                    && fields.next().is_some_and(|n| n.parse::<u64>().is_ok())
                    && fields.next().is_none()
                    && line.len() < 80
            })
            .take(24)
            .collect();
        // One candidate identity and one row per applicable check. Keep runner
        // logs in the saved Testing visit, including any unverified gaps.
        let verification = test.evidence.as_ref().map(|e| {
            let checks: Vec<_> = e.plan.iter().zip(&e.results)
                .filter(|(item,_)|item.applicable)
                .map(|(item,result)| {
                    let mut check = json!({"id":item.id,"required":item.required,"status":result.status,
                        "elapsedMs":result.elapsed_ms,"retries":result.retries});
                    if let Some(source)=result.execution.as_ref().and_then(|x|x.covered_by) {
                        check["coveredBy"]=json!(source);
                    }
                    if let Some(generation) = result.reused_from { check["reusedFrom"] = json!(generation); }
                    if result.id == super::verification::Id::Backend && result.status == "passed" {
                        if let Some(names) = result.detail.lines().next().and_then(|s|s.strip_prefix("Integration passed: ")) {
                            check["integrationTests"] = json!(names);
                        }
                    }
                    if result.status != "passed" {check["reason"] = json!(item.reason);}
                    check
                }).collect();
            json!({"generation":e.generation,"checks":checks})
        });
        prompt["check"] = json!(self.check);
        prompt["checks"] = json!(worker::check_summary(self)?);
        prompt["testingReport"] = json!(test.output);
        prompt["testingEvidence"] = json!({
            "tree": self.tree, "attempt": test.attempt, "visit":test.started,
            "runnerCounts": counts, "verification":verification, "recordings":recordings
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::{repair, tests::run};
    fn stopped() -> Run {
        let mut row = run(String::new());
        row.base = "base".into();
        row.tree = "tree".into();
        row.patch = "diff --git a/hello b/hello".into();
        row.checks = "Git patch check passed.\nℹ pass 15\nℹ fail 0\nsecret: ignore this".into();
        row.begin(Role::Testing, "check");
        row.finish_turn("Checked the candidate");
        row.stamp();
        row.begin(Role::Review, "review");
        row.finish_turn("Startup failed");
        row.stage = Stage::Failed;
        row.stopped_at = Some(Stage::Verifying);
        row
    }

    #[test]
    fn focus_links_only_approved_ids_and_current_passing_tests() {
        let mut row = stopped();
        row.check = Check::Node;
        row.checks = "Node tests\n✔ [FR-001] Demo\n✔ [FR-002] Other\n✔ [FR-003] Demo # SKIP".into();
        let mut kit = crate::factory::spec_kit::Dossier::new(json!({"title":"Demo"}), "").unwrap();
        kit.design_agreed = true;
        kit.record(&json!({"research":"repo","plan":"plan","spec":"FR-001 Demo FR-003 Skip","questions":[],"tasks":"- [ ] T001 Edit hello.js and other.js FR-001 FR-002\n- [ ] T002 Verify FR-003","analysis":"checked"}).to_string()).unwrap();
        kit.approved = Some(1);
        row.spec_kit = Some(kit);
        row.patch = "diff --git a/hello.js b/hello.js\n+export function demo() {}".into();
        let paths = ["hello.js".into()];
        let hints = focus(&row, &paths);
        assert_eq!(hints["interfaces"][0]["name"], "demo");
        assert_eq!(
            hints["tasks"]["T001"],
            json!({"changed":["hello.js"],"requirements":["FR-001"]})
        );
        assert_eq!(hints["passingTestLabels"], json!({"FR-001":"Node"}));
        row.tree = "edited".into();
        assert_eq!(focus(&row, &paths)["passingTestLabels"], json!({}));
        row.turns[1].output = "Boundary missing".into();
        row.begin(Role::Coding, "repair");
        row.record_coding_files(&paths);
        row.finish_turn("Fixed boundary");
        let next = focus(&row, &paths);
        assert_eq!(next["previousReview"]["report"], "Boundary missing");
        assert_eq!(
            next["previousReview"]["subsequentEdits"][0]["report"],
            "Fixed boundary"
        );
    }

    #[tokio::test]
    #[ignore = "isolated ClickHouse checkpoint and simulated restart"]
    async fn testing_checkpoint_is_durable_before_review() {
        use crate::factory::{load, save, Factory, Runtime, Store};
        let store = Store::new_calendar_fixture().await;
        let runtime = Runtime {
            github: crate::sync::github::Service::start(store.clone()),
            store: store.clone(),
            writer: Default::default(),
            snapshots: Default::default(),
            ai: Default::default(),
        };
        let mut run = stopped();
        assert!(run.retry_review("tree", 0));
        let mut initial = load(&store).await.unwrap();
        let mut original = run.clone();
        original.stage = Stage::Coding;
        original.turns.clear();
        original.checks.clear();
        initial.board.runs.push(original);
        save(&store, &mut initial).await.unwrap();
        let factory = Factory::default();
        let (_rx, changes) = factory.0.lock().await.start(&run);
        let (unrelated, _) = tokio::sync::watch::channel(None);
        assert!(factory
            .save_testing(&runtime, &run, &unrelated)
            .await
            .is_err());
        factory
            .save_testing(&runtime, &run, &changes)
            .await
            .unwrap();
        let mut restarted = Factory::default().read(&store).await.unwrap();
        store.drop_calendar_fixture().await;
        assert_eq!(restarted.version, initial.version + 1);
        let recovered = &mut restarted.board.runs[0];
        assert!(recovered.retry_review("tree", 0));
        assert_eq!(
            recovered.tested_candidate().unwrap().output,
            "Checked the candidate"
        );
        assert!(!recovered.can_approve());
    }

    #[test]
    fn saved_testing_survives_restart_without_replaying_or_approving() {
        use crate::factory::{Board, Live};
        let mut run = stopped();
        let mut sibling = run.clone();
        sibling.id = "sibling".into();
        let mut board = Board {
            runs: vec![run.clone(), sibling.clone()],
            ..Default::default()
        };
        assert!(run.retry_review("tree", 0));
        board.save_testing(&run).unwrap();
        let mut loaded: Board =
            serde_json::from_value(serde_json::to_value(board).unwrap()).unwrap();
        Live::default().recover(&mut loaded);
        assert_eq!(loaded.runs[1].turns.len(), sibling.turns.len());
        let row = &mut loaded.runs[0];
        assert_eq!(row.stage, Stage::Failed);
        assert!(row.error.contains("Retry Review"));
        assert!(!row.can_approve());
        assert!(!row.retry_review("changed", 0));
        assert!(row.retry_review("tree", 0));
        assert_eq!(
            row.tested_candidate().unwrap().output,
            "Checked the candidate"
        );
        run.tree = "changed".into();
        assert!(loaded.save_testing(&run).is_err());
    }

    #[test]
    fn retry_preserves_testing_and_routes_grounded_findings_back_to_coding() {
        let mut row = stopped();
        assert!(row.retry_review("tree", 0));
        assert!(!row.retry_review("tree", 0));
        assert_eq!(row.stage, Stage::Verifying);
        let mut prompt = json!({});
        row.attach_testing(&mut prompt).unwrap();
        assert_eq!(prompt["testingReport"], "Checked the candidate");
        assert_eq!(
            prompt["testingEvidence"]["runnerCounts"],
            json!(["ℹ pass 15", "ℹ fail 0"])
        );
        assert!(!prompt.to_string().contains("secret"));
        assert_eq!(
            row.turns.iter().filter(|t| t.role == Role::Testing).count(),
            1
        );
        let finding = repair::review(
            &mut row,
            r#"{"verdict":"repair","requirement":"Demo","report":"wrong output in hello"}"#,
        )
        .unwrap()
        .unwrap();
        let request = repair::next(&mut row, finding).unwrap();
        assert_eq!(request["phase"], "repair");
        assert_eq!(request["failure"]["tree"], "tree");
        assert!(request["failure"]["feedback"]
            .as_str()
            .unwrap()
            .contains("wrong output"));
        assert!(row.checks.is_empty() && !row.can_approve());
    }

    #[test]
    fn retry_cannot_bypass_missing_checks_stale_attempts_or_human_decisions() {
        assert!(!stopped().retry_review("another", 0));
        assert!(!stopped().retry_review("tree", 1));
        for change in [
            |r: &mut Run| r.review_block = Some(1),
            |r: &mut Run| r.repair_paused = true,
            |r: &mut Run| r.checks.clear(),
            |r: &mut Run| r.turns[0].checked = false,
            |r: &mut Run| r.turns[1].checked = true,
            |r: &mut Run| r.turns[0].checked_tree = Some("old".into()),
            |r: &mut Run| r.turns[0].attempt = 1,
            |r: &mut Run| r.stopped_at = Some(Stage::Checking),
            |r: &mut Run| r.check = Check::Auto,
        ] {
            let mut row = stopped();
            change(&mut row);
            assert!(!row.retry_review("tree", 0));
        }
    }

    #[test]
    fn expired_recordings_do_not_become_evidence_and_refs_are_scoped() {
        let dir = tempfile::Builder::new()
            .prefix("span-recording-")
            .tempdir()
            .unwrap();
        let path = dir.path().join("test.webm");
        let mut row = stopped();
        row.turns[0].recording_required = true;
        let data = json!({"passed":true,"total":8,"completed":8,"recording":path,"viewport":"desktop","theme":"dark"});
        row.turns[0].activity.push(json!({"tool":{"name":"run_playwright","status":"completed","outcome":"success","result":data.to_string()}}));
        let mut prompt = json!({});
        assert!(row.attach_testing(&mut prompt).is_err());
        let mut bytes = vec![0; 600];
        bytes[..4].copy_from_slice(&[0x1a, 0x45, 0xdf, 0xa3]);
        std::fs::write(&path, bytes).unwrap();
        row.attach_testing(&mut prompt).unwrap();
        let rec = &prompt["testingEvidence"]["recordings"][0];
        assert_eq!(
            rec["ref"],
            format!("runs/{}/recordings/{}/0", row.id, row.turns[0].started)
        );
        assert_eq!(rec["stepsPassed"], 8);
        assert!(!prompt.to_string().contains("span-recording-"));
    }
}
