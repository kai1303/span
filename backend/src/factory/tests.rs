use super::*;
use std::{fs, path::Path, process::Command};

#[path = "prompt_evals.rs"]
mod prompt_evals;

fn git(repo: &Path, args: &[&str]) -> String {
    let result = Command::new("git")
        .args([
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@localhost",
            "-c",
            "commit.gpgSign=false",
        ])
        .args(args)
        .current_dir(repo)
        .output()
        .unwrap();
    assert!(result.status.success());
    String::from_utf8(result.stdout).unwrap().trim().to_string()
}
pub(super) fn fixture() -> (tempfile::TempDir, String) {
    let tmp = tempfile::tempdir().unwrap();
    let repo = tmp.path();
    git(repo, &["init", "-q"]);
    fs::write(repo.join("hello"), "original\n").unwrap();
    git(repo, &["add", "hello"]);
    git(repo, &["commit", "-qm", "Base"]);
    let path = git::repository(repo.to_str().unwrap()).unwrap();
    (tmp, path)
}
pub(super) fn run(path: String) -> Run {
    Run {
        factory_profile: None,
        shared_implementation: false,
        continuous_implementation: false,
        commit: None,
        delivered_at: None,
        timing: None,
        knowledge: None,
        recording_plan: None,
        reads: vec![],
        observation: None,
        assessments: Default::default(),
        triage_chat: None,
        id: Uuid::new_v4().to_string(),
        path,
        task: "test".into(),
        github: None,
        title: "Demo".into(),
        direct_description: Some(String::new()),
        protected_paths: Default::default(),
        repair_paused: false,
        review_block: None,
        created: 1800000000000,
        stage: Stage::Review,
        turns: vec![],
        usage: Default::default(),
        profiles: Default::default(),
        check: Check::Patch,
        base: String::new(),
        tree: String::new(),
        patch: String::new(),
        summary: String::new(),
        events: vec![],
        repairs: vec![],
        stopped_at: None,
        checks: String::new(),
        verification: None,
        error: String::new(),
        branch: String::new(),
        base_branch: None,
        feature_head: None,
        worker_key: None,
        remote_job: None,
        pull_request: None,
        spec_kit: None,
    }
}
#[test]
fn triage_context_follows_the_originating_chat_and_excludes_discarded_runs() {
    let row = run(String::new());
    let id = row.id.clone();
    let chat = Uuid::new_v4().to_string();
    let legacy = format!("{}8{}00", &id[..14], &id[15..34]);
    let mut view = View {
        version: 1,
        available: vec![],
        board: Board {
            runs: vec![row],
            ..Default::default()
        },
    };
    assert!(view.triage_context(&chat, Some(&id)).is_err());
    assert!(view.triage_context(&legacy, Some(&id)).unwrap().is_some());
    view.board.runs[0].triage_chat = Some(chat.clone());
    assert_eq!(
        view.triage_context(&chat, None).unwrap().unwrap()["session"],
        id
    );
    assert!(view.triage_context(&legacy, Some(&id)).is_err());
    assert!(view.triage_context(&chat, Some("other")).is_err());
    view.board.runs[0].stage = Stage::Discarded;
    assert!(view.triage_context(&chat, None).unwrap().is_none());
    assert!(view.triage_context(&chat, Some(&id)).is_err());
}

#[test]
fn an_older_run_only_allows_discussion_on_its_intake_dot() {
    let mut row = run(String::new());
    let id = row.id.clone();
    let ask = |row: &Run, role: &str, attempt: usize| {
        let view = View {
            version: 1,
            available: vec![],
            board: Board {
                runs: vec![row.clone()],
                ..Default::default()
            },
        };
        let question =
            serde_json::json!({"role":role,"attempt":attempt,"question":"Why?","history":[]});
        view.followup(&id, serde_json::from_value(question).unwrap())
    };
    assert!(ask(&row, "intake", 0).is_ok());
    assert!(ask(&row, "intake", 1).is_err());
    assert!(ask(&row, "coding", 0).is_err());
    row.begin(agents::Role::Intake, "ticket");
    assert!(matches!(ask(&row, "intake", 0), Err(Problem(409, _))));
    row.finish_turn("Draft");
    assert!(ask(&row, "intake", 0).is_ok());
    row.stage = Stage::Discarded;
    assert!(ask(&row, "intake", 0).is_err());
}
#[test]
fn saved_threads_are_scoped_to_the_visit_and_cannot_be_selected_by_the_client() {
    use agents::Role::{Coding, Testing};
    let mut row = run(String::new());
    row.begin(Coding, "Original request");
    row.finish_turn("Done");
    let mut view = View {
        available: vec![],
        version: 1,
        board: Board {
            runs: vec![row],
            ..Default::default()
        },
    };
    let id = view.board.runs[0].id.clone();
    let question =
        serde_json::json!({"role":"coding","attempt":0,"question":"What changed?","history":[]});
    assert!(matches!(
        view.followup(&id, serde_json::from_value(question.clone()).unwrap()),
        Err(Problem(409, _))
    ));
    let mut forged = question.clone();
    forged["threadId"] = serde_json::json!("other");
    assert!(serde_json::from_value::<followup::Question>(forged).is_err());
    let row = &mut view.board.runs[0];
    row.turns[0].thread_id = Some("coding-thread".into());
    row.begin(Coding, "More detail");
    row.record(serde_json::json!({"userInput":"Authorization: bearer private"}));
    row.finish_turn("Result");
    row.begin(Testing, "Test");
    row.finish_turn("Passed");
    let data = serde_json::to_string(row).unwrap();
    assert!(!data.contains("private"));
    let saved: Run = serde_json::from_str(&data).unwrap();
    assert_eq!(saved.turns[1].thread_id.as_deref(), Some("coding-thread"));
    assert_eq!(saved.thread_id(Coding, 1), None);
    assert_eq!(saved.thread_id(Testing, 0), None);
    assert!(view
        .followup(&id, serde_json::from_value(question).unwrap())
        .is_ok());
}

#[tokio::test]
async fn agent_capabilities_and_turns_are_visit_scoped() {
    let (dir, path) = fixture();
    let mut row = run(path);
    let profile = agents::Profile::default();
    let mut qa = tools::Tools::new(&row, agents::Role::Testing, &profile, dir.path());
    let preview = serde_json::json!({"tool":"run_playwright","arguments":{"entry":"index.html",
        "steps":[{"action":"expect_visible","selector":"h1","value":""}]}});
    assert!(qa.begin(&preview).is_ok());
    for role in [
        agents::Role::Coding,
        agents::Role::Review,
        agents::Role::Delivery,
        agents::Role::Intake,
    ] {
        assert!(tools::Tools::new(&row, role, &profile, dir.path())
            .begin(&preview)
            .is_err());
    }
    let read = serde_json::json!({"tool":"read_file","arguments":{"path":"hello"}});
    assert!(qa.call(&read).await.unwrap().0["success"] == true);
    for file in ["../hello", ".git/config", "/etc/hosts", ".env"] {
        let call = serde_json::json!({"tool":"read_file","arguments":{"path":file}});
        assert_eq!(qa.call(&call).await.unwrap().0["success"], false);
    }
    let limited = agents::Profile {
        disabled: vec![
            "source".into(),
            "request_changes".into(),
            "run_playwright".into(),
        ],
        ..Default::default()
    };
    let qa2 = tools::Tools::new(&row, agents::Role::Testing, &limited, dir.path());
    assert!(qa2.begin(&read).is_err());
    assert!(qa2.begin(&preview).is_err());
    let delivery = tools::Tools::new(&row, agents::Role::Delivery, &profile, dir.path());
    assert!(delivery.begin(&read).is_err());
    assert!(delivery
        .begin(&serde_json::json!({"tool":"push","arguments":{}}))
        .is_err());
    row.begin(agents::Role::Testing, "Test the change");
    assert!(!row.record(serde_json::json!({"reasoning":"must stay private"})));
    row.tool("test", "running", "");
    row.tool("test", "interrupted", "Authorization: bearer dummy");
    row.finish_turn("Done");
    let record = serde_json::to_string(&row.turns).unwrap();
    assert!(!record.contains("dummy") && !record.contains("must stay private"));
    assert_eq!(row.turns[0].activity.len(), 1);
    qa.read_only(Some(&row.turns[0]));
    assert!(qa.begin(&read).is_err());
    assert!(qa
        .begin(&serde_json::json!({"tool":"handoff","arguments":{"summary":"continue"}}))
        .is_err());
    row.profiles.insert(agents::Role::Testing, limited);
    assert!(repair::evaluate(
        &mut row,
        r#"{"verdict":"repair","report":"fix"}"#,
        agents::Role::Testing
    )
    .is_err());
}

#[test]
fn triage_inspection_reads_committed_source_only() {
    let (tmp, path) = fixture();
    let repo = tmp.path();
    fs::write(repo.join(".env.local"), "private").unwrap();
    git(repo, &["add", "-f", ".env.local"]);
    git(repo, &["commit", "-qm", "Local settings"]);
    fs::write(repo.join("hello"), "staged").unwrap();
    git(repo, &["add", "hello"]);
    fs::write(repo.join("local-only"), "private").unwrap();
    let listing = git::inspect(&path, ".").unwrap();
    assert_eq!(listing["entries"], serde_json::json!(["hello"]));
    let source = git::inspect(&path, "hello").unwrap();
    assert_eq!(source["base"], listing["base"]);
    assert_eq!(source["text"].as_str().unwrap().trim(), "original");
    for denied in [
        "local-only",
        ".env.local",
        ".git/config",
        "../hello",
        "/hello",
    ] {
        assert!(git::inspect(&path, denied).is_err());
    }
}

#[test]
fn isolated_patch_requires_exact_tree_and_does_not_switch_or_overwrite() {
    let (tmp, path) = fixture();
    let repo = tmp.path();
    fs::write(repo.join("hello"), "staged\n").unwrap();
    git(repo, &["add", "hello"]);
    let original = git(repo, &["write-tree"]);
    fs::write(repo.join("hello"), "unsaved\n").unwrap();
    let copy = git::Checkout::prepare(&path).unwrap();
    assert_eq!(
        fs::read_to_string(copy.root.join("hello")).unwrap(),
        "original\n"
    );
    assert!(!copy.root.join(".git").exists());
    assert!(copy.inspect().is_err());
    fs::write(copy.root.join("hello"), "new\n").unwrap();
    fs::write(copy.root.join("added"), "test\n").unwrap();
    let mut row = run(path);
    row.base = copy.base.clone();
    (row.patch, row.tree) = copy.inspect().unwrap();
    assert!(copy
        .check(Check::Patch, &watch::channel(false).1, &mut String::new())
        .is_ok());
    let mut altered = row.clone();
    altered.patch = altered.patch.replace("+new", "+unreviewed");
    let restored = git::Checkout::prepare(&row.path).unwrap();
    restored.restore(&row.patch, &row.tree).unwrap();
    assert_eq!(restored.inspect().unwrap().1, row.tree);
    assert!(git::Checkout::prepare(&row.path)
        .unwrap()
        .restore(&altered.patch, &row.tree)
        .is_err());
    assert!(git::approve(&altered).is_err());
    let (branch, commit) = git::approve(&row).unwrap();
    assert_eq!(commit, git(repo, &["rev-parse", &branch]));
    assert_eq!(git::approve(&row).unwrap(), (branch.clone(), commit));
    assert_eq!(git(repo, &["show", &format!("{branch}:hello")]), "new");
    assert_eq!(git(repo, &["write-tree"]), original);
    assert_eq!(git(repo, &["rev-parse", "HEAD"]), row.base);
    assert_eq!(fs::read_to_string(repo.join("hello")).unwrap(), "unsaved\n");
    git(repo, &["branch", "-f", &branch, "HEAD"]);
    assert!(git::approve(&row).is_err());
    assert_eq!(git(repo, &["rev-parse", &branch]), row.base);
}

#[test]
fn rejects_non_repositories_binary_and_whitespace_failures() {
    assert!(git::repository(".").is_err());
    let (_tmp, path) = fixture();
    let copy = git::Checkout::prepare(&path).unwrap();
    fs::write(copy.root.join("hello"), [0, 1, 2]).unwrap();
    assert!(copy.inspect().is_err());
    fs::write(copy.root.join("hello"), "trailing  \n").unwrap();
    copy.inspect().unwrap();
    assert!(copy
        .check(Check::Patch, &watch::channel(false).1, &mut String::new())
        .is_err());
}

#[test]
fn restart_recovers_approval_without_replaying_the_worker() {
    let mut board = Board::default();
    for stage in [Stage::Checking, Stage::Approving, Stage::Approved] {
        let mut row = run("fixture".into());
        row.stage = stage;
        board.runs.push(row)
    }
    recover(&mut board);
    assert_eq!(board.runs[0].stage, Stage::Failed);
    assert_eq!(board.runs[1].stage, Stage::Review);
    assert_eq!(board.runs[2].stage, Stage::Approved);
}

#[test]
fn triage_explanations_are_accepted_only_with_complete_documents() {
    use serde_json::json;
    let mut kit = spec_kit::Dossier::new(json!({}), "").unwrap();
    let mut draft = json!({"research":"current behavior", "spec":"FR-001: Add an assertion", "plan":"Check both inputs", "questions":[]});
    assert!(kit.record_reply(&draft.to_string()).is_err());
    for invalid in [json!(null), json!("   "), json!("x".repeat(4097))] {
        draft["explanation"] = invalid;
        assert!(kit.record_reply(&draft.to_string()).is_err());
    }
    draft["explanation"] = json!("The old case stays, so the new input adds coverage.");
    draft["plan"] = json!("");
    assert!(kit.record_reply(&draft.to_string()).is_err());
    assert_eq!(kit.discussion_state()["revision"], 0);
    draft["plan"] = json!("Check both inputs");
    assert_eq!(
        kit.record_reply(&draft.to_string()).unwrap(),
        draft["explanation"]
    );
    assert_eq!(kit.discussion_state()["revision"], 1);
    assert!(!serde_json::to_string(&kit)
        .unwrap()
        .contains("The old case"));
}

#[test]
fn specification_requires_a_complete_matching_revision() {
    use serde_json::json;
    use spec_kit::SpecDecision::{Approve, Revise, Tasks};
    let mut row = run("demo".into());
    let request = json!({"title":"Test boundary conditions"});
    assert!(spec_kit::Dossier::new(request.clone(), &"é".repeat(1501)).is_err());
    let mut kit = spec_kit::Dossier::new(request.clone(), " Include spaces ").unwrap();
    assert_eq!(
        kit.proposal(Check::Node)["specKit"]["intake"],
        "Include spaces"
    );
    assert!(kit.handoff(Check::Node).is_err());
    assert!(kit.record("{}").is_err());
    let mut draft = json!({"research":"src/lib.rs","spec":"FR-001: Skip empty inputs","plan":"Filter before dispatch","tasks":"Do it","questions":"","analysis":"Covered"});
    assert!(kit.record(&draft.to_string()).is_err());
    draft.as_object_mut().unwrap().remove("tasks");
    draft.as_object_mut().unwrap().remove("analysis");
    draft["questions"] = json!("Should whitespace count?");
    kit.record(&draft.to_string()).unwrap();
    row.spec_kit = Some(kit);
    row.stage = Stage::SpecReview;
    assert!(spec_kit::decide(&mut row, Approve { revision: 1 }, &request).is_err());
    assert!(spec_kit::decide(&mut row, Tasks { revision: 1 }, &request).is_err());
    assert!(spec_kit::decide(
        &mut row,
        Revise {
            design_agreed: false,
            revision: 1,
            feedback: " ".into()
        },
        &request
    )
    .is_err());
    let prompt = spec_kit::decide(
        &mut row,
        Revise {
            design_agreed: false,
            revision: 1,
            feedback: "Yes".into(),
        },
        &request,
    )
    .unwrap();
    assert_eq!(prompt["specKit"]["feedback"], "Yes");
    assert_eq!(prompt["specKit"]["intake"], "Include spaces");
    assert_eq!(row.stage, Stage::Planning);
    draft["questions"] = json!("");

    row.spec_kit
        .as_mut()
        .unwrap()
        .record(&draft.to_string())
        .unwrap();
    row.stage = Stage::SpecReview;
    assert!(spec_kit::decide(&mut row, Approve { revision: 1 }, &request).is_err());
    assert!(spec_kit::decide(&mut row, Approve { revision: 2 }, &json!({})).is_err());
    assert!(spec_kit::decide(&mut row, Approve { revision: 2 }, &request).is_err());
    assert!(spec_kit::decide(&mut row, Tasks { revision: 1 }, &request).is_err());
    assert!(spec_kit::decide(&mut row, Tasks { revision: 2 }, &json!({})).is_err());
    let tasks = spec_kit::decide(&mut row, Tasks { revision: 2 }, &request).unwrap();
    assert_eq!(tasks["specKit"]["phase"], "tasks");
    assert_eq!(tasks["specKit"]["design"]["spec"], draft["spec"]);
    assert_eq!(row.stage, Stage::Planning);
    let kit = row.spec_kit.as_mut().unwrap();
    assert!(kit
        .record_tasks(r#"{"tasks":"- [ ] T001 Wrong FR-002","analysis":"checked"}"#)
        .is_err());
    assert!(kit
        .record_tasks(r#"{"spec":"override","tasks":"- [ ] T001 FR-001","analysis":"checked"}"#)
        .is_err());
    draft["tasks"] = json!("- [ ] T001 Test FR-001 in src/lib.rs");
    draft["analysis"] = json!("Covered");
    kit.record_tasks(&json!({"tasks":draft["tasks"],"analysis":draft["analysis"]}).to_string())
        .unwrap();
    row.stage = Stage::SpecReview;
    assert!(spec_kit::decide(&mut row, Tasks { revision: 3 }, &request).is_err());
    assert!(spec_kit::decide(&mut row, Approve { revision: 2 }, &request).is_err());
    let mut updated = row.clone();
    spec_kit::decide(
        &mut updated,
        Revise {
            design_agreed: false,
            revision: 3,
            feedback: "Change behavior".into(),
        },
        &request,
    )
    .unwrap();
    updated
        .spec_kit
        .as_mut()
        .unwrap()
        .record(r#"{"research":"repo","spec":"FR-001 updated","plan":"revised","questions":[]}"#)
        .unwrap();
    updated.stage = Stage::SpecReview;
    assert!(spec_kit::decide(&mut updated, Approve { revision: 4 }, &request).is_err());
    let prompt = spec_kit::decide(&mut row, Approve { revision: 3 }, &request).unwrap();
    assert_eq!(prompt["specKit"]["approved"]["documents"], draft);
    assert_eq!(prompt["specKit"]["revision"], 3);
    assert_eq!(row.stage, Stage::Preparing);
    assert!(spec_kit::decide(&mut row, Approve { revision: 2 }, &request).is_err());
    worker::remote_setup_failed(&mut row, "Missing remote skill".into()).unwrap();
    assert_eq!(row.stage, Stage::SpecReview);
    assert!(row.spec_kit.as_ref().unwrap().tasks_ready());
    assert!(row.branch.is_empty() && row.feature_head.is_none() && row.turns.is_empty());
    assert_eq!(
        spec_kit::decide(&mut row, Approve { revision: 3 }, &request).unwrap(),
        prompt
    );
    assert!(row.error.is_empty());
}

#[test]
fn selectable_questions_round_trip_and_block_approval() {
    use serde_json::json;
    let request = json!({"title":"Trace slow searches"});
    let mut kit = spec_kit::Dossier::new(request.clone(), "").unwrap();
    let question = json!({"question":"Which duration?", "options":["Lookup only","Include queue time"], "recommendFirst":true});
    let mut draft = json!({"research":"src/search.ts","spec":"FR-001 Trace","plan":"Measure elapsed time","questions":[]});
    for invalid in [
        json!([{"question":"Which?", "options":["a"," A "],"recommendFirst":false}]),
        json!([{"question":"Which?", "options":["a"],"recommendFirst":true}]),
        json!([{"question":" ", "options":["a","b"],"recommendFirst":false}]),
        json!([question, question]),
        json!([question, question, question, question]),
    ] {
        draft["questions"] = invalid;
        assert!(kit.record(&draft.to_string()).is_err());
    }
    draft["questions"] = json!([question]);
    kit.record(&draft.to_string()).unwrap();
    let stored = serde_json::to_value(&kit).unwrap();
    let revision = &stored["revisions"][0];
    assert_eq!(revision["documents"]["questions"], "Which duration?");
    assert_eq!(revision["clarifications"][0], question);
    let mut row = run("demo".into());
    row.spec_kit = Some(serde_json::from_value(stored).unwrap());
    row.stage = Stage::SpecReview;
    assert!(spec_kit::decide(
        &mut row,
        spec_kit::SpecDecision::Approve { revision: 1 },
        &request
    )
    .is_err());
    draft["questions"] = json!([]);
    kit.record(&draft.to_string()).unwrap();
    let ready = serde_json::to_value(kit).unwrap();
    assert_eq!(ready["revisions"][1]["documents"]["questions"], "");
    assert!(ready["revisions"][1].get("clarifications").is_none());
}

#[test]
fn old_factory_records_and_explicit_decisions() {
    let old = serde_json::to_value(run("demo".into())).unwrap();
    assert!(old.get("specKit").is_none());
    assert!(serde_json::from_value::<Run>(old)
        .unwrap()
        .spec_kit
        .is_none());
    for input in [
        r#"{"revision":1}"#,
        r#"{"action":"approve","revision":2,"feedback":"skip"}"#,
    ] {
        assert!(serde_json::from_str::<spec_kit::SpecDecision>(input).is_err());
    }
}

fn approved_documents() -> serde_json::Value {
    serde_json::json!({"spec":"FR-001 Output CSV", "plan":"Add an export function", "research":"hello",
        "tasks":"- [ ] T001 Export in hello for FR-001\n- [ ] T002 Test FR-001", "analysis":"Covered"})
}

#[test]
fn coding_hands_off_approved_execution_but_still_owns_test_authoring() {
    let (_tmp, path) = fixture();
    let mut docs = approved_documents();
    let author = "- [ ] T009 Add throwing-sink assertions in search.test.mjs for FR-001";
    let verify = "- [ ] T010 Verify `search.test.mjs` and the full discovered suite with `node --test`; confirm both throwing-sink cases satisfy SC-001 without real timing waits (FR-001).";
    let tagged = "- [ ] T011 [Testing] Run the selected tests for FR-002";
    let approved = format!("{author}\n{verify}\n{tagged}");
    docs["tasks"] = serde_json::json!(approved);
    let tasks = native::verification_tasks(&approved);
    assert_eq!(tasks.keys().collect::<Vec<_>>(), ["T010", "T011"]);
    let done = approved.replacen("[ ]", "[X]", 1);
    for invalid in [
        approved.clone(),
        done.replace(verify, ""),
        done.replace("T009 Add", "T009 [Testing] Run"),
        done.replace("node --test", "npm test"),
        format!("{done}\n{tagged}"),
    ] {
        let copy = git::Checkout::prepare(&path).unwrap();
        let kit = native::Implementation::stage(&copy.root, &docs).unwrap();
        fs::write(copy.root.join("specs/001-span/tasks.md"), invalid).unwrap();
        assert!(kit.finish(&copy.root).is_err());
    }
    let copy = git::Checkout::prepare(&path).unwrap();
    let kit = native::Implementation::stage(&copy.root, &docs).unwrap();
    fs::write(copy.root.join("specs/001-span/tasks.md"), done).unwrap();
    fs::write(
        copy.root.join("search.test.mjs"),
        "import test from 'node:test'\ntest('FR-001', () => {})\n",
    )
    .unwrap();
    assert_eq!(kit.finish(&copy.root).unwrap(), 3);
    let (patch, _) = copy.inspect().unwrap();
    assert!(patch.contains("search.test.mjs") && !patch.contains("tasks.md"));
    for mixed in [
        "Run node --test and fix failures",
        "Write tests and run npm test",
        "[Testing] Add regression coverage",
        "Verify the source paths for FR-001",
    ] {
        assert!(native::verification_tasks(&format!("- [ ] T001 {mixed}")).is_empty());
    }
}

#[tokio::test]
#[ignore = "requires the local Codex sandbox and npm"]
async fn independent_checks_use_separate_workspaces_and_publish_both_results() {
    let (tmp, path) = fixture();
    let root = tmp.path();
    fs::write(
        root.join("package.json"),
        r#"{"scripts":{"typecheck":"node check.cjs","build":"node check.cjs"}}"#,
    )
    .unwrap();
    fs::write(
        root.join("check.cjs"),
        r#"const fs = require('node:fs')
if (fs.readFileSync('hello','utf8') !== 'candidate') process.exit(2)
fs.writeFileSync('isolated','ok',{flag:'wx'})
setTimeout(()=>{},150)"#,
    )
    .unwrap();
    git(root, &["add", "."]);
    git(root, &["commit", "-qm", "Pair checks"]);
    let copy = git::Checkout::prepare(&path).unwrap();
    let signals = verification::Signals::read(&copy.root).unwrap();
    let mut row = run(path);
    row.base = copy.base.clone();
    row.check = Check::Auto;
    row.pin(&signals).unwrap();
    fs::write(copy.root.join("hello"), "candidate").unwrap();
    (row.patch, row.tree) = copy.inspect().unwrap();
    row.begin(agents::Role::Testing, "check");
    let (changes, mut rx) = watch::channel(None::<Run>);
    let (_stop, cancel) = watch::channel(false);
    let observed = async {
        while rx.changed().await.is_ok() {
            let update = rx.borrow_and_update();
            if update.as_ref().unwrap().checks.matches(": running").count() == 2 {
                return true;
            }
        }
        false
    };
    let work = async {
        let result = autonomous::run(
            &mut row,
            copy,
            &signals,
            &changes,
            &cancel,
            &Default::default(),
            None,
        )
        .await;
        drop(changes);
        result
    };
    let (result, parallel) = tokio::join!(work, observed);
    let (copy, _, failed) = result.unwrap_or_else(|e| panic!("{e} {}", row.checks));
    assert!(parallel && !failed);
    assert!(row.checks.contains("Typecheck: passed") && row.checks.contains("Build: passed"));
    assert!(!copy.root.join("isolated").exists() && !root.join("isolated").exists());
}

#[test]
#[ignore = "requires the local Codex sandbox and Node"]
fn testing_executes_the_handed_off_suite_on_the_staged_candidate() {
    use agents::Role;
    let (_tmp, path) = fixture();
    let copy = git::Checkout::prepare(&path).unwrap();
    let mut docs = approved_documents();
    let approved = "- [ ] T001 Write search.test.mjs for FR-001\n- [ ] T002 [Testing] Run node --test for FR-001";
    docs["tasks"] = serde_json::json!(approved);
    let kit = native::Implementation::stage(&copy.root, &docs).unwrap();
    fs::write(
        copy.root.join("specs/001-span/tasks.md"),
        approved.replacen("[ ]", "[X]", 1),
    )
    .unwrap();
    fs::write(copy.root.join("search.test.mjs"), "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport {readFileSync} from 'node:fs'\ntest('[FR-001] reads candidate', () => assert.equal(readFileSync('hello','utf8'), 'candidate'))\n").unwrap();
    fs::write(copy.root.join("hello"), "candidate").unwrap();
    kit.finish(&copy.root).unwrap();
    let mut row = run(path);
    (row.patch, row.tree) = copy.inspect().unwrap();
    row.check = Check::Node;
    row.begin(Role::Testing, "Verify T002");
    let mut logs = String::new();
    row.checks = copy
        .check(row.check, &watch::channel(false).1, &mut logs)
        .unwrap_or_else(|e| panic!("{e:?} {logs}"));
    assert!(row.checks.contains("[FR-001] reads candidate"));
    row.turns.last_mut().unwrap().automated = true;
    row.verify_tasks(&native::verification_tasks(approved))
        .unwrap();
    worker::finish_checks(&mut row, "T002").unwrap();
    let turn = row.turns.last().unwrap();
    assert!(
        turn.thread_id.is_none()
            && turn.output.contains("T002")
            && turn.output.contains("node --test passed")
    );
}

#[test]
fn verification_handoff_requires_current_matching_test_results() {
    use agents::Role;
    let tasks = native::verification_tasks("- [ ] T010 Run `node --test` for FR-001");
    assert_eq!(tasks.len(), 1);
    let mut row = run("fixture".into());
    row.begin(Role::Testing, "Verify T010");
    row.finish_turn("T010 passed");
    row.checks = "# pass 2\n# fail 0".into();
    assert!(row.verify_tasks(&tasks).is_err());
    row.check = Check::Npm;
    assert!(row.verify_tasks(&tasks).is_err());
    row.check = Check::Node;
    assert!(row.verify_tasks(&tasks).is_ok());
    for log in ["# pass 0\n# skipped 2", "# pass 1\n# fail 1", ""] {
        row.checks = log.into();
        assert!(row.verify_tasks(&tasks).is_err());
    }
    row.check = Check::Auto;
    row.tree = "candidate".into();
    let signals = verification::Signals::default();
    row.pin(&signals).unwrap();
    row.begin_checks(signals.plan(&[], &[])).unwrap();
    assert!(row.verify_tasks(&tasks).is_err());
    let evidence = row.turns.last_mut().unwrap().evidence.as_mut().unwrap();
    evidence
        .results
        .iter_mut()
        .find(|r| r.id == verification::Id::Node)
        .unwrap()
        .status = "passed".into();
    assert!(row.verify_tasks(&tasks).is_ok());
    row.tree = "repair".into();
    assert!(row.verify_tasks(&tasks).is_err());
}

#[test]
fn native_implementation_uses_real_prerequisites_and_restores_existing_files() {
    let (tmp, path) = fixture();
    let repo = tmp.path();
    for name in [
        ".agents/skills/speckit-implement",
        ".specify/memory",
        "specs/005-existing",
    ] {
        fs::create_dir_all(repo.join(name)).unwrap();
    }
    let originals = [
        (".agents/skills/speckit-implement/SKILL.md", "untrusted"),
        (".specify/memory/constitution.md", "Constitution"),
        (".specify/extensions.yml", "untrusted hooks"),
        (".specify/feature.json", "{}"),
        ("specs/005-existing/spec.md", "existing"),
    ];
    for (file, data) in originals {
        fs::write(repo.join(file), data).unwrap();
    }
    git(repo, &["add", "."]);
    git(repo, &["commit", "-qm", "Existing skill and project"]);
    let copy = git::Checkout::prepare(&path).unwrap();
    let root = &copy.root;
    let docs = approved_documents();
    let kit = native::Implementation::stage(root, &docs).unwrap();
    assert!(fs::read_to_string(&kit.skill)
        .unwrap()
        .contains("name: \"speckit-implement\""));
    assert!(!root.join(".specify/extensions.yml").exists());
    assert_eq!(
        fs::read_to_string(root.join(".specify/memory/constitution.md")).unwrap(),
        "Constitution"
    );
    let result = Command::new(root.join(".specify/scripts/bash/check-prerequisites.sh"))
        .args(["--json", "--require-tasks", "--include-tasks"])
        .env_clear()
        .env("PATH", "/usr/bin:/bin:/opt/homebrew/bin")
        .current_dir(root)
        .output()
        .unwrap();
    assert!(result.status.success());
    let info: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
    assert_eq!(
        info["FEATURE_DIR"],
        root.join("specs/001-span").to_str().unwrap()
    );
    fs::write(root.join("hello"), "new\n").unwrap();
    let tasks = root.join("specs/001-span/tasks.md");
    fs::write(tasks, docs["tasks"].as_str().unwrap().replace("[ ]", "[X]")).unwrap();
    assert_eq!(kit.finish(root).unwrap(), 2);
    for (file, data) in originals {
        assert_eq!(fs::read_to_string(repo.join(file)).unwrap(), data);
        assert_eq!(fs::read_to_string(root.join(file)).unwrap(), data);
    }
    let (diff, _) = copy.inspect().unwrap();
    assert_eq!(diff.matches("diff --git ").count(), 1);
    assert!(diff.contains("a/hello b/hello"));
}

#[test]
fn native_implementation_rejects_incomplete_substituted_and_linked_task_lists() {
    let (_tmp, path) = fixture();
    let docs = approved_documents();
    for update in [
        "- [X] T001 Export in hello for FR-001",
        "- [X] T001 Other\n- [X] T002 Test FR-001",
        "- [X] T001 Export in hello for FR-001\n- [ ] T002 Test FR-001",
        "symlink",
    ] {
        let copy = git::Checkout::prepare(&path).unwrap();
        let kit = native::Implementation::stage(&copy.root, &docs).unwrap();
        let file = copy.root.join("specs/001-span/tasks.md");
        if update == "symlink" {
            fs::remove_file(&file).unwrap();
            std::os::unix::fs::symlink(copy.root.join("hello"), file).unwrap();
        } else {
            fs::write(file, update).unwrap()
        }
        assert!(kit.finish(&copy.root).is_err())
    }
    let copy = git::Checkout::prepare(&path).unwrap();
    std::os::unix::fs::symlink(&path, copy.root.join("specs")).unwrap();
    assert!(native::Implementation::stage(&copy.root, &docs).is_err());
    assert!(!Path::new(&path).join("001-span").exists());
}

#[test]
fn repository_integrations_share_a_safe_graph_identity() {
    for remote in [
        "git@github.com:Demo/Widgets.git",
        "https://github.com/Demo/Widgets/",
        "ssh://git@github.com/Demo/Widgets",
    ] {
        assert_eq!(
            repositories::github_origin(remote).as_deref(),
            Some("demo/widgets")
        );
    }
    for remote in [
        "https://example.org/a/b",
        "https://user:token@github.com/a/b",
        "https://github.com/a/b?token=value",
        "https://github.com/a/b/other",
        "git@github.com:org/a\ngit@github.com:org/b",
    ] {
        assert!(repositories::github_origin(remote).is_none());
    }
    let (tmp, path) = fixture();
    git(
        tmp.path(),
        &["remote", "add", "origin", "git@github.com:Demo/Widgets.git"],
    );
    let origin = git::github_origin(&path).unwrap();
    let mut job = run(path.clone());
    job.github = Some(origin.clone());
    job.patch = "private code".into();
    let mut board: Board =
        serde_json::from_value(serde_json::json!({"repositories":[path],"runs":[]})).unwrap();
    board.origins.insert(path.clone(), origin);
    board.runs.push(job);
    let view = View {
        version: 3,
        board,
        available: vec![],
    };
    let list = view.repositories(false);
    assert_eq!(list["repositories"][0]["path"], path);
    assert!(list["repositories"][0].get("sessions").is_none());
    let graph = view.repositories(true);
    assert_eq!(graph["repositories"][0]["github"], "demo/widgets");
    assert_eq!(graph["repositories"][0]["sessions"][0]["task"], "test");
    assert!(!graph.to_string().contains(&path));
    assert!(!graph.to_string().contains("private code"));
    assert!(!graph.to_string().contains("git@"));
}

#[test]
fn protected_review_waits_before_starting_a_repair() {
    use agents::Role::{Coding, Review};
    use serde_json::json;
    let mut row = blocked_review(true);
    row.stage = Stage::Verifying;
    row.review_block = None;
    row.direct_description = Some("Release one seat".into());
    row.protected_paths.insert("seats.mjs".into());
    row.begin(Review, "Review again");
    for paths in [json!(["./seats.mjs"]), json!([]), json!(["../other"])] {
        let mut saved = row.clone();
        let response = json!({"verdict":"repair","requirement":"Release one seat","report":"Off by one.","repairPaths":paths});
        let err = repair::review(&mut saved, &response.to_string()).unwrap_err();
        assert!(err.contains("human input"));
        saved.stage = Stage::Failed;
        saved.stopped_at = Some(Stage::Verifying);
        let saved: Run = serde_json::from_value(json!(saved)).unwrap();
        assert!(saved.awaiting_input() && saved.can_continue(Coding, 1) && !saved.can_approve());
        assert_eq!(saved.repairs.len(), 1);
        assert!(repair::guard_paths(&saved, &["seats.mjs".into()]).is_err());
        if paths == json!(["./seats.mjs"]) {
            assert!(saved.turns.last().unwrap().output.contains("seats.mjs"));
        }
    }
    let other = json!({"verdict":"repair","requirement":"Release one seat","report":"Keep seats.mjs as is.","repairPaths":["other.mjs"]});
    assert!(repair::review(&mut row, &other.to_string())
        .unwrap()
        .is_some());
    assert!(row.review_block.is_none());
}

fn blocked_review(question: bool) -> Run {
    use agents::Role::{Coding, Review, Testing};
    let mut row = run(String::new());
    row.begin(Coding, "Initial request");
    row.turns[0].thread_id = Some("parent".into());
    row.finish_turn("Initial change");
    row.stage = Stage::Checking;
    repair::next(&mut row, "Fix the test".into()).unwrap();
    row.begin(Coding, "Repair");
    row.turns[1].thread_id = Some("child".into());
    row.finish_turn("Repaired");
    row.begin(Testing, "Check");
    row.turns[2].thread_id = Some("qa".into());
    row.finish_turn("Passed");
    row.stage = Stage::Verifying;
    row.base = "base".into();
    row.patch = "checked patch".into();
    row.tree = "checked tree".into();
    row.summary = "Repaired".into();
    row.checks = "Passed".into();
    row.begin(Review, "Review");
    row.turns[3].thread_id = Some("review".into());
    row.error = if question {
        row.finish_at(3, "Which label?");
        row.block_review(3);
        repair::INPUT
    } else {
        repair::review(&mut row, r#"{"verdict":"blocked","report":"Which label?"}"#).unwrap_err()
    }
    .into();
    row.stage = Stage::Failed;
    row.stopped_at = Some(Stage::Verifying);
    row
}

#[test]
fn explicit_review_decisions_survive_storage_and_resume_only_the_latest_coding_visit() {
    use agents::Role::{Coding, Testing};
    for question in [false, true] {
        let row = blocked_review(question);
        assert_eq!(row.review_block, Some(3));
        let mut legacy = row.clone();
        legacy.id = Uuid::new_v4().to_string();
        legacy.review_block = None;
        legacy.repair_paused = true;
        let mut board = Board {
            runs: vec![row, legacy],
            ..Default::default()
        };
        recover(&mut board);
        let saved = serde_json::to_value(knowledge_trace::storage(&board)).unwrap();
        let restored = serde_json::from_value::<knowledge_trace::Stored>(saved)
            .unwrap()
            .restore();
        assert!(Live::default().eviction(&restored).is_err());
        for mut row in restored.runs {
            assert_eq!(row.review_block, Some(3));
            assert_eq!(row.turns[3].output, "Which label?");
            assert!(!row.repair_paused);
            assert!(row.can_continue(Coding, 1));
            assert!(!row.can_continue(Coding, 0));
            assert!(!row.can_continue(Testing, 1));
            assert!(!row.can_approve());
            row.begin(Coding, "Why?");
            row.turns[4].discussion = true;
            row.finish_turn("The decision is yours.");
            assert_eq!(row.thread_id(Coding, 1), Some("child"));
            assert!(row.awaiting_input());
            row.stage = Stage::Review;
            assert!(!row.can_approve());
        }
    }
}

#[test]
fn blocked_review_discussions_obey_job_task_and_capacity_guards() {
    let row = blocked_review(true);
    let action = Action::Continue(
        row.id.clone(),
        serde_json::from_value(serde_json::json!({"attempt":1,"question":"Why?"})).unwrap(),
    );
    let mut live = Live::default();
    let mut board = Board {
        runs: vec![row],
        ..Default::default()
    };
    live.check(&board, &action).unwrap();
    let _job = live.start(&board.runs[0]);
    assert!(matches!(live.check(&board, &action), Err(Problem(409, _))));
    live.finish(&board.runs[0].id);
    board.runs.push(run(String::new()));
    let _sibling = live.start(&board.runs[1]);
    assert!(matches!(live.check(&board, &action), Err(Problem(409, _))));
    board.runs[1].task = "different".into();
    live.check(&board, &action).unwrap();
    board.run_limit = Limit::try_from(1).unwrap();
    assert!(matches!(live.check(&board, &action), Err(Problem(409, _))));
}

#[test]
fn review_recovery_rejects_incomplete_stale_and_unrelated_failures() {
    use agents::Role::Coding;
    let blocked = blocked_review(false);
    for stage in [Stage::Cancelled, Stage::Discarded, Stage::Verifying] {
        let mut row = blocked.clone();
        row.stage = stage;
        assert!(!row.can_continue(Coding, 1));
    }
    for missing in ["base", "patch", "tree", "checks"] {
        let mut saved = serde_json::to_value(&blocked).unwrap();
        saved[missing] = serde_json::json!(" ");
        let row: Run = serde_json::from_value(saved).unwrap();
        assert!(!row.can_continue(Coding, 1));
    }
    let mut row = blocked.clone();
    row.turns[1].thread_id = None;
    assert!(!row.can_continue(Coding, 1));
    row = blocked.clone();
    row.stopped_at = Some(Stage::Coding);
    assert!(!row.can_continue(Coding, 1));
    row = blocked.clone();
    row.review_block = None;
    row.turns[3].attempt = 0;
    row.recover_review_block();
    assert!(!row.awaiting_input());
    row.turns[3].attempt = 1;
    row.turns[3].elapsed_ms = None;
    row.recover_review_block();
    assert!(!row.awaiting_input());
    row.finish_pending(INTERRUPTED_DISCUSSION);
    row.recover_review_block();
    assert!(!row.awaiting_input());
    row.turns[3].output = "Review needs help".into();
    row.error = "Transport failed".into();
    row.recover_review_block();
    assert!(!row.can_continue(Coding, 1));
    row.stage = Stage::Verifying;
    assert!(repair::review(&mut row, r#"{"verdict":"blocked","report":" "}"#).is_err());
    assert_eq!(row.review_block, None);
}

#[tokio::test]
async fn failed_or_unchanged_handoffs_never_promote_the_blocked_candidate() {
    use agents::Role::Coding;
    let original = blocked_review(true);
    let mut row = original.clone();
    row.stage = Stage::Coding;
    row.stopped_at = None;
    row.error.clear();
    row.begin(Coding, "Change the label");
    assert!(worker::unchanged(&mut row).is_err());
    assert!(!row.can_approve());
    // A missing checkout fails before opening a writable session.
    let (_cancel, rx) = watch::channel(false);
    let (changes, _) = watch::channel(None);
    let prompt = serde_json::json!({"phase":"continue","question":"Change the label"});
    let row = worker::execute(row, Some(prompt), rx, &changes, None, None, None).await;
    assert!(row.can_continue(Coding, 1));
    assert!(!row.can_approve());
    assert_eq!(row.patch, original.patch);
    assert_eq!(row.tree, original.tree);
    assert_eq!(row.checks, original.checks);
    assert_eq!(row.summary, original.summary);
    assert_eq!(row.turns[3].output, "Which label?");
    assert!(row.turns[4].elapsed_ms.is_some());
}

#[test]
fn repair_budget_is_shared_and_the_review_decision_must_be_explicit() {
    let mut row = run("/tmp/synthetic".to_owned());
    row.spec_kit = Some(spec_kit::Dossier::new(serde_json::json!({"ticket":"test"}), "").unwrap());
    row.stage = Stage::Verifying;
    assert!(repair::review(&mut row, "looks good").is_err());
    assert!(repair::review(&mut row, r#"{"verdict":"blocked","report":"needs input"}"#).is_err());
    assert!(repair::review(
        &mut row,
        r#"{"verdict":"pass","report":"No repair needed"}"#
    )
    .unwrap()
    .is_none());
    let kit = row.spec_kit.as_mut().unwrap();
    kit.record(r#"{"research":"source","spec":"FR-001 Test a second value","plan":"Use node","questions":[]}"#).unwrap();
    kit.approved = Some(1);
    let reason = repair::review(
        &mut row,
        r#"{"verdict":"repair","requirement":"FR-001 Test a second value","report":"Missing requirement"}"#,
    )
    .unwrap()
    .unwrap();
    for n in 1..=3 {
        row.tree = format!("tree-{n}");
        row.checks = "prior check".into();
        let prompt = repair::next(&mut row, reason.clone()).unwrap();
        assert!(row.checks.is_empty());
        assert!(row.spec_kit.as_ref().unwrap().review.is_empty());
        assert_eq!(prompt["attempt"], n);
        assert_eq!(prompt["previous"].as_array().unwrap().len(), n - 1);
        row.stage = Stage::Checking;
    }
    let exhausted = repair::next(&mut row, "fourth".into()).unwrap_err();
    assert!(row.repair_paused);
    assert_eq!(row.repairs.len(), 3);
    row.stage = Stage::Failed;
    row.error = exhausted.into();
    row.repair_paused = false;
    let mut board = Board::default();
    board.runs.push(row);
    recover(&mut board);
    assert!(board.runs[0].repair_paused);
    assert!(board.runs[0].stage == Stage::Failed);
}

#[test]
fn repair_uses_pinned_ticket_and_explicit_coding_changes_across_reloads() {
    use agents::Role;
    use serde_json::json;
    let (_repo, path) = fixture();
    let mut row = run(path);
    row.direct_description = Some("Release one seat. Input is a non-negative integer.".into());
    row.begin(Role::Intake, "Release one seat");
    row.finish_turn("Subtract one and clamp at zero.");
    row.begin(Role::Coding, "Why Math.max?");
    row.turns.last_mut().unwrap().discussion = true;
    row.turns.last_mut().unwrap().user_message = true;
    row.finish_turn("To clamp the result.");
    row.begin(Role::Coding, "Use an early return for seats <= 0.");
    row.turns.last_mut().unwrap().user_message = true;
    row.record(json!({"userInput":"Keep the tests unchanged."}));
    row.finish_turn("Changed seats.mjs.");
    let copy = git::Checkout::prepare(&row.path).unwrap();
    let file = copy.root.join("seats.mjs");
    let original = "export const release = seats => Math.max(0, seats - 1)\n";
    fs::write(&file, original).unwrap();
    let (_, before) = copy.inspect().unwrap();
    fs::write(
        &file,
        "export function release(seats) { if (seats <= 0) return 0; return seats - 1 }\n",
    )
    .unwrap();
    (row.patch, row.tree) = copy.inspect().unwrap();
    row.protected_paths
        .extend(copy.changed_paths(&before).unwrap());
    let mut saved: Run = serde_json::from_value(json!(row)).unwrap();
    let scope = repair::scope(&saved);
    assert_eq!(
        scope["description"],
        "Release one seat. Input is a non-negative integer."
    );
    assert_eq!(
        scope["codingRequests"],
        json!([
            "Use an early return for seats <= 0.",
            "Keep the tests unchanged."
        ])
    );
    assert_eq!(scope["protectedPaths"], json!(["seats.mjs"]));
    let unsupported = r#"{"verdict":"repair","requirement":"Support fractional seats","report":"release(0.5) returns -0.5."}"#;
    assert!(repair::review(&mut saved, unsupported).is_err());
    assert!(saved.repair_paused && saved.repairs.is_empty());
    assert!(repair::testing(&mut saved, unsupported, false).is_err());
    // Even a real quotation cannot authorize reverting the user's file.
    fs::write(copy.root.join("hello"), "fixed\n").unwrap();
    copy.inspect().unwrap();
    repair::guard_paths(&saved, &copy.changed_paths(&saved.tree).unwrap()).unwrap();
    fs::write(&file, original).unwrap();
    copy.inspect().unwrap();
    assert_eq!(
        repair::guard_paths(&saved, &copy.changed_paths(&saved.tree).unwrap()),
        Err(repair::CONFLICT)
    );
    assert!(saved.patch.contains("if (seats <= 0)"));
}

#[test]
fn repairs_keep_source_edits_but_use_clean_checks_and_protect_tests() {
    let (_repo, path) = fixture();
    let copy = git::Checkout::prepare(&path).unwrap();
    fs::write(copy.root.join("hello"), "bad\n").unwrap();
    fs::write(copy.root.join("hello.test.mjs"), "check\n").unwrap();
    let (_, first) = copy.inspect().unwrap();
    let a = copy.snapshot().unwrap();
    fs::write(a.path().join("scratch"), "leftover").unwrap();
    fs::write(copy.root.join("hello"), "fixed\n").unwrap();
    copy.inspect().unwrap();
    git::Checkout::guard_repair(&copy.changed_paths(&first).unwrap(), true).unwrap();
    let b = copy.snapshot().unwrap();
    assert!(!b.path().join("scratch").exists());
    assert_eq!(
        fs::read_to_string(b.path().join("hello")).unwrap(),
        "fixed\n"
    );
    fs::remove_file(copy.root.join("hello.test.mjs")).unwrap();
    copy.inspect().unwrap();
    assert!(git::Checkout::guard_repair(&copy.changed_paths(&first).unwrap(), true).is_err());
    fs::write(copy.root.join("package.json"), "{}").unwrap();
    copy.inspect().unwrap();
    assert!(git::Checkout::guard_repair(&copy.changed_paths(&first).unwrap(), false).is_err());
}

#[test]
fn previews_are_scoped_to_each_turn_and_never_publish_control_json() {
    use agents::Role;
    use serde_json::json;
    let mut row = run(String::new());
    for role in [
        Role::Intake,
        Role::Coding,
        Role::Testing,
        Role::Review,
        Role::Delivery,
    ] {
        row.begin(role, "Demo");
        let i = row.turns.len() - 1;
        let text = if matches!(role, Role::Coding | Role::Intake) {
            "Small 🦀"
        } else {
            r#"{"verdict":"pass","report":"Small 🦀"#
        };
        row.preview_at(i, text);
        assert_eq!(row.turns[i].preview, "Small 🦀");
        assert!(row.turns[i].output.is_empty());
        for (s, t) in [("streaming", "Inspect"), ("complete", "Inspecting tests")] {
            assert!(row.record_at(i, json!({"commentary":{"id":"a","status":s,"text":t}})));
        }
        assert_eq!(row.turns[i].activity.len(), 1);
        assert_eq!(
            row.turns[i].activity[0]["commentary"]["text"],
            "Inspecting tests"
        );
        assert!(!row.record_at(i, json!({"intakeStep":"unknown"})));
        let marker = json!({"intakeStep":"speckit-analyze","taskCount":2,"draft":"private"});
        assert_eq!(row.record_at(i, marker), role == Role::Intake);
        if role == Role::Intake {
            assert_eq!(
                row.turns[i].activity.last().unwrap(),
                &json!({"intakeStep":"speckit-analyze","taskCount":2})
            );
        }
        row.finish_at(i, "Final");
        assert!(row.turns[i].preview.is_empty());
    }
    row.begin(Role::Testing, "Tests");
    row.record(json!({"tool":{"id":"job","name":"shell","status":"running"}}));
    for text in ["ok\n", "token=private", "more\n", "next"] {
        assert!(row.record(json!({"toolDelta":{"id":"job","text":text}})));
    }
    assert_eq!(
        row.turns.last().unwrap().activity[0]["tool"]["result"],
        "ok\n[sensitive line omitted]\nnext"
    );
    assert!(!row.record(json!({"toolDelta":{"id":"other","text":"elsewhere"}})));
}
#[test]
fn coding_file_summaries_survive_reloads_and_skip_parallel_test_plans() {
    use agents::Role;
    let mut row = run(String::new());
    row.begin(Role::Coding, "Implement");
    row.begin(Role::Testing, "Plan");
    row.turns[1].test_plan = true;
    row.record_coding_files(&["one".into(), "two".into(), "three".into(), "four".into()]);
    row.begin(Role::Coding, "Explain");
    row.turns[2].discussion = true;
    let saved: Run = serde_json::from_value(serde_json::to_value(row).unwrap()).unwrap();
    let turns = serde_json::to_value(saved.turns).unwrap();
    assert_eq!(
        turns[0]["changedFiles"],
        serde_json::json!({"count":4,"paths":["one","two","three"]})
    );
    assert!(turns[1].get("changedFiles").is_none());
    assert!(turns[2].get("changedFiles").is_none());
}

#[test]
fn parallel_activity_and_interruption_stay_with_their_turns() {
    use agents::Role;
    use serde_json::json;
    let mut row = run(String::new());
    row.begin(Role::Coding, "Implement");
    row.begin(Role::Testing, "Plan");
    row.turns[1].test_plan = true;
    for (index, name) in [(1, "read_file"), (0, "shell")] {
        assert!(row.record_at(
            index,
            json!({"tool": {"id":"same-id","name":name,"status":"running"}})
        ));
    }
    row.finish_at(1, "Plan for FR-001");
    assert!(!row.record_at(1, json!({"commentary":{"text":"late"}})));
    row.finish_pending("Cancelled");
    assert_eq!(row.turns[0].activity[0]["tool"]["name"], "shell");
    assert_eq!(row.turns[1].activity[0]["tool"]["name"], "read_file");
    assert_eq!(row.turns[0].output, "Cancelled");
    assert_eq!(row.turns[1].output, "Plan for FR-001");
    assert!(row
        .turns
        .iter()
        .all(|t| t.activity[0]["tool"]["status"] == "interrupted"));
    let saved = serde_json::to_value(&row).unwrap();
    assert!(saved["turns"][0].get("testPlan").is_none());
    assert_eq!(saved["turns"][1]["testPlan"], true);
}

#[test]
fn graph_exports_only_approved_requirement_ids_and_observed_factory_results() {
    use agents::Role;
    use serde_json::json;
    let mut row = run("/private/path".into());
    row.stage = Stage::SpecReview;
    let mut kit = spec_kit::Dossier::new(json!({"ticket":"test"}), "private intake").unwrap();
    let mut draft = json!({"research":"private research", "spec":"FR-999 first draft", "plan":"private plan", "questions":[]});
    kit.record(&draft.to_string()).unwrap();
    draft["spec"] = json!("FR-002 private FR-001 FR-0000 FR-002");
    kit.record(&draft.to_string()).unwrap();
    row.spec_kit = Some(kit);
    let graph = |run: &Run| {
        let view = View {
            board: Board {
                repositories: vec![run.path.clone()],
                runs: vec![run.clone()],
                ..Default::default()
            },
            version: 2,
            available: vec![],
        };
        let result = view.repositories(true);
        assert!(!result.to_string().contains("private"));
        result["repositories"][0]["sessions"].clone()
    };
    assert_eq!(graph(&row)[0]["requirements"], json!([]));
    row.spec_kit.as_mut().unwrap().approved = Some(2);
    row.stage = Stage::Coding;
    row.begin(Role::Testing, "private plan");
    row.turns[0].test_plan = true;
    row.finish_turn("private plan FR-002 FR-999");
    row.patch = "diff --git a/private b/private\n+private code".into();
    let session = &graph(&row)[0];
    assert_eq!(
        session["requirements"],
        json!([
            {"id":"FR-001","inTestPlan":false,"inReview":false},
            {"id":"FR-002","inTestPlan":true,"inReview":false}
        ])
    );
    assert_eq!(session["files"], 1);
    assert!(session.get("check").is_none());
    row.stage = Stage::Checking;
    row.begin(Role::Testing, "private test");
    row.checks = "private logs".into();
    assert_eq!(graph(&row)[0]["checksPassed"], false);
    repair::next(&mut row, "private feedback".into()).unwrap();
    row.begin(Role::Testing, "private test");
    row.checks = "private logs".into();
    row.stage = Stage::Verifying;
    row.begin(Role::Review, "private review");
    let session = &graph(&row)[0];
    assert_eq!(session["checksPassed"], true);
    assert_eq!(session["review"], "running");
    assert_eq!(session["repairs"], json!(["checking"]));
    row.stage = Stage::Review;
    row.spec_kit.as_mut().unwrap().review = "private review FR-001 FR-999".into();
    row.branch = format!("span/{}", row.id);
    assert!(graph(&row)[0].get("branch").is_none());
    row.stage = Stage::Approved;
    let approved = &graph(&row)[0];
    assert_eq!(approved["branch"], row.branch);
    assert_eq!(approved["review"], "passed");
    assert_eq!(approved["requirements"][0]["inReview"], true);
    assert_eq!(approved["requirements"][1]["inReview"], false);
    row.spec_kit.as_mut().unwrap().review.clear();
    row.stage = Stage::Checking;
    row.begin(Role::Testing, "private continuation");
    let new_patch = &graph(&row)[0];
    assert_eq!(new_patch["checksPassed"], false);
    assert!(new_patch.get("review").is_none());
    row.stage = Stage::Discarded;
    assert_eq!(graph(&row), json!([]));
}

#[test]
fn graph_reports_declarations_and_named_test_results_without_code_or_logs() {
    let patch = "diff --git a/private.ts b/private.ts\n-export function parseCsv(a) {\n+export function parseCsv(a,b) {\n+router.post('/files/:id', handler)\n+const Widget = () => null\n+const token = 'private'\ndiff --git a/private.test.ts b/private.test.ts\n+function excluded() {}";
    let found = signals::architecture(patch);
    assert_eq!(found.len(), 3);
    assert!(found
        .contains(&serde_json::json!({"name":"parseCsv","kind":"component","change":"edited"})));
    assert!(found
        .contains(&serde_json::json!({"name":"POST /files/:id","kind":"api","change":"added"})));
    assert!(!serde_json::to_string(&found).unwrap().contains("private"));
    let mut job = run("/tmp/test".into());
    job.check = Check::Node;
    job.checks="Git patch check and node --test passed.\nok 1 - [FR-001] works\nok 2 - [FR-002] skipped # SKIP\n# ok 3 - [FR-003] log\n✔ [FR-004] output\nnot ok 4 - [FR-005] failed\nok 5 - [FR-006] todo # TODO".into();
    assert_eq!(
        signals::passed(&job).into_iter().collect::<Vec<_>>(),
        ["FR-001", "FR-004"]
    );
    job.stage = Stage::Failed;
    assert!(signals::passed(&job).is_empty());
    job.stage = Stage::Approved;
    job.check = Check::Patch;
    assert!(signals::passed(&job).is_empty());
    assert_eq!(
        signals::repair_reason(Stage::Checking, "ERR_ASSERTION: private value"),
        "Assertion failure"
    );
}

#[tokio::test]
async fn two_jobs_keep_separate_streams_and_finish_in_either_order() {
    for first in [0, 1] {
        let factories = Factories::default();
        let factory = factories.get(Role::Contributor);
        let mut board = Board {
            run_limit: Limit::try_from(2).unwrap(),
            ..Default::default()
        };
        let mut signals = vec![];
        let mut streams = vec![];
        let launch = |task: &str| {
            Action::Start(
                Create {
                    task: task.into(),
                    path: "/demo".into(),
                    check: Check::Patch,
                    triage_chat: None,
                    factory_profile: None,
                    intake_selection: None,
                    spec_kit: false,
                    design_agreed: false,
                    intake: String::new(),
                },
                None,
            )
        };
        for task in ["alpha", "beta"] {
            let mut row = run("/demo".into());
            row.task = task.into();
            row.stage = Stage::Preparing;
            let mut live = factory.0.lock().await;
            live.check(&board, &launch(task)).unwrap();
            let (cancel, changes) = live.start(&row);
            board.runs.push(row.clone());
            live.recover(&mut board);
            assert!(matches!(
                live.check(&board, &launch(task)),
                Err(Problem(409, _))
            ));
            assert!(matches!(
                live.check(&board, &Action::Discard(row.id.clone())),
                Err(Problem(409, _))
            ));
            drop(live);
            streams.push(factory.events(&row.id).await.unwrap());
            signals.push(cancel);
            row.stage = Stage::Coding;
            row.begin(agents::Role::Coding, task);
            row.record(serde_json::json!({"userInput":task}));
            changes.send_replace(Some(row));
        }
        assert!(factories.get(Role::Manager).0.lock().await.jobs.is_empty());
        let mut live = factory.0.lock().await;
        live.check(&board, &launch("third")).unwrap();
        assert!(live.check(&board, &Action::Remove("/demo".into())).is_err());
        let mut latest = board.clone();
        live.overlay(&mut latest);
        for (row, stream) in latest.runs.iter().zip(&streams) {
            assert_eq!(row.stage, Stage::Coding);
            assert_eq!(stream.borrow().as_ref().unwrap().id, row.id);
            assert_eq!(row.turns[0].activity[0]["userInput"], row.task);
        }
        assert!(board
            .runs
            .iter()
            .all(|r| r.stage == Stage::Preparing && r.turns.is_empty()));
        let other = 1 - first;
        live.cancel(&latest.runs[first].id).unwrap();
        assert!(*signals[first].borrow());
        assert!(!*signals[other].borrow());
        let mut stopped = latest.runs[first].clone();
        stopped.stage = Stage::Cancelled;
        stopped.finish_pending("Cancelled");
        assert!(board.complete(stopped.clone(), false, None));
        live.finish(&stopped.id);
        assert!(streams[first].borrow().is_none());
        assert_eq!(
            streams[other].borrow().as_ref().unwrap().stage,
            Stage::Coding
        );
        live.check(&board, &launch("third")).unwrap();
        live.recover(&mut board);
        assert_eq!(board.runs[other].stage, Stage::Preparing);
        let mut done = latest.runs[other].clone();
        done.stage = Stage::Review;
        done.finish_pending("Checked");
        done.patch = done.task.clone();
        // A retry must use this newer snapshot, not the board captured at launch.
        board.runs.insert(0, run("/unrelated".into()));
        assert!(board.complete(done.clone(), false, None));
        live.finish(&done.id);
        assert_eq!(board.runs[0].path, "/unrelated");
        assert_eq!(board.runs[first + 1].stage, Stage::Cancelled);
        assert_eq!(board.runs[other + 1].patch, done.task);
        assert!(live.jobs.is_empty());
    }
}

#[test]
fn limits_are_strict_and_legacy_boards_have_four_slots() {
    let legacy = serde_json::from_value::<knowledge_trace::Stored>(
        serde_json::json!({"repositories":[], "runs":[]}),
    )
    .unwrap()
    .restore();
    for board in [legacy, Board::default()] {
        let view = serde_json::to_value(board).unwrap();
        assert_eq!(view["runLimit"], 4);
        assert_eq!(view["queue"], serde_json::json!([]));
    }
    for n in 1..=10 {
        let limit = serde_json::from_value::<Limit>(serde_json::json!(n)).unwrap();
        assert_eq!(usize::from(limit), n);
    }
    for invalid in serde_json::json!([0, 11, -1, 1.5, "4", null, true, [], {}])
        .as_array()
        .unwrap()
    {
        assert!(serde_json::from_value::<Limit>(invalid.clone()).is_err());
    }
}

// A synthetic registration for scheduling only. Never execute these jobs.
fn queued_board() -> (tempfile::TempDir, Board, Workspace) {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join(".git")).unwrap();
    let workspace = Workspace {
        items: (0..16)
            .map(|n| serde_json::json!({
                "kind":"issue", "id":n.to_string(), "title":format!("Task {n}"), "body":"original"
            }))
            .collect(),
        ..Default::default()
    };
    let board = Board {
        repositories: vec![dir.path().to_str().unwrap().to_owned()],
        run_limit: Limit::try_from(1).unwrap(),
        ..Default::default()
    };
    (dir, board, workspace)
}

fn submission(board: &Board, task: &str) -> Create {
    Create {
        task: task.into(),
        path: board.repositories[0].clone(),
        check: Check::Node,
        triage_chat: None,
        factory_profile: None,
        intake_selection: None,
        spec_kit: false,
        design_agreed: false,
        intake: String::new(),
    }
}

#[test]
fn fifo_limit_changes_and_waiting_cancellation_never_interrupt_or_overbook() {
    let (_dir, mut board, workspace) = queued_board();
    let mut live = Live::default();
    for n in 0..14 {
        let input = submission(&board, &n.to_string());
        live.check(
            &board,
            &Action::Start(submission(&board, &input.task), None),
        )
        .unwrap();
        board.enqueue(input, None, &workspace).unwrap();
        for (run, _, _) in live.fill(&mut board, &workspace, &[]) {
            live.start(&run);
        }
    }
    assert_eq!(live.jobs.len(), 1);
    assert_eq!(board.runs.len(), 1);
    assert_eq!(board.queue.len(), 13);
    let cancelled = board.queue[1].id.clone();
    assert!(live.cancel(&cancelled).is_err());
    board.cancel_waiting(&cancelled).unwrap();
    assert!(board.cancel_waiting(&cancelled).is_err());
    assert_eq!(live.jobs.len(), 1);
    for task in ["0", "1"] {
        assert!(live
            .check(&board, &Action::Start(submission(&board, task), None))
            .is_err());
    }
    board.run_limit = Limit::try_from(10).unwrap();
    let jobs = live.fill(&mut board, &workspace, &[]);
    assert_eq!(
        jobs.iter()
            .map(|(r, _, _)| r.task.as_str())
            .collect::<Vec<_>>(),
        ["1", "3", "4", "5", "6", "7", "8", "9", "10"]
    );
    for (run, _, _) in jobs {
        live.start(&run);
    }
    board.run_limit = Limit::try_from(1).unwrap();
    assert!(live.fill(&mut board, &workspace, &[]).is_empty());
    assert_eq!(live.jobs.len(), 10);
    for i in 0..10 {
        let row = &mut board.runs[i];
        assert!(!*live.jobs[&row.id].cancel.borrow());
        live.finish(&row.id);
        row.stage = Stage::Review;
        let jobs = live.fill(&mut board, &workspace, &[]);
        if i < 9 {
            assert!(jobs.is_empty());
        } else {
            assert_eq!(jobs.len(), 1);
            assert_eq!(jobs[0].0.task, "11");
        }
    }
    assert_eq!(board.queue.front().unwrap().task, "12");
}

#[test]
fn restart_revalidates_fifo_and_restores_the_submitted_spec_not_current_settings() {
    let (_dir, mut board, mut workspace) = queued_board();
    let mut interrupted = run(board.repositories[0].clone());
    interrupted.stage = Stage::Approving;
    board.runs.push(interrupted);
    let mut coding = run(board.repositories[0].clone());
    coding.stage = Stage::Coding;
    board.runs.push(coding);
    let chat = Uuid::new_v4().to_string();
    let role = agents::Role::Coding;
    board.profiles.entry(role).or_default().instructions = "Pinned".into();
    for task in ["0", "1", "2", "3", "4"] {
        let mut input = submission(&board, task);
        if task == "3" {
            input.spec_kit = true;
            input.triage_chat = Some(chat.clone());
            input.intake = "Keep the filters".into();
            input.design_agreed = true;
            input.check = Check::Npm;
        }
        if task == "2" {
            input.path = "/removed".into();
            board.repositories.push(input.path.clone());
        }
        board.enqueue(input, None, &workspace).unwrap();
    }
    let mut duplicate = submission(&board, "5");
    duplicate.spec_kit = true;
    duplicate.triage_chat = Some(chat.clone());
    assert!(board.enqueue(duplicate, None, &workspace).is_err());
    let id = board.queue[3].id.clone();
    board.repositories.pop();
    workspace.items[0]["status"] = serde_json::json!("Completed");
    workspace.items[1]["body"] = serde_json::json!("changed");
    board.profiles.clear();
    let saved = serde_json::to_value(knowledge_trace::storage(&board)).unwrap();
    let mut board = serde_json::from_value::<knowledge_trace::Stored>(saved)
        .unwrap()
        .restore();
    let live = Live::default();
    live.recover(&mut board);
    assert_eq!(board.runs[0].stage, Stage::Review);
    assert_eq!(board.runs[1].stage, Stage::Failed);
    assert!(live
        .check(&board, &Action::Approve(board.runs[0].id.clone(), None))
        .is_err());
    let jobs = live.fill(&mut board, &workspace, &[]);
    assert_eq!(jobs.len(), 1);
    let (run, prompt, source) = &jobs[0];
    assert_eq!(run.id, id);
    assert_eq!(run.triage_chat.as_ref(), Some(&chat));
    assert_eq!(run.profiles[&role].instructions, "Pinned");
    assert_eq!(run.stage, Stage::Planning);
    assert_eq!(run.check, Check::Npm);
    assert!(source.is_none());
    assert_eq!(
        prompt.as_ref().unwrap()["specKit"]["intake"],
        "Keep the filters"
    );
    assert_eq!(prompt.as_ref().unwrap()["specKit"]["designAgreed"], true);
    assert_eq!(prompt.as_ref().unwrap()["description"], "original");
    assert!(board.runs[1..4]
        .iter()
        .all(|r| r.stage == Stage::Failed && !r.error.is_empty() && r.turns.is_empty()));
    assert_eq!(board.queue[0].task, "4");
}

#[test]
fn replaced_queued_checkout_fails_without_taking_the_next_tasks_slot() {
    let (dir, mut board, workspace) = queued_board();
    let (original, path) = fixture();
    let (replacement, _) = fixture();
    let (_eligible, next_path) = fixture();
    git(
        original.path(),
        &["remote", "add", "origin", "git@github.com:demo/first.git"],
    );
    git(
        replacement.path(),
        &["remote", "add", "origin", "git@github.com:demo/other.git"],
    );
    board.repositories = vec![path.clone(), next_path.clone()];
    board.origins.insert(path.clone(), "demo/first".into());
    board
        .enqueue(submission(&board, "0"), None, &workspace)
        .unwrap();
    let mut next = submission(&board, "1");
    next.path = next_path.clone();
    board.enqueue(next, None, &workspace).unwrap();

    // Replace the whole checkout without changing the registration or queue.
    fs::rename(original.path(), dir.path().join("old")).unwrap();
    fs::rename(replacement.path(), original.path()).unwrap();
    assert_eq!(git::repository(&path).unwrap(), path);
    assert_eq!(git::github_origin(&path).as_deref(), Some("demo/other"));

    let jobs = Live::default().fill(&mut board, &workspace, &[]);
    assert_eq!(jobs.len(), 1);
    assert_eq!(jobs[0].0.task, "1");
    assert_eq!(jobs[0].0.path, next_path);
    assert!(board.queue.is_empty());
    let failed = board.runs.iter().find(|r| r.task == "0").unwrap();
    assert_eq!(failed.stage, Stage::Failed);
    assert!(failed.error.contains("checkout changed"));
    assert!(failed.turns.is_empty());
}

#[test]
fn replacing_a_separate_git_directory_skips_only_the_stale_submission() {
    let (dir, mut board, workspace) = queued_board();
    let (original, path) = fixture();
    let (replacement, _) = fixture();
    let (_eligible, next_path) = fixture();
    let pointer = original.path().join(".git");
    let metadata = dir.path().canonicalize().unwrap().join("metadata");
    fs::rename(&pointer, &metadata).unwrap();
    fs::write(&pointer, format!("gitdir: {}\n", metadata.display())).unwrap();
    assert_eq!(git::repository(&path).unwrap(), path);
    let identity = git::local_identity(&path).unwrap();
    board.repositories = vec![path.clone(), next_path.clone()];
    board
        .enqueue(submission(&board, "0"), None, &workspace)
        .unwrap();
    let mut next = submission(&board, "1");
    next.path = next_path.clone();
    board.enqueue(next, None, &workspace).unwrap();

    git(
        original.path(),
        &["commit", "--allow-empty", "-qm", "Advance"],
    );
    assert_eq!(git::local_identity(&path).unwrap(), identity);
    // The worktree and its pointer file remain completely untouched.
    fs::rename(&metadata, dir.path().join("old")).unwrap();
    fs::rename(replacement.path().join(".git"), &metadata).unwrap();
    assert_eq!(git::repository(&path).unwrap(), path);
    assert_ne!(git::local_identity(&path).unwrap(), identity);

    let jobs = Live::default().fill(&mut board, &workspace, &[]);
    assert_eq!(jobs.len(), 1);
    assert_eq!(jobs[0].0.task, "1");
    assert_eq!(jobs[0].0.path, next_path);
    assert!(board.queue.is_empty());
    let failed = board.runs.iter().find(|r| r.task == "0").unwrap();
    assert_eq!(failed.stage, Stage::Failed);
    assert!(failed.error.contains("checkout changed"));
    assert!(failed.turns.is_empty());
}

#[test]
fn alternate_checkout_does_not_consume_the_managed_reservation() {
    let (dir, mut board, workspace) = queued_board();
    let role = Role::Contributor;
    let source = Source::fixture("demo/widgets", role);
    let sources = std::slice::from_ref(&source);
    let live = Live::default();
    board
        .repositories
        .extend((1..30).map(|i| format!("/demo/{i}")));
    board.runs = (0..12).map(|_| run("/demo/1".into())).collect();
    let mut remote = submission(&board, "0");
    remote.path = "github:demo/widgets".into();
    board
        .enqueue(remote, Some(source.clone()), &workspace)
        .unwrap();
    board
        .enqueue(submission(&board, "1"), None, &workspace)
        .unwrap();
    assert!(live.fill(&mut board, &workspace, sources).is_empty());

    let (alternate, path) = fixture();
    git(
        alternate.path(),
        &["remote", "add", "origin", "git@github.com:demo/widgets.git"],
    );
    assert!(board.room_for(role, &path));
    board
        .origins
        .insert(path.clone(), git::github_origin(&path).unwrap());
    board.repositories.push(path.clone());
    assert!(board.has_checkout(&source.slug));
    assert_eq!(board.repositories.len(), 31);
    assert!(!board.room_for(role, "/unrelated"));
    board.runs[0].stage = Stage::Discarded;
    board.runs[1].stage = Stage::Discarded;

    // An older board may already have used the reserved slot. Do not even
    // materialize the remote in that case; the next local task can still run.
    let mut full = board.clone();
    full.repositories.push("/unrelated".into());
    let jobs = live.fill(&mut full, &workspace, sources);
    assert_eq!(jobs.len(), 1);
    assert_eq!(jobs[0].0.task, "1");
    assert!(jobs[0].2.is_none());
    assert_eq!(full.runs[1].stage, Stage::Failed);
    assert_eq!(full.repositories.len(), 32);

    let mut jobs = live.fill(&mut board, &workspace, sources);
    assert_eq!(jobs.len(), 1);
    let (mut promoted, _, remote) = jobs.pop().unwrap();
    assert_eq!(promoted.path, "github:demo/widgets");
    assert_eq!(remote.unwrap().slug, source.slug);
    assert!(!board.room_for(role, "/unrelated"));
    let managed = dir.path().join("managed").to_str().unwrap().to_owned();
    promoted.path = managed.clone();
    promoted.stage = Stage::Review;
    full.register_checkout(&promoted);
    assert_eq!(full.repositories.len(), 32);
    assert!(!full.repositories.contains(&managed));
    assert!(board.complete(promoted, true, None));
    assert_eq!(board.repositories.len(), 32);
    assert!(board.repositories.contains(&path));
    assert!(board.repositories.contains(&managed));
    let next = live.fill(&mut board, &workspace, sources);
    assert_eq!(next.len(), 1);
    assert_eq!(next[0].0.task, "1");
    assert!(board.queue.is_empty());
}

#[test]
fn protected_history_waits_for_a_review_and_reserves_each_freed_row_once() {
    let (_dir, mut board, workspace) = queued_board();
    let live = Live::default();
    board.run_limit = Limit::default();
    board.runs = (0..12).map(|_| run("/demo".into())).collect();
    for task in ["0", "1", "2"] {
        board
            .enqueue(submission(&board, task), None, &workspace)
            .unwrap();
    }
    assert!(live.fill(&mut board, &workspace, &[]).is_empty());
    assert_eq!(board.queue.len(), 3);
    live.check(&board, &Action::Approve(board.runs[0].id.clone(), None))
        .unwrap();
    board.runs[0].stage = Stage::Approved;
    board.runs[11].stage = Stage::Discarded;
    let jobs = live.fill(&mut board, &workspace, &[]);
    assert_eq!(jobs.len(), 2);
    assert_eq!(jobs[0].0.task, "0");
    assert_eq!(jobs[1].0.task, "1");
    assert_eq!(jobs[0].1.as_ref().unwrap()["description"], "original");
    assert_eq!(board.runs.len(), 12);
    assert_eq!(board.queue[0].task, "2");
    assert_eq!(board.runs[1].id, jobs[0].0.id);
    assert!(board.runs[2..].iter().all(|r| r.stage == Stage::Review));
}

#[test]
fn history_pressure_and_reload_protect_live_discussions_and_pending_reviews() {
    let mut board = Board::default();
    for _ in 0..12 {
        board.runs.push(run("/demo".into()));
    }
    board.runs[9].stage = Stage::SpecReview;
    board.runs[10].stage = Stage::Preparing;
    let row = &mut board.runs[11];
    row.stage = Stage::Failed;
    row.patch = "saved".into();
    row.begin(agents::Role::Testing, "Check again");
    row.turns[0].discussion = true;
    let mut live = Live::default();
    let _discussion = live.start(row);
    let _coding = live.start(&board.runs[10]);
    let saved = serde_json::to_value(knowledge_trace::storage(&board)).unwrap();
    let mut reloaded = serde_json::from_value::<knowledge_trace::Stored>(saved)
        .unwrap()
        .restore();
    live.recover(&mut reloaded);
    assert!(reloaded.runs[11].turns[0].elapsed_ms.is_none());
    assert_eq!(reloaded.runs[10].stage, Stage::Preparing);
    assert!(live.eviction(&reloaded).is_err());
    reloaded.runs[2].stage = Stage::Approved;
    assert_eq!(live.eviction(&reloaded).unwrap(), 2);
    recover(&mut reloaded);
    assert!(reloaded.runs[11].turns[0].elapsed_ms.is_some());
    assert_eq!(reloaded.runs[11].patch, "saved");
    assert_eq!(reloaded.runs[10].stage, Stage::Failed);
    assert_eq!(reloaded.runs[9].stage, Stage::SpecReview);
}

#[test]
fn simultaneous_same_repo_candidates_create_only_their_own_branches() {
    let (temp, path) = fixture();
    let repo = temp.path();
    let head = git(repo, &["rev-parse", "HEAD"]);
    let index = git(repo, &["write-tree"]);
    fs::write(repo.join("hello"), "local edits").unwrap();
    let barrier = std::sync::Barrier::new(2);
    std::thread::scope(|scope| {
        let jobs = ["alpha", "beta"].map(|task| {
            let path = path.clone();
            let barrier = &barrier;
            scope.spawn(move || {
                let copy = git::Checkout::prepare(&path).unwrap();
                let mut row = run(path);
                row.task = task.into();
                row.base = copy.base.clone();
                fs::write(copy.root.join("hello"), format!("{task}\n")).unwrap();
                barrier.wait();
                (row.patch, row.tree) = copy.inspect().unwrap();
                let (name, commit) = git::approve(&row).unwrap();
                assert_eq!(name, format!("span/{}", row.id));
                (name, commit, task)
            })
        });
        for job in jobs {
            let (name, commit, task) = job.join().unwrap();
            assert_eq!(git(repo, &["rev-parse", &name]), commit);
            assert_eq!(git(repo, &["show", &format!("{name}:hello")]), task);
        }
    });
    assert_eq!(git(repo, &["rev-parse", "HEAD"]), head);
    assert_eq!(git(repo, &["write-tree"]), index);
    assert_eq!(
        fs::read_to_string(repo.join("hello")).unwrap(),
        "local edits"
    );
}

#[test]
fn worker_names_use_only_a_safe_bounded_title_role_and_repair() {
    use agents::Role::*;
    let mut row = run("/private/checkout".into());
    row.title = "  Profile \n\t page  ".into();
    assert_eq!(
        row.worker_name(Coding, 0),
        "Factory · Profile page · Coding"
    );
    assert_eq!(
        row.worker_name(Review, 2),
        "Factory · Profile page · Review · Repair 2"
    );
    row.title = "設定🌱".repeat(60);
    let name = row.worker_name(Testing, 1);
    assert!(name.starts_with("Factory · 設定🌱"));
    assert!(name.ends_with("… · Testing · Repair 1"));
    assert!(name.chars().count() <= 80);
    for unsafe_title in [
        "",
        r#"{"ticket":"private"}"#,
        "['prompt']",
        "Open /private/work",
        r"C:\Users\example",
        "Read .env",
        "token=hidden",
        "Bearer\nhidden",
        "ghp_example",
        "sk-proj-example",
        "prefix\u{202e}spoof",
    ] {
        row.title = unsafe_title.into();
        assert_eq!(row.worker_name(Intake, 0), "Factory · Task · Intake");
    }
    row.title = format!("{} secret=hidden", "Visible ".repeat(15));
    assert_eq!(row.worker_name(Delivery, 0), "Factory · Task · Delivery");
}

#[test]
fn archive_only_verified_exclusive_workers_after_delivery_or_discard() {
    use agents::Role::*;
    let mut row = run(String::new());
    for (role, attempt, id) in [
        (Intake, 0, "intake"),
        (Coding, 0, "original"),
        (Coding, 1, "repair"),
        (Testing, 1, "testing"),
        (Testing, 1, "testing"),
        (Review, 1, "review"),
        (Delivery, 1, "delivery"),
        (Coding, 2, "shared"),
        (Review, 2, "in-use"),
        (Intake, 0, "invalid/path"),
        (Intake, 0, "legacy"),
    ] {
        row.begin(role, "request");
        let turn = row.turns.last_mut().unwrap();
        turn.attempt = attempt;
        turn.thread_id = Some(id.into());
        turn.verified_worker = id != "legacy";
        row.finish_turn("report");
    }
    let mut sibling = run(String::new());
    sibling.begin(Coding, "other");
    sibling.turns[0].thread_id = Some("shared".into());
    let board = Board {
        runs: vec![sibling.clone()],
        ..Default::default()
    };
    let mut live = Live::default();
    sibling.turns[0].thread_id = Some("in-use".into());
    let _job = live.start(&sibling);
    for stage in [
        Stage::SpecReview,
        Stage::Review,
        Stage::Failed,
        Stage::Cancelled,
        Stage::Checking,
        Stage::Approving,
        Stage::Approved, // no delivered commit
    ] {
        row.stage = stage;
        assert!(live.archive_candidates(&board, &row).is_empty());
    }
    row.commit = Some("delivered".into());
    let saved: Run = serde_json::from_value(serde_json::to_value(&row).unwrap()).unwrap();
    let expected = [
        "intake", "original", "repair", "testing", "review", "delivery",
    ]
    .map(String::from)
    .into_iter()
    .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(live.archive_candidates(&board, &saved), expected);
    row.stage = Stage::Discarded;
    row.commit = None;
    let _job = live.start(&row);
    assert!(live.archive_candidates(&board, &row).is_empty());
    live.finish(&row.id);
    let captured = live.archive_candidates(&board, &row);
    row.turns.clear();
    assert_eq!(captured, expected);
}

#[test]
fn autonomous_snapshots_exclude_ignored_artifacts_and_compare_repairs_to_the_base() {
    let (_repo, path) = fixture();
    let copy = git::Checkout::prepare(&path).unwrap();
    fs::write(copy.root.join(".gitignore"), "dist/\n").unwrap();
    fs::write(copy.root.join("page.css"), "a {}\n").unwrap();
    fs::create_dir(copy.root.join("dist")).unwrap();
    fs::write(copy.root.join("dist/index.html"), "ignored").unwrap();
    let (_, first) = copy.inspect().unwrap();
    let initial = copy.workspace().unwrap();
    let root = initial.path().join("source");
    assert!(!root.join("dist").exists());
    fs::write(root.join("page.css"), "scratch").unwrap();
    fs::write(copy.root.join("hello"), "repair\n").unwrap();
    copy.inspect().unwrap();
    assert_eq!(copy.changed_paths(&first).unwrap(), ["hello"]);
    let next = copy.workspace().unwrap();
    let root = next.path().join("source");
    assert_eq!(fs::read(root.join("page.css")).unwrap(), b"a {}\n");
    let signals = verification::Signals::read(&root).unwrap();
    let plan = signals.plan(&copy.changed_paths(&copy.base).unwrap(), &[]);
    assert!(plan
        .iter()
        .any(|p| p.id == verification::Id::Browser && p.required));
}

#[test]
fn agreement_prepares_reviewable_tasks_in_one_turn_without_authorizing_implementation() {
    use serde_json::json;
    let request = json!({"title":"Trace search"});
    let mut kit = spec_kit::Dossier::new(request.clone(), "Use a callback").unwrap();
    let mut answer = json!({"spec":"FR-001 No query text","research":"Search","plan":"Trace elapsed time","tasks":"- [ ] T001 Test FR-001 in search.test.mjs","analysis":"Covered","questions":[],"explanation":"Review the tracing tests."});
    assert!(kit.record_reply(&answer.to_string()).is_err());
    kit.design_agreed = true;
    assert_eq!(kit.proposal(Check::Node)["specKit"]["designAgreed"], true);

    let mut invalid = answer.clone();
    invalid["tasks"] = json!("FR-001\n- [ ] T001 Do something");
    assert!(kit.record_reply(&invalid.to_string()).is_err());
    assert_eq!(kit.discussion_state()["revision"], 0);
    assert_eq!(
        kit.record_reply(&answer.to_string()).unwrap(),
        "Review the tracing tests."
    );
    assert!(kit.tasks_ready());
    assert_eq!(kit.discussion_state()["revision"], 1);
    assert!(!kit.design_agreed);
    assert!(kit.handoff(Check::Node).is_err());
    let mut row = run("demo".into());
    row.stage = Stage::SpecReview;
    row.spec_kit = Some(kit);
    let revision=serde_json::from_value(json!({"action":"revise","revision":1,"feedback":"Agreed with the shorter threshold","designAgreed":true})).unwrap();
    let prompt = spec_kit::decide(&mut row, revision, &request).unwrap();
    assert_eq!(prompt["specKit"]["designAgreed"], true);
    let kit = row.spec_kit.as_mut().unwrap();
    answer["questions"] = json!([{"question":"Which threshold?","options":["100 ms","250 ms"],"recommendFirst":false}]);
    assert!(kit.record_reply(&answer.to_string()).is_err());
    answer["tasks"] = json!("");
    answer["analysis"] = json!("");
    assert!(kit.record_reply(&answer.to_string()).is_ok());
    assert!(!kit.tasks_ready());
    assert!(!kit.design_agreed);
    assert!(kit.approved.is_none());
    row.stage = Stage::SpecReview;
    assert!(spec_kit::decide(
        &mut row,
        spec_kit::SpecDecision::Tasks { revision: 2 },
        &request
    )
    .is_err());
    let decision=serde_json::from_value(json!({"action":"revise","revision":2,"feedback":"100 ms. That works for the whole design."})).unwrap();
    let prompt = spec_kit::decide(&mut row, decision, &request).unwrap();
    assert!(prompt["specKit"].get("designAgreed").is_none());
}

#[test]
fn coding_worktree_is_private_and_review_reuses_only_the_checked_commit() {
    let (tmp, path) = fixture();
    let repo = tmp.path();
    let original = git(repo, &["branch", "--show-current"]);
    fs::write(repo.join("hello"), "staged\n").unwrap();
    git(repo, &["add", "hello"]);
    let index = git(repo, &["write-tree"]);
    fs::write(repo.join("hello"), "draft\n").unwrap();
    let mut row = run(path);
    let mut copy = git::Checkout::prepare(&row.path).unwrap();
    row.base = copy.base.clone();
    assert_eq!(git(repo, &["branch", "--list", "span/*"]), "");
    row.base_branch = copy.link(&row).unwrap();
    assert_eq!(row.base_branch.as_ref(), Some(&original));
    row.branch = format!("span/{}", row.id);
    row.feature_head = Some(row.base.clone());
    assert_eq!(git(&copy.root, &["branch", "--show-current"]), row.branch);
    assert_eq!(git(&copy.root, &["status", "--porcelain"]), "");
    assert_eq!(
        fs::read_to_string(copy.root.join("hello")).unwrap(),
        "original\n"
    );
    assert!(git::Checkout::prepare(&row.path)
        .unwrap()
        .link(&row)
        .is_err());
    fs::write(copy.root.join("hello"), "candidate\n").unwrap();
    (row.patch, row.tree) = copy.inspect().unwrap();
    assert!(!copy.snapshot().unwrap().path().join(".git").exists());
    copy.release_for_review();
    assert_eq!(copy.changed_paths(&copy.base).unwrap(), ["hello"]);
    assert_eq!(
        fs::read_to_string(copy.snapshot().unwrap().path().join("hello")).unwrap(),
        "candidate\n"
    );
    copy.link(&row).unwrap();
    assert_eq!(
        fs::read_to_string(copy.root.join("hello")).unwrap(),
        "candidate\n"
    );
    drop(copy);
    assert_eq!(
        git(repo, &["worktree", "list", "--porcelain"])
            .matches("worktree ")
            .count(),
        1
    );
    row.feature_head = Some(git::checkpoint(&row).unwrap());
    let checked = row.feature_head.clone().unwrap();
    assert_eq!(
        git(repo, &["rev-parse", &format!("{}^{{tree}}", row.branch)]),
        row.tree
    );
    assert_eq!(git::approve(&row).unwrap().1, checked);
    assert_eq!(git(repo, &["branch", "--show-current"]), original);
    assert_eq!(git(repo, &["write-tree"]), index);
    assert_eq!(fs::read_to_string(repo.join("hello")).unwrap(), "draft\n");
    let mut resumed = git::Checkout::prepare(&row.path).unwrap();
    resumed.restore(&row.patch, &row.tree).unwrap();
    resumed.link(&row).unwrap();
    assert_eq!(git(&resumed.root, &["rev-parse", "HEAD"]), checked);
    assert_eq!(git(&resumed.root, &["status", "--porcelain"]), "");
    assert!(git::cleanup(&row).is_err());
    fs::write(resumed.root.join("hello"), "revised\n").unwrap();
    (row.patch, row.tree) = resumed.inspect().unwrap();
    drop(resumed);
    assert!(git::approve(&row).is_err());
    row.feature_head = Some(git::checkpoint(&row).unwrap());
    assert_ne!(row.feature_head.as_ref(), Some(&checked));
    git(repo, &["branch", "-f", &row.branch, &checked]);
    assert!(git::approve(&row).is_err());
    assert!(git::checkpoint(&row).is_err());
    assert!(git::cleanup(&row).is_err());
    assert_eq!(git(repo, &["rev-parse", &row.branch]), checked);
}

#[test]
fn discard_releases_only_the_factory_branch_and_preserves_collisions() {
    let (tmp, path) = fixture();
    let mut row = run(path);
    let mut copy = git::Checkout::prepare(&row.path).unwrap();
    row.base = copy.base.clone();
    let branch = format!("span/{}", row.id);
    git(tmp.path(), &["branch", &branch]);
    assert!(copy.link(&row).is_err());
    assert_eq!(git(tmp.path(), &["rev-parse", &branch]), row.base);
    git(tmp.path(), &["branch", "-d", &branch]);
    copy.link(&row).unwrap();
    row.branch = branch;
    row.feature_head = Some(row.base.clone());
    drop(copy);
    git::cleanup(&row).unwrap();
    assert_eq!(git(tmp.path(), &["branch", "--list", "span/*"]), "");
}

#[test]
fn factory_preferences_and_invocation_signals() {
    use agents::Role::*;
    let mut row = run(String::new());
    let mut legacy = agents::Profile {
        model: "astra".into(),
        ..Default::default()
    };
    assert_eq!(effort::target(&row, Coding, &legacy), None);
    row.profiles.insert(Coding, legacy.clone());
    row.profiles = agents::new_profiles(&row.profiles);
    for (role, expected) in [
        (Intake, "medium"),
        (Coding, "high"),
        (Testing, "low"),
        (Review, "high"),
        (Delivery, "low"),
    ] {
        let profile = &row.profiles[&role];
        assert_eq!(profile.effort, "auto");
        assert_eq!(profile.options().effort, None);
        assert_eq!(effort::target(&row, role, profile), Some(expected));
    }
    assert_eq!(row.profiles[&Coding].model, "astra");
    row.begin(Coding, "implementation");
    row.finish_pending("done");
    for _ in 0..2 {
        row.repairs.push(repair::Attempt {
            from: Stage::Verifying,
            feedback: "failed".into(),
            summary: String::new(),
            tree: String::new(),
        });
        assert_eq!(
            effort::target(&row, Coding, &row.profiles[&Coding]),
            Some("high")
        );
    }
    row.stage = Stage::Failed;
    assert_eq!(
        effort::target(&row, Testing, &row.profiles[&Testing]),
        Some("high")
    );
    legacy.select(None, Some("low".into())).unwrap();
    assert_eq!(effort::target(&row, Coding, &legacy), None);
    assert_eq!(legacy.options().effort.as_deref(), Some("low"));
    legacy.select(None, Some(String::new())).unwrap();
    assert_eq!(legacy.options().effort, None);
    row.profiles.insert(Coding, legacy);
    assert_eq!(
        agents::new_profiles(&row.profiles)[&Coding].effort,
        "default"
    );
}

#[test]
fn invocation_evidence_survives_shared_visits_interruption_and_reload() {
    use agents::Role::*;
    let mut row = run(String::new());
    row.begin(Coding, "discussion and implementation");
    row.begin(Testing, "planning");
    let snapshot = row.clone();
    let mut code = snapshot.usage.track(Coding, Some(0));
    let mut plan = snapshot.usage.track(Testing, Some(1));
    code.start("c", "one", Some("medium"), Some(0));
    code.update(80);
    code.update(100);
    code.update(100);
    code.complete();
    plan.start("t", "one", Some("low"), Some(0));
    plan.update(20);
    let baseline = code.previous("c", "one");
    assert_eq!(baseline, Some(100));
    code.start("c", "two", Some("medium"), baseline);
    code.update(140);
    row.finish_pending("interrupted");
    let saved: Run = serde_json::from_value(serde_json::to_value(row).unwrap()).unwrap();
    let usage = serde_json::to_value(&saved.usage).unwrap();
    assert_eq!(usage[0]["tokens"], 100);
    assert_eq!(usage[1]["tokens"], 20);
    assert_eq!(usage[2]["tokens"], 40);
    assert_eq!(usage[2]["effort"], "medium");
    assert_eq!(code.previous("c", "two"), None);
    assert_eq!(code.previous("other", "one"), None);
    let mut direct = saved.usage.track(Intake, None);
    direct.start("d", "one", None, None);
    direct.update(900);
    direct.complete();
    direct.start("d", "two", None, Some(900));
    direct.update(900);
    direct.start("d", "three", None, Some(900));
    direct.update(800);
    direct.update(980);
    let replay = serde_json::to_value(&saved.usage).unwrap();
    assert!(replay[3]["tokens"].is_null());
    assert_eq!(replay[4]["tokens"], 0);
    assert!(replay[5]["tokens"].is_null());
    assert_eq!(saved.turns.len(), 2);
}

#[test]
fn saved_followup_inherits_auto_and_accepts_stage_overrides_without_mutating_astra() {
    use agents::Role::Testing;
    let mut row = run(String::new());
    row.stage = Stage::Failed;
    row.profiles = agents::new_profiles(&row.profiles);
    row.profiles.get_mut(&Testing).unwrap().model = "astra".into();
    row.begin(Testing, "checks");
    row.turns[0].thread_id = Some("test-thread".into());
    row.finish_turn("failed");
    let view = View {
        available: vec![],
        version: 1,
        board: Board {
            runs: vec![row],
            ..Default::default()
        },
    };
    let row = &view.board.runs[0];
    for (choice, adaptive, manual) in [
        (None, Some("high"), None),
        (Some("auto"), Some("high"), None),
        (Some("low"), None, Some("low")),
        (Some(""), None, None),
    ] {
        let question = serde_json::json!({
            "role":"testing", "attempt":0, "question":"Why?", "history":[], "effort":choice
        });
        let job = view
            .followup(&row.id, serde_json::from_value(question).unwrap())
            .unwrap();
        assert_eq!(job.turn.options.model.as_deref(), Some("astra"));
        assert_eq!(job.turn.options.effort.as_deref(), manual);
        assert_eq!(job.turn.tools.adaptive, adaptive);
    }
    assert_eq!(row.profiles[&Testing].effort, "auto");
    assert_eq!(row.turns.len(), 1);
}

#[test]
fn discussion_checkpoint_merges_with_worker_and_replays_once() {
    use agents::Role::*;
    let worker = run(String::new());
    let stored: Run = serde_json::from_value(serde_json::to_value(&worker).unwrap()).unwrap();
    let mut direct = stored.usage.track(Review, None);
    direct.start("r", "ask", Some("high"), Some(0));
    direct.update(9);
    direct.complete();
    let mut coding = worker.usage.track(Coding, Some(0));
    coding.start("c", "edit", Some("medium"), Some(0));
    coding.update(30);
    let mut board = Board {
        runs: vec![stored],
        ..Default::default()
    };
    assert!(board.complete(worker.clone(), false, None));
    assert!(board.complete(worker, false, None));
    let usage = serde_json::to_value(&board.runs[0].usage).unwrap();
    assert_eq!(usage.as_array().unwrap().len(), 2);
    assert_eq!(usage[0]["tokens"], 30);
    assert_eq!(usage[1]["tokens"], 9);
    assert!(!usage[0]["complete"].as_bool().unwrap());
    assert!(usage[1]["visit"].is_null());
}

#[test]
fn current_check_failure_escalates_only_adaptive_testing() {
    use agents::Role::{Coding, Testing};
    assert_eq!(effort::diagnosing(Some("low"), Testing, true), Some("high"));
    assert_eq!(effort::diagnosing(Some("low"), Testing, false), Some("low"));
    assert_eq!(effort::diagnosing(None, Testing, true), None);
    assert_eq!(
        effort::diagnosing(Some("medium"), Coding, true),
        Some("medium")
    );
}

#[test]
fn explicit_default_and_legacy_absence_survive_profile_reload() {
    use agents::Role::{Intake, Testing};
    let profile: agents::Profiles = serde_json::from_value(serde_json::json!({
        "intake": {"model":"astra", "effort":""},
        "testing": {"model":"astra"}
    }))
    .unwrap();
    let saved = serde_json::to_string(&profile).unwrap();
    let restored: agents::Profiles = serde_json::from_str(&saved).unwrap();
    assert!(restored[&Testing].effort.is_empty());
    let fresh = agents::new_profiles(&restored);
    assert_eq!(fresh[&Intake].effort, "default");
    assert_eq!(fresh[&Testing].effort, "auto");
    assert_eq!(fresh[&Intake].options().model.as_deref(), Some("astra"));
    assert_eq!(fresh[&Intake].options().effort, None);
}

#[test]
fn intake_discussions_keep_saved_preferences_and_explicit_defaults() {
    use agents::Role::Intake;
    let mut row = run(String::new());
    row.triage_chat = Some("origin".into());
    let mut view = View {
        version: 1,
        available: vec![],
        board: Board {
            runs: vec![row],
            ..Default::default()
        },
    };
    for (saved, level) in [
        ("auto", Some("auto")),
        ("default", None),
        ("low", Some("low")),
        ("", None),
    ] {
        let profile = view.board.runs[0].profiles.entry(Intake).or_default();
        profile.model = "astra".into();
        profile.effort = saved.into();
        let selection = view
            .intake_selection(None, "origin", None, None, None)
            .unwrap();
        assert_eq!(selection.0.as_deref(), Some("astra"));
        assert_eq!(selection.1.as_deref(), level);
        let explicit = view
            .intake_selection(
                None,
                "origin",
                Some(String::new()),
                Some(String::new()),
                None,
            )
            .unwrap();
        assert_eq!(explicit, (None, None));
        assert_eq!(view.board.runs[0].profiles[&Intake].effort, saved);
    }
}

#[test]
fn intake_receipts_survive_queue_reload_promotion_and_late_replay() {
    use agents::Role::Intake;
    let (_dir, mut board, workspace) = queued_board();
    let chat = Uuid::new_v4().to_string();
    let mut input = submission(&board, "0");
    input.spec_kit = true;
    input.triage_chat = Some(chat.clone());
    input.intake = "Plan the change".into();
    board.enqueue(input, None, &workspace).unwrap();
    let (id, queued, _) = board.discussion_owner(None, Some(&chat)).unwrap();
    let id = id.to_owned();
    let first = usage::Ledger::default();
    let mut tracker = first.track(Intake, None);
    tracker.start("thread", "first", Some("medium"), Some(0));
    tracker.update(100);
    tracker.complete();
    queued.merge_discussions(&first);
    let saved = serde_json::to_value(knowledge_trace::storage(&board)).unwrap();
    let mut board = serde_json::from_value::<knowledge_trace::Stored>(saved)
        .unwrap()
        .restore();
    let (_, pending, _) = board.discussion_owner(Some(&id), Some(&chat)).unwrap();
    let baseline = pending.track(Intake, None).previous("thread", "first");
    assert_eq!(baseline, Some(100));
    let late = usage::Ledger::default();
    let mut next = late.track(Intake, None);
    next.start("thread", "second", Some("high"), baseline);
    next.update(140);
    next.complete();
    let jobs = Live::default().fill(&mut board, &workspace, &[]);
    assert_eq!(jobs.len(), 1);
    let (_, promoted, _) = board.discussion_owner(Some(&id), Some(&chat)).unwrap();
    promoted.merge_discussions(&first);
    promoted.merge_discussions(&late);
    promoted.merge_discussions(&late);
    assert!(board.discussion_owner(Some("other"), Some(&chat)).is_none());
    let rows = serde_json::to_value(promoted).unwrap();
    assert_eq!(rows.as_array().unwrap().len(), 2);
    assert_eq!(rows[0]["turn"], "first");
    assert_eq!(rows[0]["tokens"], 100);
    assert_eq!(rows[1]["turn"], "second");
    assert_eq!(rows[1]["tokens"], 40);
    assert_eq!(rows[1]["effort"], "high");
}

#[test]
fn native_intake_keeps_the_chat_selection_across_queue_promotion() {
    use agents::Role::Intake;
    for (choice, expected) in [
        (Some("high"), "high"),
        (Some(""), "default"),
        (None, "auto"),
    ] {
        let (_dir, board, workspace) = queued_board();
        let chat = Uuid::new_v4().to_string();
        let mut view = View {
            version: 1,
            available: vec![],
            board,
        };
        let mut input = submission(&view.board, "0");
        input.spec_kit = true;
        input.triage_chat = Some(chat.clone());
        input.intake = "Plan the change".into();
        let (model, effort) = view
            .intake_selection(
                None,
                &chat,
                Some("gpt-6.3-astra".into()),
                choice.map(str::to_owned),
                None,
            )
            .unwrap();
        let options = crate::agents::ChatOptions {
            model,
            effort,
            skill: None,
        };
        let selection = effort::Selection::from(&options);
        input.intake_selection =
            Some(serde_json::from_value(serde_json::to_value(selection).unwrap()).unwrap());
        view.board.enqueue(input, None, &workspace).unwrap();
        let id = view.board.queue.back().unwrap().id.clone();
        assert!(view
            .board
            .discussion_owner(Some(&id), Some(&chat))
            .is_some());
        view.board = serde_json::from_value(serde_json::to_value(&view.board).unwrap()).unwrap();
        let jobs = Live::default().fill(&mut view.board, &workspace, &[]);
        assert_eq!(jobs.len(), 1);
        let saved = &view
            .board
            .runs
            .iter()
            .find(|r| r.id == id)
            .unwrap()
            .profiles[&Intake];
        assert_eq!(saved.effort, expected);
        assert_eq!(saved.model, "gpt-6.3-astra");
    }
}

#[tokio::test]
#[ignore = "isolated npm and sandbox with synthetic design checks"]
async fn covered_design_checks_still_need_current_positive_suite_evidence() {
    for (script, covered) in [
        ("node --test tests/*.test.mjs", true),
        ("node --test tests/architecture.test.mjs", false),
    ] {
        let (tmp, path) = fixture();
        let root = tmp.path();
        fs::create_dir(root.join("tests")).unwrap();
        for (index, name) in verification::DESIGN.iter().enumerate() {
            fs::write(
                root.join(name),
                format!("import test from 'node:test'\ntest('case {index}', () => {{}})\n"),
            )
            .unwrap();
        }
        fs::write(
            root.join("package.json"),
            serde_json::json!({"scripts":{"test":script}}).to_string(),
        )
        .unwrap();
        git(root, &["add", "."]);
        git(root, &["commit", "-qm", "Pinned JS suites"]);
        let copy = git::Checkout::prepare(&path).unwrap();
        let signals = verification::Signals::read(&copy.root).unwrap();
        let mut row = run(path);
        row.base = copy.base.clone();
        row.check = Check::Auto;
        row.pin(&signals).unwrap();
        fs::write(copy.root.join("hello"), "new\n").unwrap();
        (row.patch, row.tree) = copy.inspect().unwrap();
        row.begin(agents::Role::Testing, "test");
        let (changes, _) = watch::channel(None);
        let (_tx, cancel) = watch::channel(false);
        let (_, _, failed) = autonomous::run(
            &mut row,
            copy,
            &signals,
            &changes,
            &cancel,
            &Default::default(),
            None,
        )
        .await
        .unwrap_or_else(|e| panic!("{e} {}", row.checks));
        assert!(!failed);
        row.finish_turn("tested");
        row.stamp();
        assert!(row.valid_generation(&row.turns[0]));
        let result = &mut row.turns[0].evidence.as_mut().unwrap().results;
        let design = result
            .iter()
            .find(|r| r.id == verification::Id::Design)
            .unwrap();
        assert_eq!(
            design.execution.as_ref().unwrap().covered_by,
            covered.then_some(verification::Id::Npm),
            "{}",
            row.checks
        );
        result
            .iter_mut()
            .find(|r| r.id == verification::Id::Npm)
            .unwrap()
            .status = "failed".into();
        assert!(!row.valid_generation(&row.turns[0]));
    }
}

#[test]
fn interrupted_recording_can_retry_only_for_the_current_candidate() {
    let mut row = run(String::new());
    row.check = Check::Auto;
    row.stage = Stage::Failed;
    row.stopped_at = Some(Stage::Checking);
    row.tree = "candidate".into();
    row.patch = "pending".into();
    row.verification = Some(
        serde_json::from_value(serde_json::json!({"base":"base","plan":[],"generation":2}))
            .unwrap(),
    );
    row.begin(agents::Role::Testing, "verify");
    let t = row.turns.last_mut().unwrap();
    t.recording_required = true;
    t.evidence=Some(serde_json::from_value(serde_json::json!({
        "tree":"candidate","generation":2,"plan":[],"results":[{"tree":"candidate","generation":2,"id":"browser","status":"blocked","detail":"","elapsedMs":0,"retries":0}]
    })).unwrap());
    assert!(row.can_continue(agents::Role::Testing, 0));
    assert!(!row.can_approve());
    row.verification.as_mut().unwrap().generation = 3;
    assert!(!row.can_continue(agents::Role::Testing, 0));
    row.verification.as_mut().unwrap().generation = 2;
    row.tree = "other".into();
    assert!(!row.can_continue(agents::Role::Testing, 0));
}

#[test]
fn factory_profile_precedence_survives_queue_reload_repair_and_metrics_archive() {
    use agents::Role::*;
    use serde_json::json;
    let (_dir, mut board, workspace) = queued_board();
    let path = board.repositories[0].clone();
    let save = |b: &mut Board, settings: serde_json::Value| {
        let update: agents::Update =
            serde_json::from_value(json!({"factoryProfiles":settings})).unwrap();
        update.save(b)
    };
    save(&mut board, json!({"workspace":"quality"})).unwrap();
    board
        .enqueue(submission(&board, "0"), None, &workspace)
        .unwrap();
    save(
        &mut board,
        json!({"workspace":"quality","repositories":{(path.clone()):"balanced"}}),
    )
    .unwrap();
    board
        .enqueue(submission(&board, "1"), None, &workspace)
        .unwrap();
    let mut task = submission(&board, "2");
    task.factory_profile = Some(profiles::Name::Fast);
    board.enqueue(task, None, &workspace).unwrap();
    let mut chat = submission(&board, "3");
    chat.intake_selection = Some(
        serde_json::from_value(json!({"factoryProfile":"fast","model":"other","effort":"high"}))
            .unwrap(),
    );
    board.enqueue(chat, None, &workspace).unwrap();
    save(&mut board,json!({"workspace":"custom","customEffort":"medium","customRepairs":2,"workers":{"custom":"local"}})).unwrap();
    board
        .enqueue(submission(&board, "4"), None, &workspace)
        .unwrap();
    assert!(save(&mut board, json!({"repositories":{"/unregistered":"fast"}})).is_err());
    assert!(save(&mut board, json!({"customRepairs":4})).is_err());
    assert!(save(&mut board, json!({"customRepairs":0})).is_err());
    assert!(serde_json::from_value::<agents::Update>(
        json!({"factoryProfiles":{"workspace":"unsupported"}})
    )
    .is_err());
    let mut board: Board = serde_json::from_str(&serde_json::to_string(&board).unwrap()).unwrap();
    board.run_limit = Limit::try_from(5).unwrap();
    let jobs = Live::default().fill(&mut board, &workspace, &[]);
    assert_eq!(jobs.len(), 5);
    for ((mut r, _, _), (name, source, effort, review, limit)) in jobs.into_iter().zip([
        ("quality", "workspace", "high", "opus", 3),
        ("balanced", "repository", "high", "sonnet", 2),
        ("fast", "task", "medium", "gpt-5.6-luna", 1),
        ("fast", "task", "medium", "gpt-5.6-luna", 1),
        ("custom", "workspace", "medium", "opus", 2),
    ]) {
        let applied = json!(r.factory_profile);
        assert_eq!(applied["name"], name);
        assert_eq!(applied["source"], source);
        assert_eq!(r.repair_limit(), limit);
        assert_eq!(r.profiles[&Review].model, review);
        assert_eq!(r.profiles[&Review].claude(), name != "fast");
        for phase in [Coding, Testing] {
            assert_eq!(r.profiles[&phase].model, agents::IMPLEMENTATION_MODEL);
            assert_eq!(r.profiles[&phase].effort, effort);
        }
        if name == "fast" {
            assert_eq!(r.profiles[&Intake].model, "gpt-5.6-luna");
            assert_eq!(applied["worker"], "local");
            assert_eq!(remote::destination(&mut r, false).unwrap(), None);
        }
        r.stage = Stage::Verifying;
        for _ in 0..limit {
            let repair = repair::next(&mut r, "fixture".into()).unwrap();
            assert_eq!(repair["limit"], limit);
        }
        assert!(repair::next(&mut r, "fixture".into()).is_err());
        r.stage = Stage::Failed;
        r.profiles.get_mut(&Coding).unwrap().instructions = "private-canary".into();
        board.archive_metrics(&r);
    }
    board.runs.clear();
    let view = View {
        available: vec![],
        version: 1,
        board,
    };
    let metrics = view.metrics();
    assert_eq!(metrics["sessions"].as_array().unwrap().len(), 5);
    assert!(metrics["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["factoryProfile"]["name"].is_string()));
    assert!(!metrics.to_string().contains("private-canary"));
    assert!(!metrics.to_string().contains(&path));
}

#[test]
fn repository_custom_intake_supersedes_the_pre_repository_chat_default() {
    use agents::Role::Intake;
    let (_dir, mut board, workspace) = queued_board();
    let mut task = submission(&board, "0");
    board.factory_profiles = serde_json::from_value(
        serde_json::json!({"workspace":"quality","repositories":{(task.path.clone()):"custom"}}),
    )
    .unwrap();
    board.profiles.entry(Intake).or_default().model = "saved-model".into();
    task.intake_selection = Some(
        serde_json::from_value(serde_json::json!({"model":"gpt-6.3-astra","effort":"high"}))
            .unwrap(),
    );
    board.enqueue(task, None, &workspace).unwrap();
    assert_eq!(board.queue[0].profiles[&Intake].model, "saved-model");
}

#[test]
fn stage_models_are_snapshotted_and_only_matching_implementation_choices_share_a_turn() {
    use agents::Role::*;
    use serde_json::json;
    let (_dir, mut board, workspace) = queued_board();
    let save = |b: &mut Board, models: serde_json::Value| {
        let update: agents::Update = serde_json::from_value(json!({"factoryProfiles":{
            "workspace":"balanced","models":{"balanced":models}
        }}))
        .unwrap();
        update.save(b)
    };
    for invalid in [
        json!({"coding":{"provider":"claude","model":"sonnet"}}),
        json!({"testing":{"model":"--help"}}),
        json!({"testing":{"model":"valid","effort":"auto"}}),
        json!({"review":{"provider":"claude","model":"gpt-5.6-luna"}}),
        json!({"delivery":{"provider":"claude","model":"opus"}}),
    ] {
        assert!(save(&mut board, invalid).is_err());
    }
    let mut choices = json!({
        "intake":{"model":"plan","effort":"low"},
        "coding":{"model":"build","effort":"medium"},
        "review":{"model":"critic","provider":"codex","effort":"high"},
        "delivery":{"model":"notes","effort":"default"}
    });
    save(&mut board, choices.clone()).unwrap();
    board
        .enqueue(submission(&board, "0"), None, &workspace)
        .unwrap();
    choices["testing"] = json!({"model":"verify","effort":"medium"});
    save(&mut board, choices.clone()).unwrap();
    board
        .enqueue(submission(&board, "1"), None, &workspace)
        .unwrap();
    choices["testing"] = json!({"model":"build","effort":"low"});
    save(&mut board, choices).unwrap();
    board
        .enqueue(submission(&board, "2"), None, &workspace)
        .unwrap();
    save(&mut board, json!({})).unwrap();
    let mut board: Board = serde_json::from_value(json!(board)).unwrap();
    board.run_limit = Limit::try_from(3).unwrap();
    let jobs = Live::default().fill(&mut board, &workspace, &[]);
    assert_eq!(jobs.len(), 3);
    for ((mut run, _, _), (model, effort, shared)) in jobs.into_iter().zip([
        ("build", "medium", true),
        ("verify", "medium", false),
        ("build", "low", false),
    ]) {
        assert_eq!(run.shared_implementation, shared);
        assert_eq!(run.continuous_implementation, shared);
        assert_eq!(run.profiles[&Intake].model, "plan");
        assert_eq!(run.profiles[&Coding].model, "build");
        assert_eq!(run.factory_profile.as_ref().unwrap().effort, "medium");
        assert_eq!(run.profiles[&Testing].model, model);
        assert_eq!(run.profiles[&Testing].effort, effort);
        assert!(!run.profiles[&Review].claude());
        assert_eq!(run.profiles[&Review].model, "critic");
        assert_eq!(run.profiles[&Delivery].model, "notes");
        run.stage = Stage::Failed;
        board.archive_metrics(&run);
    }
    board.runs.clear();
    let metrics = View {
        available: vec![],
        version: 1,
        board,
    }
    .metrics();
    assert!(metrics["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .any(|s| s["stageModels"]["testing"]["model"] == "verify"));
}
