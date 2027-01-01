use super::{
    agents::Role,
    browser,
    checks::{self, Failure},
    git::Checkout,
    preview, provision,
    scheduling::{self, Execution},
    verification::{Evidence, Id, Signals, DESIGN, STALE},
    Check, Run,
};
use std::{path::Path, sync::Arc, time::Instant};
use tempfile::TempDir;
use tokio::{sync::watch, task::spawn_blocking};

type Result<T> = std::result::Result<T, &'static str>;
const WORKER: &str = "Verification worker interrupted. Check offline resources and retry.";
const RECORD: &str = "Require successful run_playwright recordings. Check static assets, browser, FFmpeg and Testing tools.";

fn command(id: Id, signals: &Signals) -> Vec<&str> {
    match id {
        Id::Node => ["node", "--test", "--"]
            .into_iter()
            .chain(signals.node_files())
            .collect(),
        Id::Npm => vec!["npm", "test"],
        Id::Design => ["node", "--test"]
            .into_iter()
            .chain(DESIGN.into_iter().filter(|p| signals.has(p)))
            .collect(),
        Id::Typecheck if signals.script("typecheck") => vec!["npm", "run", "typecheck"],
        Id::Typecheck => vec!["node_modules/.bin/tsc", "--noEmit"],
        Id::Build if signals.script("build") => vec!["npm", "run", "build"],
        Id::Build => vec!["node_modules/.bin/vite", "build"],
        Id::Cargo => vec!["cargo", "test", "--locked", "--offline"],
        Id::Backend => vec![
            "cargo",
            "test",
            "--locked",
            "--offline",
            "--manifest-path",
            "backend/Cargo.toml",
        ],
        _ => vec![],
    }
}

fn check(
    copy: &Checkout,
    repo: &Path,
    id: Id,
    signals: &Signals,
    serve: bool,
    cancel: &watch::Receiver<bool>,
    log: &mut String,
    cache: &provision::Cache,
    execution: &mut Execution,
) -> std::result::Result<(Option<TempDir>, Option<Id>), Failure> {
    if id == Id::Git {
        if !copy.hygiene()? {
            *log = "Git found whitespace errors or conflict markers in the staged patch.".into();
            return Err(Failure::Test);
        }
        *log = "Git patch check passed.".into();
        return Ok((None, None));
    }
    let args = command(id, signals);
    let setup = Instant::now();
    let prepared = (|| -> std::result::Result<_, Failure> {
        let workspace = copy.workspace()?;
        let root = workspace.path().canonicalize().map_err(|_| WORKER)?;
        if serve && root.join("source/dist").exists() {
            return Err(preview::INVALID.into());
        }
        let cargo = matches!(id, Id::Backend | Id::Cargo);
        execution.dependencies_cached = cache.prepare(
            &root,
            repo,
            &copy.base,
            cargo,
            signals.dependencies(),
            cancel,
        )?;
        Ok((workspace, root))
    })();
    execution.setup_ms += setup.elapsed().as_millis() as u64;
    let (_workspace, root) = prepared?;
    let local_tsc = id == Id::Build && root.join("source/node_modules/.bin/tsc").is_file();
    let mut output = String::new();
    let result = checks::execute(&root, repo, &args, Some(id), cancel, &mut output);
    let command = if id == Id::Node {
        format!(
            "node --test ({} selected files)",
            args.len().saturating_sub(3)
        )
    } else {
        args.join(" ")
    };
    *log = format!("$ {command}\n{output}");
    let (design_passed, passed) = result?;
    if id == Id::Backend {
        if let Some(names) = &signals.required_integration {
            let proof: Vec<_> = passed.intersection(names).take(8).cloned().collect();
            if proof.is_empty() {
                *log = "No new integration_<behavior> Rust test passed for the UI and HTTP change. Exercise the real handler or service boundary.".into();
                return Err(Failure::Test);
            }
            *log = format!("Integration passed: {}\n{log}", proof.join(", "));
        }
    }
    let covers = match id {
        Id::Node if design_passed => Some(Id::Design),
        Id::Npm if design_passed && signals.npm_runs_design() => Some(Id::Design),
        Id::Build if local_tsc && signals.build_checks_types() => Some(Id::Typecheck),
        _ => None,
    };
    Ok((
        if serve {
            Some(preview::seal(&root)?)
        } else {
            None
        },
        covers,
    ))
}

impl Evidence {
    fn summary(&self) -> String {
        self.results
            .iter()
            .filter(|r| r.status != "skipped" || r.id == Id::Latency)
            .map(|r| {
                if let Some(g) = r.reused_from {
                    return format!(
                        "{:?}: passed (reused from generation {g} on identical tree)\n{}",
                        r.id, r.detail
                    );
                }
                format!(
                    "{:?}: {} ({} ms)\n{}",
                    r.id, r.status, r.elapsed_ms, r.detail
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
}

impl Run {
    fn result(&mut self, id: Id, status: &str, start: Instant, text: &str, retries: u8) {
        let Some(evidence) = self.turns.last_mut().and_then(|t| t.evidence.as_mut()) else {
            return;
        };
        if let Some(row) = evidence.results.iter_mut().find(|r| r.id == id) {
            row.status = status.into();
            row.started = (status == "running").then_some(start);
            row.elapsed_ms = start.elapsed().as_millis() as u64;
            let text = super::transcript::clean(text);
            row.detail = text[..text.floor_char_boundary(4608.min(text.len()))].to_owned();
            row.retries = retries;
        }
        self.checks = evidence.summary();
    }

    pub(super) fn interrupt_checks(&mut self, message: &str) {
        let Some(evidence) = self.turns.last_mut().and_then(|t| t.evidence.as_mut()) else {
            return;
        };
        for row in &mut evidence.results {
            if row.status == "running" {
                row.status = if message == checks::CANCEL {
                    "cancelled"
                } else if message.contains("30 minutes") {
                    "timeout"
                } else {
                    "blocked"
                }
                .into();
                if let Some(start) = row.started.take() {
                    row.elapsed_ms = start.elapsed().as_millis() as u64;
                }
                row.detail = message.into();
            } else if row.status == "pending" {
                row.status = "skipped".into();
                row.detail = "Not run after earlier interruption or failure".into();
            }
        }
        self.checks = evidence.summary();
    }

    pub(super) fn browser_required(&self) -> bool {
        if self.check != Check::Auto {
            return browser::required(&self.patch);
        }
        self.turns
            .last()
            .and_then(|t| t.evidence.as_ref())
            .is_some_and(|e| e.plan.iter().any(|p| p.id == Id::Browser && p.required))
    }

    pub(super) fn recording_result(&mut self, start: Instant, status: Option<&str>) -> Result<()> {
        match status {
            Some("passed") if self.turns.last().is_some_and(browser::recorded) => {
                self.result(Id::Browser, "passed", start, "Four offline recordings", 0);
                Ok(())
            }
            Some("timeout") => {
                self.result(Id::Browser, "timeout", start, browser::TIMEOUT, 0);
                Err(browser::TIMEOUT)
            }
            Some("failed") => {
                self.result(
                    Id::Browser,
                    "failed",
                    start,
                    "Playwright assertion failed",
                    0,
                );
                Ok(())
            }
            _ => {
                self.result(Id::Browser, "blocked", start, RECORD, 0);
                Err(RECORD)
            }
        }
    }

    pub(super) fn runner_failure(&mut self) -> Result<String> {
        if self
            .profiles
            .get(&Role::Testing)
            .is_some_and(|p| !p.enabled("request_changes"))
        {
            return Err("Tests failed. Automatic change requests are disabled for Testing.");
        }
        self.interrupt_checks("Check failed.");
        let evidence = self
            .turns
            .last()
            .and_then(|t| t.evidence.as_ref())
            .ok_or(STALE)?;
        if evidence.tree != self.tree
            || self
                .verification
                .as_ref()
                .is_none_or(|v| v.generation != evidence.generation)
        {
            return Err(STALE);
        }
        // Independent checks may fail together. Send one repair with every
        // failed gate on this exact generation, never another agent round per gate.
        let mut failures = Vec::new();
        for row in evidence.results.iter().filter(|r| r.status == "failed") {
            if row.tree != self.tree
                || row.generation != evidence.generation
                || !evidence.plan.iter().any(|p| p.required && p.id == row.id)
            {
                return Err(STALE);
            }
            failures.push(format!(
                "Required {:?} check failed. Preserve the tests.\n{}",
                row.id,
                super::coding::diagnostic(row.id, &row.detail)
            ));
        }
        if failures.is_empty() {
            return Err(STALE);
        }
        let feedback = failures.join("\n\n");
        self.finish_turn(&feedback);
        Ok(feedback)
    }
}

// Only these checks run against separate, disposable JS workspaces.
// Keep the integrity gate, memory-heavy Cargo builds and preview handoff serial.
fn independent(id: Id) -> bool {
    matches!(
        id,
        Id::Node | Id::Npm | Id::Design | Id::Typecheck | Id::Build
    )
}

#[test]
fn parallel_checks_exclude_gates_and_preview_consumers() {
    assert!(independent(Id::Npm) && independent(Id::Build));
    assert!([
        Id::Git,
        Id::Integrity,
        Id::Browser,
        Id::Cargo,
        Id::Backend,
        Id::Latency
    ]
    .into_iter()
    .all(|id| !independent(id)));
}

pub(super) async fn run(
    run: &mut Run,
    copy: Checkout,
    base: &Signals,
    changes: &watch::Sender<Option<Run>>,
    cancel: &watch::Receiver<bool>,
    cache: &Arc<provision::Cache>,
    repaired_paths: Option<&[String]>,
) -> Result<(Checkout, Option<TempDir>, bool)> {
    let (copy, changed, mut candidate) = spawn_blocking(move || {
        let changed = copy.changed_paths(&copy.base)?;
        let candidate = copy.snapshot().and_then(|dir| Signals::read(dir.path()));
        Ok::<_, &'static str>((copy, changed, candidate))
    })
    .await
    .map_err(|_| WORKER)??;
    let signals = candidate.as_ref().unwrap_or(base);
    let plan = signals.plan(&changed, &run.verification.as_ref().ok_or(STALE)?.plan);
    let first = repaired_paths
        .and_then(|paths| scheduling::regression(run, paths, &plan))
        .map(|id| scheduling::covering_probe(id, base, signals, &plan));
    if let Ok(next) = &mut candidate {
        next.require_integration(base, &changed, &plan);
    }
    let environment = if plan.iter().any(|i| i.id == Id::Browser && i.required) && candidate.is_ok()
    {
        let repo = run.path.clone();
        let base = copy.base.clone();
        let worker = run.worker_key.clone();
        let rust = plan
            .iter()
            .any(|i| matches!(i.id, Id::Cargo | Id::Backend) && i.required);
        spawn_blocking(move || {
            provision::environment(std::path::Path::new(&repo), &base, worker.as_deref(), rust)
        })
        .await
        .ok()
        .flatten()
    } else {
        None
    };
    run.begin_checks(plan.clone())?;
    run.turns
        .last_mut()
        .and_then(|t| t.evidence.as_mut())
        .ok_or(STALE)?
        .environment = environment;
    let reused = candidate
        .as_ref()
        .map(|s| run.retry_recording(s))
        .unwrap_or_default();
    let mut remaining = std::collections::VecDeque::from(scheduling::schedule(
        plan,
        candidate.as_ref().unwrap_or(base),
        first,
    ));
    if !reused.is_empty() {
        remaining.retain(|p| !reused.contains(&p.id));
        run.event("Retrying the recording with a fresh preview and verified checks from this same candidate");
    }
    let mut build = None;
    let signals = Arc::new(candidate);
    let copy = Arc::new(copy);
    while let Some(item) = remaining.pop_front() {
        let id = item.id;
        let start = Instant::now();
        run.result(id, "running", start, &item.reason, 0);
        changes.send_replace(Some(run.clone()));
        if id == Id::Browser {
            // The trusted Testing tool executes and records this check.
            break;
        }
        if id == Id::Integrity {
            let guard = signals
                .as_ref()
                .as_ref()
                .map_err(|e| *e)
                .and_then(|s| base.guard(s, &changed));
            if let Err(message) = guard {
                run.result(id, "blocked", start, message, 0);
                return Err(message);
            }
            if signals.as_ref().as_ref().is_ok_and(|s| {
                s.required_integration
                    .as_ref()
                    .is_some_and(|names| names.is_empty())
            }) {
                let message = "UI and HTTP changes require a new Rust integration_<behavior> test exercising the real handler or service boundary.";
                run.result(id, "blocked", start, message, 0);
                return Err(message);
            }
            run.result(id, "passed", start, &item.reason, 0);
            continue;
        }
        let pinned_source = |source| match source {
            Id::Npm => base.npm_runs_design(),
            Id::Build => base.build_checks_types(),
            Id::Node => true,
            _ => false,
        };
        let mut batch = vec![id];
        // Run a repair probe alone. A covering command must also finish
        // before scheduling any dependent fallback.
        if independent(id)
            && Some(id) != first
            && remaining.front().is_some_and(|peer| {
                independent(peer.id)
                    && Some(peer.id) != first
                    && !(scheduling::valid_source(peer.id, id) && pinned_source(id))
            })
        {
            let peer = remaining.pop_front().unwrap();
            run.result(peer.id, "running", start, &peer.reason, 0);
            changes.send_replace(Some(run.clone()));
            batch.push(peer.id);
        }
        let mut jobs = tokio::task::JoinSet::new();
        for id in batch {
            let serve = id == Id::Build && run.browser_required();
            let repo = run.path.clone();
            let next = signals.clone();
            let cancellation = cancel.clone();
            let checkout = copy.clone();
            let deps = cache.clone();
            jobs.spawn_blocking(move || {
                let empty = Signals::default();
                let candidate = next.as_ref().as_ref().unwrap_or(&empty);
                let mut retries = 0;
                let mut execution = Execution {
                    regression: Some(id) == first,
                    ..Default::default()
                };
                loop {
                    let mut log = String::new();
                    let result = check(
                        &checkout,
                        Path::new(&repo),
                        id,
                        candidate,
                        serve,
                        &cancellation,
                        &mut log,
                        &deps,
                        &mut execution,
                    );
                    if matches!(result, Err(Failure::Transient))
                        && retries == 0
                        && !*cancellation.borrow()
                    {
                        retries += 1;
                        std::thread::sleep(std::time::Duration::from_millis(250));
                        continue;
                    }
                    return (id, result, log, retries, execution);
                }
            });
        }
        // Drain both children. An infrastructure error must never send a
        // concurrent assertion failure to Coding as if verification completed.
        let mut failed = false;
        let mut blocked = None;
        while let Some(job) = jobs.join_next().await {
            let (id, outcome, log, retries, execution) = job.map_err(|_| WORKER)?;
            let rows = &mut run
                .turns
                .last_mut()
                .and_then(|t| t.evidence.as_mut())
                .ok_or(STALE)?
                .results;
            rows.iter_mut().find(|r| r.id == id).ok_or(STALE)?.execution = Some(execution);
            match outcome {
                Ok((workspace, covered)) => {
                    if let Some(target) = covered.filter(|target| {
                        pinned_source(id) && remaining.iter().any(|p| p.id == *target)
                    }) {
                        remaining.retain(|p| p.id != target);
                        let covered = rows
                            .iter_mut()
                            .find(|r| r.id == target && r.status == "pending")
                            .ok_or(STALE)?;
                        covered.status = "passed".into();
                        covered.detail = format!("Verified by {id:?} on this candidate.");
                        covered.execution = Some(Execution {
                            covered_by: Some(id),
                            ..Default::default()
                        });
                    }
                    run.result(id, "passed", start, &log, retries);
                    if id == Id::Build {
                        build = workspace;
                    }
                }
                Err(Failure::Test) => {
                    run.result(id, "failed", start, &log, retries);
                    failed = true;
                }
                Err(failure) => {
                    let message = match failure {
                        Failure::Stop(message) => message,
                        _ => WORKER,
                    };
                    let status = match message {
                        checks::CANCEL => "cancelled",
                        checks::TIMEOUT => "timeout",
                        _ => "blocked",
                    };
                    run.result(id, status, start, &format!("{message}\n{log}"), retries);
                    blocked.get_or_insert(message);
                }
            }
            changes.send_replace(Some(run.clone()));
        }
        if let Some(message) = blocked {
            return Err(message);
        }
        if failed {
            return Ok((Arc::try_unwrap(copy).map_err(|_| WORKER)?, None, true));
        }
    }
    Ok((Arc::try_unwrap(copy).map_err(|_| WORKER)?, build, false))
}

#[test]
fn parallel_failures_share_one_repair_with_original_evidence_retained() {
    let mut run = super::tests::run(String::new());
    run.base = "base".into();
    run.tree = "checked".into();
    run.check = Check::Auto;
    let signals = Signals::default();
    run.pin(&signals).unwrap();
    run.begin(Role::Testing, "test");
    let mut plan = signals.plan(&[], &[]);
    for item in &mut plan {
        if matches!(item.id, Id::Npm | Id::Build) {
            item.required = true;
            item.applicable = true;
        }
    }
    run.begin_checks(plan).unwrap();
    run.result(
        Id::Npm,
        "failed",
        Instant::now(),
        "$ npm test\n✔ other case (4.2ms)\nAssertionError: missing label",
        0,
    );
    run.result(
        Id::Build,
        "failed",
        Instant::now(),
        "$ npm run build\napp.ts(23,1): error TS1234",
        0,
    );
    let mut stale = run.clone();
    stale.tree = "changed".into();
    assert!(stale.runner_failure().is_err());
    let brief = run.runner_failure().unwrap();
    assert!(brief.contains("AssertionError: missing label") && brief.contains("app.ts(23,1)"));
    assert!(!brief.contains("other case"));
    assert!(run.checks.contains("other case"));
    assert!(!run.can_approve());
}
