// A fresh submission uses one durable implementation ID. The two phases
// retain their own permission sets, receipts and evidence.
use super::*;
use crate::factory::{agents, remote_wire::State, repair, tests, Stage};
use serde_json::json;

fn fixture() -> Run {
    let mut run = tests::run(String::new());
    run.shared_implementation = true;
    run.profiles = agents::implementation_profiles(&run.profiles);
    run
}

#[test]
fn shared_thread_survives_remote_roundtrip_and_keeps_review_separate() {
    let mut run = fixture();
    run.begin(Role::Coding, "work");
    assert!(matches!(
        binding(&run, Role::Coding, false),
        Ok(FactoryThread::New)
    ));
    run.turns[0].thread_id = Some("implementation".into());
    run.finish_turn("ready");
    run.begin(Role::Testing, "verify");
    let bytes = serde_json::to_vec(&State::capture(run)).unwrap();
    let mut run = serde_json::from_slice::<State>(&bytes).unwrap().restore();
    assert!(
        matches!(binding(&run,Role::Testing,false),Ok(FactoryThread::Resume(id)) if id=="implementation")
    );
    assert_eq!(
        run.worker_name(Role::Coding, 0),
        run.worker_name(Role::Testing, 1)
    );
    run.finish_turn("diagnostic");
    repair::next(&mut run, "fix".into()).unwrap();
    run.begin(Role::Coding, "fix");
    assert!(
        matches!(binding(&run,Role::Coding,true), Ok(FactoryThread::Resume(id)) if id=="implementation")
    );
    run.turns.last_mut().unwrap().thread_id = Some("implementation".into());
    run.finish_turn("fixed");
    run.begin(Role::Testing, "verify again");
    assert_eq!(
        run.turns.last().unwrap().thread_id.as_deref(),
        Some("implementation")
    );
    run.finish_turn("checked");
    run.begin(Role::Review, "verdict");
    assert!(matches!(
        binding(&run, Role::Review, false),
        Ok(FactoryThread::New)
    ));
    run.turns.last_mut().unwrap().thread_id = Some("implementation".into());
    assert!(binding(&run, Role::Review, false).is_err());
    assert!(binding(&run, Role::Testing, false).is_err());
}

#[test]
fn missing_or_legacy_threads_do_not_merge_by_accident() {
    let mut run = fixture();
    run.begin(Role::Testing, "missing");
    assert!(binding(&run, Role::Testing, false).is_err());
    let mut legacy = tests::run(String::new());
    legacy.begin(Role::Coding, "old");
    legacy.turns[0].thread_id = Some("old-code".into());
    legacy.finish_turn("done");
    let saved = serde_json::to_value(&legacy).unwrap();
    assert!(saved.get("sharedImplementation").is_none());
    let mut legacy: Run = serde_json::from_value(saved).unwrap();
    legacy.begin(Role::Testing, "old check");
    assert!(matches!(
        binding(&legacy, Role::Testing, false),
        Ok(FactoryThread::New)
    ));
}

#[test]
fn catalog_is_not_authority_and_phase_settings_survive() {
    let mut profiles = agents::Profiles::new();
    for role in [Role::Coding, Role::Testing, Role::Review] {
        let p = profiles.entry(role).or_default();
        p.model = "gpt-5.6-luna".into();
        p.effort = "auto".into();
        p.instructions = format!("{role:?} only");
    }
    profiles
        .get_mut(&Role::Coding)
        .unwrap()
        .disabled
        .push("get_spec".into());
    let mut run = fixture();
    run.profiles = agents::implementation_profiles(&profiles);
    let root = Path::new(".");
    for role in [Role::Coding, Role::Testing] {
        let p = &run.profiles[&role];
        assert_eq!(p.options().model.as_deref(), Some("gpt-6.3-astra"));
        assert_eq!(p.options().effort.as_deref(), Some("high"));
        assert_eq!(p.instructions, format!("{role:?} only"));
        assert_eq!(crate::factory::effort::target(&run, role, p), None);
    }
    assert_eq!(run.profiles[&Role::Review].model, "gpt-5.6-luna");
    let coding = Tools::new(&run, Role::Coding, &run.profiles[&Role::Coding], root);
    let testing = Tools::new(&run, Role::Testing, &run.profiles[&Role::Testing], root);
    let catalog = coding.implementation_catalog(&run, root);
    let browser = json!({"tool":"run_playwright","arguments":{"entry":"index.html","steps":[{"action":"expect_visible","selector":"main","value":""}]}});
    let spec = json!({"tool":"get_spec","arguments":{}});
    for tool in ["run_playwright", "get_spec", "list_files", "read_file"] {
        assert_eq!(catalog.iter().filter(|x| x["name"] == tool).count(), 1);
    }
    assert!(coding.begin(&spec).is_err() && coding.begin(&browser).is_err());
    assert!(testing.begin(&spec).is_ok() && testing.begin(&browser).is_ok());
    assert!(
        Tools::discussion(&run, Role::Testing, &run.profiles[&Role::Testing])
            .begin(&browser)
            .is_err()
    );
    run.profiles
        .get_mut(&Role::Testing)
        .unwrap()
        .disabled
        .push("run_playwright".into());
    assert!(!coding
        .implementation_catalog(&run, root)
        .iter()
        .any(|x| x["name"] == "run_playwright"));
}

// Keep the mock executable scoped to a single test process, including when
// the rest of the suite runs concurrently. No real session is ever started.
#[tokio::test]
async fn implementation_protocol_round_trip() {
    use std::{fs, os::unix::fs::PermissionsExt, process::Command};
    const MOCK: &str = include_str!("../../../tests/factory-implementation.cjs");
    let Some(bin) = std::env::var_os("SPAN_IMPLEMENTATION_FIXTURE") else {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("codex");
        fs::write(&bin, MOCK).unwrap();
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o700)).unwrap();
        let path = std::env::var("PATH").unwrap();
        let status = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "factory::dispatch::implementation_tests::implementation_protocol_round_trip",
                "--nocapture",
            ])
            .env("PATH", format!("{}:{path}", dir.path().display()))
            .env("SPAN_IMPLEMENTATION_FIXTURE", bin)
            .status()
            .unwrap();
        assert!(status.success());
        return;
    };
    assert_eq!(fs::read_to_string(&bin).unwrap(), MOCK);
    assert_eq!(
        crate::agents::Agent::Codex.executable().unwrap(),
        std::path::PathBuf::from(bin)
    );
    for scenario in ["alternate", "native", "repair", "late", "skip", "missing"] {
        continuous_case(scenario).await;
    }
    if std::env::var_os("SPAN_TEST_RECORDING").is_some() {
        continuous_case("browser").await;
    }
    let (updates, _) = tokio::sync::watch::channel(None);
    // The protocol fixture checks the actual model and effort sent to turn/start.
    // A missing model and an unsupported level are rejected before turn/start.
    for (target, effort, failed, fallback) in [
        ("gpt-6.3-astra", "medium", false, false),
        ("gpt-6.3-astra", "medium", true, true),
        ("gpt-missing", "medium", false, true),
        ("gpt-6.3-astra", "low", false, true),
    ] {
        let mut run = fixture();
        run.shared_implementation = false;
        run.profiles.get_mut(&Role::Testing).unwrap().model = "tester".into();
        run.factory_profile = Some(
            serde_json::from_value(json!({
                "name":"quality","source":"workspace","worker":"local","repairs":3,"effort":"high",
                "routing":{"coding":{"from":{"model":"gpt-6.3-astra","effort":"high"},
                    "to":{"model":target,"effort":effort}}}
            }))
            .unwrap(),
        );
        run.stage = Stage::Coding;
        run.begin(Role::Coding, "split");
        let root = tempfile::tempdir().unwrap();
        let mut session = start(&mut run,&updates,Role::Coding,root.path(),
            json!({"phase":"coding","split":true,"scenario":if fallback{"original"}else{"medium"},"failed":failed}),None).await.unwrap();
        let reply = output(&mut session, &mut run, &updates, true)
            .await
            .unwrap();
        run.finish_turn(&reply);
        assert_eq!(run.turns[0].routing_fallback, fallback);
        assert_eq!(run.profiles[&Role::Coding].effort, "high");
    }
    let mut split = fixture();
    split.shared_implementation = false;
    split.profiles.get_mut(&Role::Testing).unwrap().model = "tester".into();
    for role in [Role::Coding, Role::Testing] {
        let root = tempfile::tempdir().unwrap();
        split.begin(role, "split");
        split.stage = if role == Role::Coding {
            Stage::Coding
        } else {
            Stage::Checking
        };
        let mut session = start(
            &mut split,
            &updates,
            role,
            root.path(),
            json!({"phase":role,"split":true}),
            None,
        )
        .await
        .unwrap();
        let reply = output(&mut session, &mut split, &updates, role == Role::Coding)
            .await
            .unwrap();
        split.finish_turn(&reply);
    }
    assert_eq!(split.turns[1].thread_id.as_deref(), Some("testing-only"));
    assert_ne!(split.turns[0].thread_id, split.turns[1].thread_id);
    let (updates, _) = tokio::sync::watch::channel(None);
    let mut run = fixture();
    let reviewer = run.profiles.entry(Role::Review).or_default();
    reviewer.model = "reviewer".into();
    reviewer.effort = "high".into();
    let checkout = tempfile::tempdir().unwrap();
    for (step, role) in [
        Role::Coding,
        Role::Testing,
        Role::Coding,
        Role::Testing,
        Role::Review,
    ]
    .into_iter()
    .enumerate()
    {
        if step == 2 {
            repair::next(&mut run, "repair".into()).unwrap();
            run =
                serde_json::from_slice::<State>(&serde_json::to_vec(&State::capture(run)).unwrap())
                    .unwrap()
                    .restore();
        }
        run.begin(role, "fixture");
        run.stage = match role {
            Role::Coding => Stage::Coding,
            Role::Testing => Stage::Checking,
            _ => Stage::Verifying,
        };
        let snapshot = tempfile::tempdir().unwrap();
        let root = if role == Role::Coding {
            checkout.path()
        } else {
            snapshot.path()
        };
        let phase = ["coding", "testing", "repair", "testing", "review"][step];
        let mut session = start(
            &mut run,
            &updates,
            role,
            root,
            json!({"step":step,"phase":phase}),
            None,
        )
        .await
        .unwrap();
        let response = output(&mut session, &mut run, &updates, role == Role::Coding)
            .await
            .unwrap();
        run.finish_turn(&response);
        assert_eq!(
            run.turns[step].thread_id.as_deref(),
            Some(if role == Role::Review {
                "separate-review"
            } else {
                "shared-implementation"
            })
        );
    }
    let rows = serde_json::to_value(&run.usage).unwrap();
    assert_eq!(rows.as_array().unwrap().len(), 5);
    for (i, count) in [100, 100, 100, 100, 25].into_iter().enumerate() {
        assert_eq!(rows[i]["visit"], i);
        assert_eq!(rows[i]["tokens"], count);
        assert_eq!(rows[i]["role"], json!(run.turns[i].role));
    }
}

async fn continuous_case(scenario: &str) {
    use crate::factory::{git::Checkout, verification::Signals, worker, Check};
    let (_repo, path) = tests::fixture();
    let mut run = fixture();
    run.path = path;
    run.check = Check::Auto;
    run.stage = Stage::Coding;
    run.continuous_implementation = true;
    if scenario == "alternate" {
        for role in [Role::Coding, Role::Testing] {
            run.profiles.get_mut(&role).unwrap().model = "builder".into();
        }
    }
    let reviewer = run.profiles.entry(Role::Review).or_default();
    reviewer.model = "reviewer".into();
    reviewer.effort = "high".into();
    let mut copy = Checkout::prepare(&run.path).unwrap();
    run.base = copy.base.clone();
    let base = Signals::read(&copy.root).unwrap();
    run.pin(&base).unwrap();
    let snap = run.clone();
    let (copy, target) = tokio::task::spawn_blocking(move || {
        let target = copy.link(&snap).unwrap();
        (copy, target)
    })
    .await
    .unwrap();
    run.branch = format!("span/{}", run.id);
    run.feature_head = Some(run.base.clone());
    run.base_branch = target;
    let (changes, _) = tokio::sync::watch::channel(None);
    let (_tx, cancel) = tokio::sync::watch::channel(false);
    let mut job = worker::Job {
        prompt: json!({"phase":"coding","scenario":scenario}),
        direct_brief: Some("Change hello".into()),
    };
    if scenario == "native" {
        use crate::factory::spec_kit::{decide, Dossier, SpecDecision};
        let request = json!({"title":"Change hello"});
        let mut kit = Dossier::new(request.clone(), "").unwrap();
        kit.record(&json!({"research":"Read hello","spec":"FR-001 Change hello","plan":"Update hello","questions":""}).to_string()).unwrap();
        run.spec_kit = Some(kit);
        run.stage = Stage::SpecReview;
        decide(&mut run, SpecDecision::Tasks { revision: 1 }, &request).unwrap();
        run.spec_kit.as_mut().unwrap().record_tasks(&json!({"tasks":"- [ ] T001 Change hello for FR-001\n- [ ] T002 [Testing] Run node --test for FR-001","analysis":"covered"}).to_string()).unwrap();
        run.stage = Stage::SpecReview;
        job.prompt = decide(&mut run, SpecDecision::Approve { revision: 2 }, &request).unwrap();
        job.prompt["scenario"] = json!(scenario);
        job.direct_brief = None;
    }
    let res = worker::candidate(&mut run, job, &changes, cancel, copy, Some(base), None).await;
    let rows = serde_json::to_value(&run.usage).unwrap();
    if matches!(scenario, "skip" | "late" | "missing") {
        let error = res.unwrap_err();
        assert!(
            error.contains(if scenario == "late" {
                "Files changed"
            } else {
                "before the required"
            }),
            "{scenario}: {error}"
        );
        assert!(!run.approval_evidence());
        assert!(!run.turns.iter().any(|t| t.role == Role::Review));
        assert_eq!(rows.as_array().unwrap().len(), 1);
        return;
    }
    assert!(
        res.is_ok(),
        "{scenario}: {res:?} {} {}",
        run.checks,
        run.turns.last().unwrap().output
    );
    assert_eq!(run.stage, Stage::Review);
    assert!(!run.patch.contains("specs/001-span") && !run.patch.contains(".specify/"));
    if scenario == "native" {
        assert!(run
            .events
            .iter()
            .any(|e| e.contains("Testing verified T002")));
    }
    assert!(run.approval_evidence());
    assert_eq!(rows.as_array().unwrap().len(), 2);
    assert_eq!(rows[0]["role"], "coding");
    assert_eq!(rows[0]["tokens"], 300);
    assert_eq!(rows[1]["role"], "review");
    assert_ne!(rows[0]["thread"], rows[1]["thread"]);
    assert_eq!(run.repairs.len(), usize::from(scenario == "repair"));
    let test = run
        .turns
        .iter()
        .rev()
        .find(|t| t.role == Role::Testing)
        .unwrap();
    assert!(test.checked && test.checked_tree.as_deref() == Some(run.tree.as_str()));
    assert_eq!(test.thread_id, run.turns[0].thread_id);
    assert_eq!(test.implementation_visit, Some(0));
    if scenario == "browser" {
        assert!(crate::factory::browser::recorded(test));
        for e in &test.activity {
            if e["tool"]["name"] == "run_playwright" {
                let result: Value =
                    serde_json::from_str(e["tool"]["result"].as_str().unwrap()).unwrap();
                let _ = std::fs::remove_file(result["recording"].as_str().unwrap());
            }
        }
    }
}
