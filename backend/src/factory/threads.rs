use super::{agents::Role, transcript, Board, Live, Run, Stage};
use regex::Regex;
use std::{collections::BTreeSet, sync::LazyLock};

impl Run {
    pub(super) fn worker_name(&self, role: Role, attempt: usize) -> String {
        // Check the entire saved title before clipping. Never use turn input or prompt data.
        static UNSAFE: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(concat!(
                r"(?i)[^\p{L}\p{M}\p{N}\p{So} ,&()'’!?+–—-]",
                r"|password|passwd|secret|token|authorization|bearer|credential",
                r"|(?:api|private|access)[ -]?key|\bbasic \S",
                r"|glpat-|\bsk-|\b(?:akia|asia)[A-Z0-9]{16}|xox[baprs]-|[a-z0-9+-]{32,}"
            ))
            .unwrap()
        });
        let title = self.title.split_whitespace().collect::<Vec<_>>().join(" ");
        let unsafe_title =
            title.is_empty() || UNSAFE.is_match(&title) || transcript::clean(&title) != title;
        let title = if unsafe_title { "Task" } else { &title };
        let mut short: String = title.chars().take(46).collect();
        if short.len() < title.len() {
            short.truncate(short.trim_end().len());
            short.push('…');
        }
        if self.implementation(role) {
            return format!("Factory · {short} · Implementation");
        }
        let mut name = format!("Factory · {short} · {role:?}");
        if attempt > 0 {
            name.push_str(&format!(" · Repair {attempt}"));
        }
        name
    }
}

impl Live {
    pub(super) fn archive_candidates(&self, board: &Board, run: &Run) -> BTreeSet<String> {
        let delivered = run.stage == Stage::Approved && run.commit.is_some();
        if !(delivered || run.stage == Stage::Discarded) || self.jobs.contains_key(&run.id) {
            return BTreeSet::new();
        }
        let mut ids: BTreeSet<_> = run
            .turns
            .iter()
            .filter(|turn| {
                turn.verified_worker && (run.worker_key.is_none() || turn.role == Role::Intake)
            })
            .filter_map(|turn| turn.thread_id.clone())
            .filter(|id| crate::codex::valid_worker_id(id))
            .collect();
        // Never follow a fork tree or infer ownership from names. Check both
        // durable references and sibling jobs not yet checkpointed.
        let mut exclude = |other: &Run| {
            for id in other.turns.iter().filter_map(|t| t.thread_id.as_ref()) {
                ids.remove(id);
            }
        };
        for other in board.runs.iter().filter(|other| other.id != run.id) {
            exclude(other);
        }
        for job in self.jobs.values() {
            if let Some(other) = job.changes.borrow().as_ref() {
                exclude(other);
            }
        }
        ids
    }
}

#[test]
fn gitlab_token_titles_fall_back_before_clipping() {
    let mut run = super::tests::run(String::new());
    for prefix in ["Rotate ".to_owned(), "Visible ".repeat(10)] {
        run.title = format!("{prefix}glpat-{}", "x".repeat(20));
        assert_eq!(run.worker_name(Role::Coding, 0), "Factory · Task · Coding");
    }
}

#[test]
fn basic_payloads_fall_back_before_clipping() {
    let mut run = super::tests::run(String::new());
    for title in [
        "Basic x".to_owned(),
        "bAsIc YTpi".to_owned(),
        "Basic\t  YTpi".to_owned(),
        "Basic !".to_owned(),
        format!("{}Basic x", "Visible ".repeat(10)),
    ] {
        run.title = title;
        assert_eq!(run.worker_name(Role::Coding, 0), "Factory · Task · Coding");
    }
    for title in ["Basic", "Nonbasic example"] {
        run.title = title.to_owned();
        assert_eq!(
            run.worker_name(Role::Coding, 0),
            format!("Factory · {title} · Coding")
        );
    }
}

#[test]
fn interrupted_repair_retains_its_verified_child_across_restart_until_discard() {
    use super::{knowledge_trace, repair, tests};

    let live = Live::default();
    for stage in [Stage::Failed, Stage::Cancelled] {
        let mut run = tests::run(String::new());
        run.begin(Role::Coding, "Original");
        run.turns[0].opening.set("parent".into()).unwrap();
        run.finish_turn("Candidate");
        run.repairs.push(repair::Attempt {
            from: Stage::Verifying,
            feedback: "Repair".into(),
            summary: String::new(),
            tree: String::new(),
        });
        run.begin(Role::Coding, "Repair");
        run.turns[1].opening.set("child".into()).unwrap();
        run.stage = stage;
        run.finish_pending("Interrupted before streaming");

        let board = Board {
            runs: vec![run],
            ..Default::default()
        };
        let saved = serde_json::to_value(knowledge_trace::storage(&board)).unwrap();
        let mut restored = serde_json::from_value::<knowledge_trace::Stored>(saved)
            .unwrap()
            .restore();
        let run = &restored.runs[0];
        assert_eq!(run.thread_id(Role::Coding, 0), Some("parent"));
        assert_eq!(run.thread_id(Role::Coding, 1), Some("child"));
        assert!(live.archive_candidates(&restored, run).is_empty());
        restored.runs[0].stage = Stage::Discarded;
        let ids = live.archive_candidates(&restored, &restored.runs[0]);
        assert_eq!(ids, BTreeSet::from(["parent".into(), "child".into()]));
    }
}
