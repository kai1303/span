// Keep the App Server turn open while Factory verifies immutable Git snapshots.
// The agent supplies a summary and browser steps, never a command or verdict.
use super::{
    agents::Role,
    dispatch,
    git::Checkout,
    native,
    tools::Tools,
    verification::STALE,
    worker::{self, Runner},
    Check, Run, Stage,
};
use crate::codex::Session;
use serde_json::{json, Value};
use std::time::Instant;
use tempfile::TempDir;

type Result<T> = std::result::Result<T, &'static str>;
pub(super) struct Flow<'a> {
    runner: &'a Runner<'a>,
    copy: Option<Checkout>,
    staged: Option<native::Implementation>,
    initial: usize,
    resumed: bool,
    preview: Option<TempDir>,
    snapshot: Option<TempDir>,
    browser_started: Option<Instant>,
    passed: bool,
    unchanged: bool,
}

pub(super) async fn execute(
    run: &mut Run,
    runner: &Runner<'_>,
    copy: Checkout,
    staged: Option<native::Implementation>,
    resumed: bool,
    mut session: Session,
) -> Result<Option<Checkout>> {
    let mut flow = Flow {
        initial: run.turns.len().checked_sub(1).ok_or(STALE)?,
        runner,
        copy: Some(copy),
        staged,
        resumed,
        preview: None,
        snapshot: None,
        browser_started: None,
        passed: false,
        unchanged: false,
    };
    let answer = dispatch::stream(&mut session, run, runner.changes, true, Some(&mut flow)).await?;
    drop(session);
    if flow.unchanged {
        return Ok(None);
    }
    if !flow.passed || run.stage != Stage::Checking {
        run.finish_turn(&answer);
        return Err(
            "Implementation stopped before the required Factory checks and recordings passed.",
        );
    }
    let copy = flow.copy.take().ok_or(STALE)?;
    // The agent retains its isolated writable root until turn/completed. Even
    // a late edit after successful recordings must invalidate that evidence.
    let (copy, patch, tree) = tokio::task::spawn_blocking(move || {
        let (patch, tree) = copy.inspect()?;
        Ok::<_, &'static str>((copy, patch, tree))
    })
    .await
    .map_err(|_| STALE)??;
    if tree != run.tree || patch != run.patch {
        return Err("Files changed after verification. A fresh check is required before Review.");
    }
    // The recorded facts take precedence over the agent's closing message.
    let facts = worker::check_summary(run)?;
    run.finish_turn(&format!("{facts}\n\n{answer}"));
    Ok(Some(copy))
}

impl Flow<'_> {
    fn bind(&self, run: &mut Run, session: &mut Session) -> Result<()> {
        let t = run.turns.last_mut().ok_or(STALE)?;
        let (id, steering) = session.factory_channel();
        t.steering = Some(steering);
        t.thread_id = Some(id);
        t.verified_worker = true;
        t.implementation_visit = Some(self.initial);
        t.automated = false;
        Ok(())
    }

    fn repair(&mut self, run: &mut Run, session: &mut Session, diagnostic: &str) -> Result<()> {
        if run
            .profiles
            .get(&Role::Testing)
            .is_some_and(|p| !p.enabled("request_changes"))
        {
            return Err("Testing repair requests are disabled.");
        }
        if run.check != Check::Auto {
            run.finish_turn(diagnostic);
        }
        let feedback = if run.check == Check::Auto {
            run.runner_failure()?
        } else {
            diagnostic.to_owned()
        };
        worker::start_repair(run, self.runner.changes, feedback)?;
        self.bind(run, session)?;
        let mut tools = Tools::new(
            run,
            Role::Coding,
            &run.profiles[&Role::Coding],
            &self.copy.as_ref().ok_or(STALE)?.root,
        );
        tools.enable_checks();
        session
            .factory_tools
            .as_mut()
            .ok_or(STALE)?
            .change_phase(tools);
        self.snapshot = None;
        self.preview = None;
        self.passed = false;
        Ok(())
    }

    pub(super) async fn check(
        &mut self,
        run: &mut Run,
        session: &mut Session,
        summary: String,
    ) -> Result<Value> {
        if run.stage != Stage::Coding || self.passed || self.unchanged {
            return Err(STALE);
        }
        let tools = session.factory_tools.as_mut().ok_or(STALE)?;
        tools.calls += 1;
        if tools.decision.is_some() {
            return Err("Resolve the pending question before verification.");
        }
        let copy = self.copy.take().ok_or(STALE)?;
        if let Some(staged) = self.staged.as_ref() {
            if staged.ready(&copy.root).is_err() {
                self.copy = Some(copy);
                return Ok(
                    json!({"status":"incomplete","next":"Complete the approved implementation tasks in tasks.md. Preserve all IDs and descriptions, leave Testing tasks to Factory, then call run_checks again."}),
                );
            }
            let count = self.staged.take().ok_or(STALE)?.finish(&copy.root)?;
            run.event(&format!(
                "Spec Kit implementation ready · {count} tasks including verification"
            ));
        }
        run.summary = summary.clone();
        run.finish_turn(&summary);
        let Some((copy, build, failed)) = self
            .runner
            .check(run, copy, std::mem::take(&mut self.resumed), false)
            .await?
        else {
            self.unchanged = true;
            return Ok(
                json!({"status":"unchanged","next":"Finish now. No new changes were found."}),
            );
        };
        self.copy = Some(copy);
        self.bind(run, session)?;
        if failed {
            let diagnostic = super::coding::without_pass_lines(&run.checks);
            self.repair(run, session, &diagnostic)?;
            let failure = &run.repairs.last().ok_or(STALE)?.feedback;
            return Ok(
                json!({"status":"failed","diagnostic":failure,"protectedPaths":run.protected_paths,"next":"Repair the product within scope. Preserve tests and protected files. Call run_checks again in this turn."}),
            );
        }
        let browser = run.browser_required();
        run.turns.last_mut().ok_or(STALE)?.recording_required = browser;
        let test = run
            .profiles
            .get(&Role::Testing)
            .cloned()
            .unwrap_or_default();
        if browser && !test.enabled("run_playwright") {
            return Err("Enable browser recording for Testing to verify this UI change.");
        }
        let checks = super::coding::without_pass_lines(&run.checks);
        let mut result = json!({
            "status":"passed", "tree":run.tree, "browserRequired":browser,
            "checks":&checks[..checks.floor_char_boundary(checks.len().min(6000))],
            "shortened":checks.len()>6000
        });
        if browser {
            let copy = self.copy.take().ok_or(STALE)?;
            let (copy, snapshot) =
                tokio::task::spawn_blocking(move || copy.snapshot().map(|dir| (copy, dir)))
                    .await
                    .map_err(|_| STALE)??;
            self.copy = Some(copy);
            let mut testing = Tools::new(run, Role::Testing, &test, snapshot.path());
            testing.preview = build.as_ref().map(|d| d.path().to_owned());
            result["preview"] = json!(if build.is_some() {
                "production dist, use index.html"
            } else {
                "static files in the candidate snapshot"
            });
            result["next"]=json!("Use run_playwright now with a synthetic offline flow. Finish only after the recording passes. No further edits unless Factory reports a product failure.");
            session
                .factory_tools
                .as_mut()
                .ok_or(STALE)?
                .change_phase(testing);
            self.preview = build;
            self.snapshot = Some(snapshot);
            self.browser_started = Some(Instant::now());
            run.event("Planning and recording browser checks");
        } else {
            self.passed = true;
            result["next"] = json!("Finish now with a brief summary. No further changes.");
        }
        Ok(result)
    }

    pub(super) fn recorded(&mut self, run: &mut Run, session: &mut Session) -> Result<()> {
        let tools = session.factory_tools.as_mut().ok_or(STALE)?;
        if tools.correction_pending() {
            return Ok(());
        }
        let started = self.browser_started.take().ok_or(STALE)?;
        dispatch::attach_recordings(run, tools);
        let status = tools.browser_result;
        if run.check == Check::Auto {
            if status != Some("passed") {
                run.recording_plan =
                    tools
                        .replay_args
                        .take()
                        .zip(run.verification.as_ref())
                        .map(|(args, v)| super::browser::Replay {
                            tree: run.tree.clone(),
                            generation: v.generation,
                            args,
                        });
            }
            run.recording_result(started, status)?;
        }
        match status{
            Some("passed")=>{ self.passed=true; Ok(()) }
            Some("failed")=>self.repair(run,session,"A recorded browser assertion failed. Preserve the assertion and repair the defect."),
            _=>Err("Browser verification was interrupted. Check the saved recording and retry.")
        }
    }
}
