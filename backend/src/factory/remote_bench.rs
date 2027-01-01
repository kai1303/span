// Explicit CLI benchmark only. A fresh synthetic repository per run, identical
// inputs for both machines. No user workspace, ticket, or publishing path.
use super::{
    agents::Role, autonomous, browser, dispatch, git, remote, remote_git, remote_wire::Request,
    verification::Signals, worker, Run,
};
use serde_json::json;
use std::{fs, path::Path, sync::Arc, time::Instant};
use tokio::sync::watch;
type Result<T> = std::result::Result<T, &'static str>;
const BAD: &str = "The isolated worker benchmark did not complete.";
const HTML: &str = r#"<button onclick="this.innerText='Done'">Start</button>"#;

fn fixture(path: &Path) -> Result<()> {
    let write = |name: &str, data: &str| fs::write(path.join(name), data).map_err(|_| BAD);
    write("index.html", "<button>Start</button>\n")?;
    write(
        "Cargo.toml",
        "[package]\nname='sample'\nversion='0.1.0'\nedition='2021'\n[lib]\npath='sample.rs'\n",
    )?;
    write(
        "Cargo.lock",
        "version = 4\n[[package]]\nname = \"sample\"\nversion = \"0.1.0\"\n",
    )?;
    let mut rust = String::new();
    for i in 0..128 {
        rust += &format!(
            "#[test] fn test_{i}() {{ assert_eq!((0..1000).fold({i}, |a,b|a+b), {}); }}\n",
            499500 + i
        );
    }
    write("sample.rs", &rust)?;
    for i in 0..12 {
        write(&format!("sample{i}.test.mjs"),"import test from 'node:test'; import assert from 'node:assert/strict'; test('sorted',()=>assert.equal(Array.from({length:10000},(_,i)=>i).reverse()[0],9999));\n")?;
    }
    for args in [
        &["init", "--quiet", "--initial-branch=main", "--template="][..],
        &["add", "."],
        &["commit", "-qm", "Fixture"],
    ] {
        let ok = git::git(path)
            .args([
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
            ])
            .env("GIT_AUTHOR_DATE", "1700000000 +0000")
            .env("GIT_COMMITTER_DATE", "1700000000 +0000")
            .args(args)
            .status()
            .map_err(|_| BAD)?;
        if !ok.success() {
            return Err(BAD);
        }
    }
    Ok(())
}

pub(super) async fn verify(
    run: &mut Run,
    copy: git::Checkout,
    base: &Signals,
    changes: &worker::Updates,
    cancel: watch::Receiver<bool>,
) -> Result<()> {
    fs::write(copy.root.join("index.html"), format!("{HTML}\n")).map_err(|_| BAD)?;
    (run.patch, run.tree) = copy.inspect()?;
    run.pin(base)?;
    run.begin(Role::Testing, "Synthetic verification");
    let (copy, _, failed) =
        autonomous::run(run, copy, base, changes, &cancel, &Arc::default(), None).await?;
    if failed || !run.browser_required() {
        return Err(BAD);
    }
    let preview = copy.snapshot()?;
    let plan = json!({"entry":"index.html","steps":[{"action":"click","selector":"button","value":""},{"action":"expect_text","selector":"button","value":"Done"}]});
    dispatch::record_browser(run, changes, preview.path(), None, plan).await?;
    worker::finish_checks(run, "")?;
    Ok(())
}

pub(crate) async fn benchmark() -> Result<()> {
    let mode = std::env::args().nth(2).ok_or(BAD)?;
    if !matches!(mode.as_str(), "local" | "remote" | "smoke") {
        return Err(BAD);
    }
    let tmp = tempfile::tempdir().map_err(|_| BAD)?;
    let path = tmp.path().canonicalize().map_err(|_| BAD)?;
    fixture(&path)?;
    let start = Instant::now();
    let mut copy = git::Checkout::prepare(path.to_str().ok_or(BAD)?)?;
    let mut run:Run=serde_json::from_value(json!({
        "id":uuid::Uuid::new_v4().to_string(),"task":"sample","path":path,"created":chrono::Utc::now().timestamp_millis(),
        "title":"Verify an offline button","base":copy.base,"tree":"","patch":"","stage":"checking","check":"auto",
        "events":[],"error":"","branch":"","checks":"","summary":""
    })).map_err(|_|BAD)?;
    let signals = Signals::read(&copy.root)?;
    run.pin(&signals)?;
    run.base_branch = tokio::task::block_in_place(|| copy.link(&run))?;
    run.feature_head = Some(run.base.clone());
    run.branch = format!("span/{}", run.id);
    let (changes, _) = watch::channel(None);
    let (_stop, rx) = watch::channel(false);
    let outcome = if mode == "local" {
        verify(&mut run, copy, &signals, &changes, rx).await
    } else {
        let host = std::env::var("SPAN_FACTORY_WORKER").map_err(|_| BAD)?;
        run.worker_key = Some("benchmark".into());
        let pack = remote_git::pack(&run.path, &run.base)?;
        let request = if mode == "smoke" {
            let brief="Make the existing Start button change its visible text to Done on click. Edit only index.html. Use a simple inline onclick handler. Testing owns the browser check and recording. No other changes.";
            // Exercise the Intake handoff with a real read in the fixture.
            // No model call or fabricated source output for this setup step.
            run.begin(Role::Intake, "Synthetic Intake");
            let mut intake =
                super::tools::Tools::new(&run, Role::Intake, &Default::default(), &copy.root);
            let (result, event) = intake
                .call(&json!({"tool":"read_file","arguments":{"path":"index.html"}}))
                .await?;
            if result["success"] != true || !run.record(event) {
                return Err(BAD);
            }
            run.finish_turn(brief);
            run.stage = super::Stage::Coding;
            run.title = brief.into();
            Request::Candidate(worker::Job {
                prompt: json!({"phase":"coding","title":brief,"intake":brief}),
                direct_brief: Some(brief.into()),
            })
        } else {
            Request::Probe
        };
        let result = remote::exchange(&host, &mut run, request, &pack, &changes, None)
            .await
            .map(|_| ());
        drop(copy);
        result
    };
    let elapsed = start.elapsed().as_millis();
    if outcome.is_err() {
        eprintln!("Worker error: {}", run.error);
    }
    let test = run.turns.iter().rev().find(|t| t.role == Role::Testing);
    if let Some(e) = test.and_then(|t| t.evidence.as_ref()) {
        for row in &e.results {
            if row.status != "skipped" {
                println!("{:?} {} {} ms", row.id, row.status, row.elapsed_ms);
            }
        }
    }
    let recorded = test.is_some_and(browser::recorded);
    if mode == "smoke" && outcome.is_ok() {
        if !run.verified() || !test.is_some_and(|t| !t.automated && t.thread_id.is_some()) {
            return Err(BAD);
        }
        tokio::task::block_in_place(|| git::checkpoint(&run))?;
    }
    if let Some(turn) = test {
        for event in &turn.activity {
            if let Some(value) = event["tool"]["result"]
                .as_str()
                .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
            {
                if let Some(path) = value["recording"]
                    .as_str()
                    .map(Path::new)
                    .filter(|p| browser::read_recording(p).is_some())
                {
                    let _ = fs::remove_file(path);
                    if let Some(dir) = path.parent() {
                        let _ = fs::remove_dir(dir);
                    }
                }
            }
        }
    }
    outcome?;
    if !recorded || run.patch.is_empty() {
        return Err(BAD);
    }
    let replay = git::Checkout::prepare(&run.path)?;
    replay.restore(&run.patch, &run.tree)?;
    let calls = |name: &str| {
        run.turns
            .iter()
            .filter(|t| t.role == Role::Coding)
            .flat_map(|t| &t.activity)
            .filter(|e| e["tool"]["name"] == name)
            .count()
    };
    println!(
        "{}",
        json!({"syntheticIntake":mode=="smoke","codingFileReads":calls("read_file"),"codingShellCalls":calls("shell"),"mode":mode,"tree":run.tree,"wallMs":elapsed,"recordings":4,"turns":run.turns.len()})
    );
    Ok(())
}
