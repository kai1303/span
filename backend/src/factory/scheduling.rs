// Execution order is independent of the pinned checklist. Never remove a
// requirement. Recording retries validate same-tree evidence before skipping jobs.
use super::{
    agents::Role,
    verification::{
        Id::{self, *},
        Item, Signals,
    },
    Run, Stage,
};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Execution {
    pub setup_ms: u64,
    pub dependencies_cached: Option<bool>,
    pub regression: bool,
    pub covered_by: Option<Id>,
}

pub(super) fn regression(run: &Run, paths: &[String], plan: &[Item]) -> Option<Id> {
    let repair = run.repairs.last()?;
    let required = |id| plan.iter().any(|p| p.id == id && p.required);
    if repair.from == Stage::Checking {
        let failure = run
            .turns
            .iter()
            .rev()
            .find(|t| {
                t.role == Role::Testing
                    && !t.test_plan
                    && !t.discussion
                    && t.attempt + 1 == run.repairs.len()
            })
            .and_then(|t| t.evidence.as_ref())
            .filter(|e| e.tree == repair.tree)
            .and_then(|e| {
                e.results.iter().find(|r| {
                    r.status == "failed" && r.tree == e.tree && r.generation == e.generation
                })
            });
        if let Some(row) = failure {
            if !matches!(row.id, Git | Integrity | Latency | Browser) && required(row.id) {
                return Some(row.id);
            }
        }
    }
    if paths
        .iter()
        .any(|p| p.starts_with("backend/") || p.ends_with(".rs"))
    {
        return [Backend, Cargo].into_iter().find(|id| required(*id));
    }
    [Node, Npm, Design, Typecheck, Build]
        .into_iter()
        .find(|id| required(*id))
}

// A repair probe can itself satisfy the failed gate. Only move a
// pinned covering command ahead. The runner must still prove coverage
// before removing the standalone fallback from the queue.
pub(super) fn covering_probe(id: Id, base: &Signals, current: &Signals, plan: &[Item]) -> Id {
    let required = |id| plan.iter().any(|p| p.id == id && p.required);
    match id {
        Typecheck
            if required(Build) && base.build_checks_types() && current.build_checks_types() =>
        {
            Build
        }
        Design if required(Npm) && base.npm_runs_design() && current.npm_runs_design() => Npm,
        Design if required(Node) => Node,
        _ => id,
    }
}

pub(super) fn schedule(mut plan: Vec<Item>, signals: &Signals, first: Option<Id>) -> Vec<Item> {
    plan.retain(|p| p.required);
    let required = |id| plan.iter().any(|p| p.id == id);
    let combined = required(Build) && signals.build_checks_types();
    let suite = required(Node) || (required(Npm) && signals.npm_runs_design());
    plan.sort_by_key(|p| match p.id {
        Git => 0,
        Integrity => 1,
        Browser => 6,
        id if Some(id) == first => 2,
        Design if suite => 4,
        Typecheck if combined => 4,
        Backend | Cargo => 5,
        _ => 3,
    });
    plan
}

pub(super) fn valid_source(id: Id, source: Id) -> bool {
    matches!((id, source), (Design, Node | Npm) | (Typecheck, Build))
}

#[test]
fn only_recognized_scripts_can_cover_a_check() {
    let repo = tempfile::tempdir().unwrap();
    std::fs::write(repo.path().join("tsconfig.json"), "{}").unwrap();
    std::fs::create_dir(repo.path().join("tests")).unwrap();
    std::fs::write(repo.path().join("tests/architecture.test.mjs"), "").unwrap();
    let node = Signals::read(repo.path()).unwrap();
    assert_eq!(
        covering_probe(Design, &node, &node, &node.plan(&[], &[])),
        Node
    );
    for (script, allowed) in [
        (
            r#"{"test":"node --test tests/*.test.mjs","build":"tsc --noEmit && vite build && npm run build:assessment"}"#,
            true,
        ),
        (
            r#"{"test":"node --test tests/one.test.mjs","build":"tsc --noEmit || vite build"}"#,
            false,
        ),
        (
            r#"{"test":"node --test tests/*.test.mjs","pretest":"node setup","build":"tsc --noEmit && vite build","typecheck":"tsc --strict"}"#,
            false,
        ),
    ] {
        std::fs::write(
            repo.path().join("package.json"),
            format!("{{\"scripts\":{script}}}"),
        )
        .unwrap();
        let s = Signals::read(repo.path()).unwrap();
        assert_eq!(s.npm_runs_design(), allowed);
        assert_eq!(s.build_checks_types(), allowed);
        let plan = s.plan(&[], &[]);
        assert!(!plan.iter().any(|p| p.id == Node && p.required));
        for (id, cover) in [(Typecheck, Build), (Design, Npm)] {
            let first = covering_probe(id, &s, &s, &plan);
            assert_eq!(first, if allowed { cover } else { id });
            let order = schedule(plan.clone(), &s, Some(first));
            assert_eq!(order[2].id, first);
            assert!(order.iter().any(|p| p.id == id));
            assert_eq!(covering_probe(id, &Signals::default(), &s, &plan), id);
        }
    }
}

#[test]
fn repairs_prioritize_the_failed_gate_and_preserve_all_requirements() {
    let mut run = super::tests::run("demo".into());
    let signals = Signals::default();
    let mut plan = signals.plan(&[], &[]);
    for p in &mut plan {
        p.required = matches!(p.id, Git | Integrity | Npm | Build | Backend | Browser);
    }
    run.tree = "old".into();
    run.base = "base".into();
    run.pin(&signals).unwrap();
    run.stage = Stage::Checking;
    run.begin(Role::Testing, "test");
    run.begin_checks(plan.clone()).unwrap();
    run.turns[0]
        .evidence
        .as_mut()
        .unwrap()
        .results
        .iter_mut()
        .find(|r| r.id == Build)
        .unwrap()
        .status = "failed".into();
    run.finish_turn("failed");
    super::repair::next(&mut run, "fix".into()).unwrap();
    let paths = vec!["backend/src/server.rs".into()];
    let first = regression(&run, &paths, &plan);
    assert_eq!(first, Some(Build));
    let ids = schedule(plan.clone(), &signals, first)
        .into_iter()
        .map(|p| p.id)
        .collect::<Vec<_>>();
    assert_eq!(ids, [Git, Integrity, Build, Npm, Backend, Browser]);
    run.repairs[0].from = Stage::Verifying;
    assert_eq!(regression(&run, &paths, &plan), Some(Backend));
}
