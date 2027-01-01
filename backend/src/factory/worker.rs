use super::{
    agents::Role,
    dispatch::{self, report},
};
use super::{autonomous, checks, git, native, repair, spec_kit, verification, Check, Run, Stage};
use serde_json::{json, Value};
use tokio::{
    sync::watch,
    task::spawn_blocking,
    time::{timeout, Duration},
};

type Result<T> = std::result::Result<T, &'static str>;
pub(super) type Persistence<'a> = Option<(&'a super::Factory, &'a super::Runtime)>;
pub(super) type Updates = watch::Sender<Option<Run>>;
const FAILURE: &str = "The local worker stopped unexpectedly.";

pub(super) fn unchanged(run: &mut Run) -> Result<()> {
    if run.review_block.is_some() {
        return Err("The checked patch is unchanged. Review still needs your input.");
    }
    if run.repair_paused {
        return Err(repair::CONFLICT);
    }
    run.stage = Stage::Review;
    run.event("The checked patch is unchanged.");
    Ok(())
}

fn publish(run: &mut Run, changes: &Updates, stage: Stage, message: &str) {
    run.stage = stage;
    run.event(message);
    changes.send_replace(Some(run.clone()));
}

async fn coding_output(
    session: &mut crate::codex::Session,
    run: &mut Run,
    changes: &Updates,
) -> Result<()> {
    let output = dispatch::output(session, run, changes, true).await?;
    run.summary = output[..output.floor_char_boundary(8192.min(output.len()))].to_owned();
    run.finish_turn(&output);
    Ok(())
}

pub(super) fn remote_setup_failed(run: &mut Run, reason: String) -> Result<()> {
    run.error = reason;
    if let Some(kit) = run
        .spec_kit
        .as_mut()
        .filter(|_| run.tree.is_empty() && run.patch.is_empty() && run.feature_head.is_none())
    {
        kit.approved = None;
        run.stage = Stage::SpecReview;
        run.event(&run.error.clone());
        return Ok(());
    }
    Err(super::remote::FAILED)
}

async fn implement(
    run: &mut Run,
    prompt: Value,
    changes: &Updates,
    cancel: watch::Receiver<bool>,
    remote: Option<crate::sync::github::Source>,
    persistence: Persistence<'_>,
) -> Result<()> {
    if run.remote_job.is_some() {
        super::remote::reattach(run, changes, persistence).await?;
        return commit_candidate(run, None).await;
    }
    if let Some(source) = remote {
        let stage = run.stage;
        publish(
            run,
            changes,
            stage,
            &format!("Preparing {} · cloning from GitHub if missing", source.slug),
        );
        run.path = super::checkout::resolve(source).await?;
        publish(run, changes, stage, "Local GitHub checkout ready");
    }
    let path = run.path.clone();
    let auto = run.check == Check::Auto;
    let scope = super::intake_discovery::scope(run, &prompt);
    let (copy, signals, discovery) = spawn_blocking(move || {
        let copy = git::Checkout::prepare(&path)?;
        let signals = auto
            .then(|| verification::Signals::read(&copy.root))
            .transpose()?;
        let discovery = signals
            .as_ref()
            .zip(scope.as_deref())
            .and_then(|(base, text)| super::intake_discovery::build(&copy.root, base, text));
        Ok::<_, &'static str>((copy, signals, discovery))
    })
    .await
    .map_err(|_| FAILURE)??;
    if !run.base.is_empty() && run.base != copy.base {
        return Err(
            "Repository HEAD changed after planning. Start a new run to review the new base.",
        );
    }
    run.base = copy.base.clone();
    if let Some(base) = &signals {
        run.pin(base)?;
    }
    let mut prompt = prompt;
    if prompt["phase"] == "continue" {
        run.summary.clear();
    }
    if run.stage == Stage::Planning {
        if let Some(map) = discovery {
            prompt["specKit"]["discovery"] = map;
        }
        let tasks = prompt["specKit"]["phase"] == "tasks";
        let package = prompt["specKit"]["designAgreed"] == true;
        let from_summary = prompt["specKit"]["fromSummary"] == true;
        let input = prompt["specKit"]["feedback"]
            .as_str()
            .filter(|s| !s.is_empty())
            .or_else(|| {
                prompt["specKit"]["intake"]
                    .as_str()
                    .filter(|s| !s.is_empty())
            })
            .unwrap_or(&run.title)
            .to_owned();
        run.begin(
            Role::Intake,
            if from_summary {
                "Prepare the specification, plan and tasks"
            } else if tasks {
                "Prepare tasks for the agreed design"
            } else {
                &input
            },
        );
        publish(
            run,
            changes,
            Stage::Planning,
            if tasks {
                "Generating implementation tasks"
            } else if package {
                "Preparing the specification, plan and tasks"
            } else {
                "Discussing the design"
            },
        );
        let draft =
            super::intake::prepare(run, changes, &copy.root, prompt, signals.as_ref()).await?;
        let kit = run.spec_kit.as_mut().ok_or(FAILURE)?;
        let answer = kit.record_intake(&draft)?;
        let ready = kit.tasks_ready();
        run.finish_turn(&answer);
        run.turns.last_mut().ok_or(FAILURE)?.triage_reply = true;
        run.stage = Stage::SpecReview;
        run.event(if ready {
            "Tasks ready for review"
        } else {
            "Design ready for discussion"
        });
        // The entire planning snapshot is discarded, including any stray edits.
        return Ok(());
    }
    let continuing = matches!(
        prompt["phase"].as_str(),
        Some("continue" | "retest" | "retry_review")
    );
    let host = super::remote::destination(run, continuing)?;
    if let Some(host) = host.as_deref().filter(|_| !continuing) {
        if let Err(reason) = super::remote::preflight(host, run).await {
            return remote_setup_failed(run, reason);
        }
    }
    let copy = if continuing {
        let (patch, tree) = (run.patch.clone(), run.tree.clone());
        spawn_blocking(move || {
            copy.restore(&patch, &tree)?;
            Ok::<_, &'static str>(copy)
        })
        .await
        .map_err(|_| FAILURE)??
    } else {
        copy
    };
    let direct_brief = if continuing {
        run.turns
            .iter()
            .rev()
            .find(|t| t.role == Role::Intake && run.spec_kit.is_none())
            .map(|t| t.output.clone())
    } else if run.spec_kit.is_none() {
        run.begin(Role::Intake, &run.title.clone());
        publish(
            run,
            changes,
            Stage::Preparing,
            "Intake is inspecting the ticket",
        );
        let mut task = prompt.clone();
        task["phase"] = json!("intake");
        let brief = report(run, changes, &copy.root, task).await?;
        run.finish_turn(&brief);
        prompt["intake"] = json!(brief);
        Some(brief)
    } else {
        None
    };
    let snapshot = run.clone();
    let (mut copy, target) = spawn_blocking(move || {
        let mut copy = copy;
        let target = copy.link(&snapshot)?;
        Ok::<_, &'static str>((copy, target))
    })
    .await
    .map_err(|_| FAILURE)??;
    if run.feature_head.is_none() {
        run.branch = format!("span/{}", run.id);
        run.base_branch = target;
        run.feature_head = Some(run.base.clone());
        run.event(&format!("Coding worktree ready on {}", run.branch));
    }
    let job = Job {
        prompt,
        direct_brief,
    };
    if let Some(host) = host {
        if signals.is_none() {
            let pristine = copy.snapshot()?;
            verification::Signals::read(pristine.path())?;
        }
        run.event("Using remote worker for Coding, Testing and Review");
        changes.send_replace(Some(run.clone()));
        super::remote::candidate(&host, run, job, changes, persistence).await?;
        copy.release_for_review();
        return checkpoint(run, copy).await;
    }
    candidate(run, job, changes, cancel, copy, signals, persistence).await
}

#[derive(serde::Serialize, serde::Deserialize)]
pub(super) struct Job {
    pub prompt: Value,
    pub direct_brief: Option<String>,
}

pub(super) async fn candidate(
    run: &mut Run,
    job: Job,
    changes: &Updates,
    cancel: watch::Receiver<bool>,
    mut copy: git::Checkout,
    signals: Option<verification::Signals>,
    persistence: Persistence<'_>,
) -> Result<()> {
    let Job {
        mut prompt,
        direct_brief,
    } = job;
    let auto = run.check == Check::Auto;
    // Rebuild from the pinned revision on every resume, including a Testing-only rerun.
    let verification_tasks = match &run.spec_kit {
        Some(kit) => native::verification_tasks(kit.approved_tasks()?),
        None => Default::default(),
    };
    let task_ids = verification_tasks
        .keys()
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    let mut verification = (prompt["phase"] == "retest").then(|| prompt["question"].clone());
    let retry_review = prompt["phase"] == "retry_review";
    let continuing = prompt["phase"] == "continue" || verification.is_some() || retry_review;
    if !continuing {
        run.begin(Role::Coding, &run.title.clone());
    }
    let mut retry_plan = verification
        .as_ref()
        .and_then(|_| run.recording_retry_plan().cloned());
    if verification.is_none() && !retry_review {
        publish(run, changes, Stage::Coding, "Starting Codex App Server");
    }
    let mut staged = None;
    if run.spec_kit.is_some() && !continuing {
        let approved = prompt["specKit"]
            .as_object_mut()
            .and_then(|kit| kit.remove("approved"))
            .ok_or(FAILURE)?;
        if let Some(base) = signals.as_ref() {
            let pinned = super::coding::pinned(base, &approved["documents"]);
            if !pinned.is_empty() {
                prompt["pinnedSuites"] = json!(pinned);
            }
        }
        if !verification_tasks.is_empty() {
            prompt["verificationTasks"] = json!(verification_tasks);
        }
        let (next, prepared) = spawn_blocking(move || {
            let staged = native::Implementation::stage(&copy.root, &approved["documents"])?;
            Ok::<_, &'static str>((copy, staged))
        })
        .await
        .map_err(|_| FAILURE)??;
        copy = next;
        staged = Some(prepared);
    }
    let deps = std::sync::Arc::new(super::provision::Cache::default());
    let runner = Runner {
        changes,
        signals: signals.as_ref(),
        cancel: &cancel,
        deps: &deps,
    };
    let mut coding = (verification.is_none() && !retry_review).then_some(prompt);
    if retry_review {
        let (next, finding) =
            review_candidate(run, changes, copy, direct_brief.as_deref(), None).await?;
        copy = next;
        let Some(feedback) = finding else {
            return checkpoint(run, copy).await;
        };
        coding = Some(start_repair(run, changes, feedback)?);
    }
    let mut restored = continuing && !retry_review;
    loop {
        let resumed = std::mem::take(&mut restored);
        let mut checked = false;
        if let Some(task) = coding.take() {
            let skill = staged
                .as_ref()
                .map(|s| ("speckit-implement", s.skill.as_path()));
            let mut session =
                dispatch::start(run, changes, Role::Coding, &copy.root, task, skill).await?;
            if run.continuous_implementation {
                let Some(next) = super::implementation::execute(
                    run,
                    &runner,
                    copy,
                    staged.take(),
                    resumed,
                    session,
                )
                .await?
                else {
                    return Ok(());
                };
                copy = next;
                checked = true;
            } else {
                coding_output(&mut session, run, changes).await?;
                drop(session);
                if let Some(staged) = staged.take() {
                    let root = copy.root.clone();
                    let count = spawn_blocking(move || staged.finish(&root))
                        .await
                        .map_err(|_| FAILURE)??;
                    if verification_tasks.is_empty() {
                        run.event(&format!("Spec Kit checklist complete · {count}/{count}"));
                    } else {
                        run.event(&format!(
                            "Coding completed {} of {count} tasks · Testing will verify {task_ids}",
                            count - verification_tasks.len()
                        ));
                    }
                }
            }
        }
        let finding = if checked {
            None
        } else {
            let request = verification.take();
            let Some((next, build, failed)) =
                runner.check(run, copy, resumed, request.is_some()).await?
            else {
                return Ok(());
            };
            copy = next;
            // Testing plans against the finished candidate. Only an explicit retry
            // on the same verified tree may use saved steps, once, before any repair.
            let browser = run.browser_required();
            run.turns.last_mut().ok_or(FAILURE)?.recording_required = browser;
            let replay = retry_plan.take();
            let finding = if auto && failed {
                Some(run.runner_failure()?)
            } else if failed || (browser && replay.is_none()) {
                let reason = if failed {
                    "Diagnosing failed checks"
                } else {
                    "Planning and recording browser checks"
                };
                publish(run, changes, Stage::Checking, reason);
                let (next, snapshot) =
                    spawn_blocking(move || copy.snapshot().map(|root| (copy, root)))
                        .await
                        .map_err(|_| FAILURE)??;
                copy = next;
                let mut task = json!({
                    "phase":"testing", "title":run.title, "check":run.check, "failed":failed,
                    "patch":run.patch, "checks":super::coding::without_pass_lines(&run.checks), "candidate":run.tree,
                    "runner":"Span", "browserRequired":browser, "reason":reason
                });
                // The shared thread already has the edit history. Provide the
                // candidate identity and runner evidence, leaving the complete
                // patch accessible via get_artifact. Always send it to Review.
                if run.shared_implementation
                    && run
                        .profiles
                        .get(&Role::Testing)
                        .is_some_and(|p| p.enabled("get_artifact") && p.enabled("source"))
                {
                    task.as_object_mut().unwrap().remove("patch");
                    task["changes"] = json!(
                    "Use the current snapshot for focused reads and get_artifact for the patch."
                );
                }
                if let Some(question) = request {
                    task["verificationRequest"] = question;
                }
                if !verification_tasks.is_empty() {
                    if run
                        .profiles
                        .get(&Role::Testing)
                        .is_some_and(|p| !p.enabled("get_spec"))
                    {
                        return Err(
                            "Testing needs specification access to verify the approved tasks.",
                        );
                    }
                    task["verificationTasks"] = json!(verification_tasks);
                }
                if let Some(brief) = &direct_brief {
                    task["intake"] = json!(brief);
                }
                let preview = build.as_ref().map(|dir| dir.path().to_owned());
                if preview.is_some() {
                    task["preview"] =
                        json!("Serve entries relative to production dist, e.g. index.html.");
                }
                let raw = dispatch::testing(run, changes, snapshot.path(), preview, task).await?;
                repair::testing(run, &raw, failed)?
            } else {
                if browser {
                    publish(run, changes, Stage::Checking, "Recording the browser check");
                    let (next, snapshot) =
                        spawn_blocking(move || copy.snapshot().map(|root| (copy, root)))
                            .await
                            .map_err(|_| FAILURE)??;
                    copy = next;
                    let preview = build.as_ref().map(|dir| dir.path().to_owned());
                    dispatch::record_browser(
                        run,
                        changes,
                        snapshot.path(),
                        preview,
                        replay.ok_or(FAILURE)?,
                    )
                    .await?;
                }
                None
            };
            drop(build);
            finding
        };
        let feedback = if let Some(failure) = finding {
            Some(failure)
        } else {
            if !verification_tasks.is_empty() {
                run.verify_tasks(&verification_tasks)?;
                run.event(&format!("Testing verified {task_ids}"));
            }
            if run.turns.last().is_some_and(|t| t.elapsed_ms.is_none()) {
                finish_checks(run, &task_ids)?;
            }
            run.stamp();
            run.begin(
                Role::Review,
                "Review the checked changes and report any issues.",
            );
            run.stage = Stage::Verifying;
            run.event(if direct_brief.is_some() {
                "Comparing the checked patch with the intake brief"
            } else {
                "Comparing the checked patch with the approved specification"
            });
            let (next, finding) =
                review_candidate(run, changes, copy, direct_brief.as_deref(), persistence).await?;
            copy = next;
            finding
        };
        let Some(feedback) = feedback else { break };
        coding = Some(start_repair(run, changes, feedback)?);
    }
    checkpoint(run, copy).await
}

async fn review_candidate(
    run: &mut Run,
    changes: &Updates,
    mut copy: git::Checkout,
    direct_brief: Option<&str>,
    persistence: Persistence<'_>,
) -> Result<(git::Checkout, Option<String>)> {
    let mut task = if run.spec_kit.is_some() {
        spec_kit::review_prompt(run)?
    } else {
        json!({"phase":"review","intake":direct_brief,"patch":run.patch})
    };
    let lessons = super::lesson_outcome::input(run);
    task["lessonReview"] = lessons;
    run.attach_testing(&mut task)?;
    let (next, paths) = spawn_blocking(move || {
        copy.release_for_review();
        let paths = copy.changed_paths(&copy.base)?;
        Ok::<_, &'static str>((copy, paths))
    })
    .await
    .map_err(|_| FAILURE)??;
    if super::remote::on_worker() && run.turns.last().is_some_and(|t| t.role == Role::Review) {
        super::remote::save(run).await?;
    } else if let Some((factory, runtime)) = persistence {
        factory.save_testing(runtime, run, changes).await?;
    }
    task["reviewFocus"] = super::review::focus(run, &paths);
    task["changedFiles"] = json!(paths);
    let (mut next, raw) = if run.profiles.get(&Role::Review).is_some_and(|p| p.claude()) {
        (
            next,
            super::claude_review::report(run, changes, task).await?,
        )
    } else {
        let (next, review) = spawn_blocking(move || next.snapshot().map(|root| (next, root)))
            .await
            .map_err(|_| FAILURE)??;
        (next, report(run, changes, review.path(), task).await?)
    };
    let finding = repair::review(run, &raw)?;
    if finding.is_none() {
        run.stamp();
    } else {
        // Only a requested repair needs a writable checkout again.
        let mut candidate = run.clone();
        if super::remote::on_worker() {
            candidate.github = None;
            candidate.feature_head = Some(candidate.base.clone());
        }
        next = spawn_blocking(move || next.link(&candidate).map(|_| next))
            .await
            .map_err(|_| FAILURE)??;
    }
    Ok((next, finding))
}

pub(super) fn start_repair(run: &mut Run, changes: &Updates, feedback: String) -> Result<Value> {
    let source = if run.stage == Stage::Checking {
        "Test failure"
    } else {
        "Review findings"
    };
    let input = feedback.clone();
    let prompt = repair::next(run, feedback)?;
    // A failed or conflicting repair must leave the previous patch editable,
    // never approvable. Only a newly accepted candidate clears this flag.
    run.repair_paused = true;
    run.begin(Role::Coding, &input);
    let attempt = run.repairs.len();
    publish(
        run,
        changes,
        Stage::Coding,
        &format!(
            "{source} · Automatic repair {attempt} of {}",
            run.repair_limit()
        ),
    );
    Ok(prompt)
}

async fn checkpoint(run: &mut Run, copy: git::Checkout) -> Result<()> {
    // Only the coordinator advances its feature branch. It replays the
    // patch into a private index and validates all transferred recordings.
    if super::remote::on_worker() {
        return Ok(());
    }
    if run.check == Check::Auto && !run.approval_evidence() {
        return Err(verification::STALE);
    }
    commit_candidate(run, Some(copy)).await
}
async fn commit_candidate(run: &mut Run, copy: Option<git::Checkout>) -> Result<()> {
    let candidate = run.clone();
    let head = spawn_blocking(move || {
        drop(copy);
        git::checkpoint(&candidate)
    })
    .await
    .map_err(|_| FAILURE)??;
    run.feature_head = Some(head);
    run.stage = Stage::Review;
    run.event("Checks passed. Ready for review.");
    Ok(())
}

pub(super) fn delivery_input(run: &Run) -> Result<Value> {
    if !run.approval_evidence() {
        return Err(verification::STALE);
    }
    let evidence = |role| {
        run.turns
            .iter()
            .rev()
            .find(|t| {
                t.role == role && !t.test_plan && !t.discussion && t.attempt == run.repairs.len()
            })
            .map(|t| t.output.trim())
            .filter(|s| !s.is_empty())
    };
    evidence(Role::Review).ok_or("Missing review for this candidate.")?;
    let testing = evidence(Role::Testing).ok_or("Missing test report for this candidate.")?;
    Ok(json!({
        "check":run.check, "testingReport":testing
    }))
}

pub(super) fn finish_checks(run: &mut Run, task_ids: &str) -> Result<()> {
    let mut summary = check_summary(run)?;
    if run.browser_required() && run.check != Check::Auto {
        summary.push_str(" Browser check passed.");
    }
    if !task_ids.is_empty() {
        summary.push_str(&format!(" Verified {task_ids}."));
    }
    run.finish_turn(&summary);
    Ok(())
}

// Use only trusted runner metadata for public notes. Raw logs, untrusted model
// output, local recording paths and repository content stay in the conversation.
pub(super) fn check_summary(run: &Run) -> Result<String> {
    if run.checks.trim().is_empty() {
        return Err(verification::STALE);
    }
    Ok(match run.check {
        Check::Patch => "Git patch check passed. No runtime suite selected.".into(),
        Check::Node => "Git patch check and node --test passed.".into(),
        Check::Npm => "Git patch check and npm test passed.".into(),
        Check::Auto => {
            let test = run
                .turns
                .iter()
                .rev()
                .find(|t| {
                    t.role == Role::Testing
                        && !t.discussion
                        && !t.test_plan
                        && t.attempt == run.repairs.len()
                })
                .ok_or(verification::STALE)?;
            let evidence = test.evidence.as_ref().ok_or(verification::STALE)?;
            if evidence.tree != run.tree
                || run
                    .verification
                    .as_ref()
                    .is_none_or(|v| v.generation != evidence.generation)
                || evidence.plan.iter().filter(|p| p.required).any(|p| {
                    !evidence.results.iter().any(|r| {
                        r.id == p.id
                            && r.status == "passed"
                            && r.tree == run.tree
                            && r.generation == evidence.generation
                    })
                })
            {
                return Err(verification::STALE);
            }
            let passed = evidence
                .results
                .iter()
                .filter(|r| r.status == "passed")
                .map(|r| format!("{:?}", r.id))
                .collect::<Vec<_>>();
            if passed.is_empty() {
                return Err(verification::STALE);
            }
            let recordings = if evidence
                .plan
                .iter()
                .any(|p| p.id == verification::Id::Browser && p.required)
            {
                if !super::browser::recorded(test) {
                    return Err(verification::STALE);
                }
                " Recorded on desktop and mobile in light and dark modes."
            } else {
                ""
            };
            format!(
                "{} checks passed · {}.{recordings}",
                passed.len(),
                passed.join(", ")
            )
        }
    })
}

fn delivery(run: &mut Run, changes: &Updates) -> Result<()> {
    if run.stage != Stage::Approving {
        return Err("Delivery requires approval.");
    }
    delivery_input(run)?;
    let summary = check_summary(run)?;
    let files = run
        .patch
        .lines()
        .filter(|line| line.starts_with("diff --git "))
        .count();
    let count = if files == 1 {
        "1 file".into()
    } else {
        format!("{files} files")
    };
    let title = run
        .title
        .chars()
        .filter(|c| !c.is_control())
        .take(180)
        .map(|c| {
            if c.is_alphanumeric() || " -_.,()/".contains(c) {
                c
            } else {
                ' '
            }
        })
        .collect::<String>();
    let notes = format!("## {title}\n\n{count} changed.\n\n## Verification\n\n{summary}\n\nIndependent review completed for the checked candidate.");
    run.begin(Role::Delivery, "Prepare the approved change for delivery.");
    run.turns.last_mut().ok_or(FAILURE)?.automated = true;
    publish(
        run,
        changes,
        Stage::Approving,
        "Preparing the approved changes",
    );
    run.finish_turn(&notes);
    Ok(())
}

pub(super) async fn discuss(
    run: &mut Run,
    input: &Value,
    changes: &Updates,
    cancel: &mut watch::Receiver<bool>,
) -> bool {
    // Route before opening an SSH discussion. The normal checkout restoration,
    // path protections, fresh Testing and independent Review still run.
    if !*cancel.borrow() {
        if super::coding::direct_edit(run, input) {
            return dispatch::handoff(
                run,
                changes,
                false,
                "Applying your edit in the isolated checkout.",
            )
            .unwrap_or(false);
        }
        if let Some(reply) = super::coding::direct_rerun(run, input) {
            return dispatch::handoff(run, changes, true, reply).unwrap_or(false);
        }
    }
    let discussion = async {
        if let Some(host) = super::remote::destination(run, true)? {
            super::remote::discussion(&host, run, input, changes).await
        } else {
            dispatch::discuss(run, changes, input).await
        }
    };
    let result = tokio::select! {
        biased;
        _ = cancel.changed() => Err("Conversation cancelled."),
        result = timeout(Duration::from_secs(120), discussion) =>
            result.unwrap_or(Err("Conversation timed out.")),
    };
    result.unwrap_or_else(|error| {
        run.finish_pending(error);
        false
    })
}

pub(super) async fn execute(
    mut run: Run,
    prompt: Option<Value>,
    mut cancel: watch::Receiver<bool>,
    changes: &Updates,
    remote: Option<crate::sync::github::Source>,
    publisher: Option<crate::sync::github::Source>,
    persistence: Persistence<'_>,
) -> Run {
    if let Some(prompt) = prompt {
        let previous = (prompt["phase"] == "continue")
            .then(|| (run.tree.clone(), run.summary.clone(), run.review_block));
        let check_cancel = cancel.clone();
        let stopping = run.remote_job.as_ref().is_some_and(|j| j.stopping) || *cancel.borrow();
        let mut result = if stopping {
            None
        } else {
            let task = implement(&mut run, prompt, changes, check_cancel, remote, persistence);
            tokio::pin!(task);
            let mut local_timeout = true;
            loop {
                tokio::select! {
                    biased;
                    _=cancel.changed()=>break None,
                    result=&mut task=>break Some(result),
                    _=tokio::time::sleep(Duration::from_secs(1800)),if local_timeout=>{
                        // The detached owner enforces the execution deadline. Laptop sleep
                        // must never expire a completed result waiting to be collected.
                        if changes.borrow().as_ref().is_some_and(|r|r.remote_job.is_some()){local_timeout=false}
                        else{break Some(Err("Run exceeded 30 minutes."))}
                    }
                }
            }
        };
        if result.is_none() && run.remote_job.is_some() {
            if let Err(error) = super::remote::stop(&mut run, changes).await {
                result = Some(Err(error))
            }
        }
        if let Some((tree, summary, block)) = previous {
            if tree == run.tree && block == run.review_block {
                run.summary = summary;
                // No new candidate was published. Preserve the checked patch on startup failure.
                if let Some(Err(error)) =
                    result.filter(|_| !run.checks.is_empty() && !run.repair_paused)
                {
                    run.event(error);
                    if block.is_some() {
                        run.stopped_at = Some(Stage::Verifying);
                    } else {
                        run.finish_pending(error);
                        run.stage = Stage::Review;
                        return run;
                    }
                }
            }
        }
        match result {
            Some(Ok(())) => (),
            Some(Err(error)) => {
                if run.repair_paused {
                    if let Some(previous) = run.repairs.last().filter(|a| a.tree == run.tree) {
                        run.summary.clone_from(&previous.summary);
                    }
                }
                if error != super::remote::FAILED || run.error.is_empty() {
                    run.error = error.into();
                }
                run.stopped_at.get_or_insert(run.stage);
                run.stage = Stage::Failed;
            }
            None => {
                run.stopped_at.get_or_insert(run.stage);
                run.stage = Stage::Cancelled;
                run.event("Cancelled");
            }
        }
    } else {
        if let Err(message) = delivery(&mut run, changes) {
            run.stage = Stage::Review;
            run.error = message.into();
            run.finish_turn(message);
            return run;
        }
        let copy = run.clone();
        match spawn_blocking(move || git::approve(&copy))
            .await
            .unwrap_or(Err(FAILURE))
        {
            Ok((branch, commit)) => {
                if let Some(source) = publisher {
                    publish(
                        &mut run,
                        changes,
                        Stage::Approving,
                        "Creating the pull request on GitHub",
                    );
                    match super::publication::create(&run, &source, &commit).await {
                        Ok(number) => run.pull_request = Some(number),
                        Err(error) => {
                            run.error = error.into();
                            run.stage = Stage::Review;
                            run.event(error);
                            return run;
                        }
                    }
                }
                run.commit = Some(commit);
                run.delivered_at = Some(chrono::Utc::now().timestamp_millis());
                run.branch = branch;
                run.stage = Stage::Approved;
                if let Some(number) = run.pull_request {
                    run.event(&format!("Created pull request #{number}"));
                } else {
                    run.event("Local branch ready");
                }
            }
            Err(error) => {
                run.error = error.into();
                run.stage = Stage::Review;
            }
        }
    }
    if (run.stage == Stage::Cancelled || (run.stage == Stage::Failed && run.patch.is_empty()))
        && run.feature_head.as_ref() == Some(&run.base)
    {
        let abandoned = run.clone();
        if matches!(
            spawn_blocking(move || git::cleanup(&abandoned)).await,
            Ok(Ok(()))
        ) {
            run.feature_head = None;
            run.branch.clear();
        }
    }
    if !run.error.is_empty() {
        run.interrupt_checks(&run.error.clone());
        run.finish_pending(&run.error.clone());
    }
    if run.stage == Stage::Cancelled {
        run.interrupt_checks(checks::CANCEL);
        run.finish_pending("Cancelled");
    }
    run
}

#[test]
fn delivery_requires_approval_and_uses_only_the_verified_summary() {
    let mut row = super::tests::run("fixture".into());
    row.patch = "diff --git a/foo b/foo\n+private change".into();
    row.tree = "candidate".into();
    row.checks = "Git patch check passed.\nprivate output".into();
    row.begin(Role::Testing, "test");
    row.turns[0].automated = true;
    finish_checks(&mut row, "").unwrap();
    row.begin(Role::Review, "review");
    row.finish_turn("private review");
    let (tx, _) = watch::channel(None);
    row.stage = Stage::Review;
    assert!(delivery(&mut row, &tx).is_err());
    row.stage = Stage::Approving;
    row.repair_paused = true;
    assert!(delivery(&mut row, &tx).is_err());
    row.repair_paused = false;
    delivery(&mut row, &tx).unwrap();
    let turn = row.turns.last().unwrap();
    assert!(turn.automated && turn.role == Role::Delivery && turn.thread_id.is_none());
    assert!(turn.output.contains("1 file changed") && turn.output.contains("No runtime suite"));
    assert!(!turn.output.contains("private"));
    assert!(row.commit.is_none() && row.pull_request.is_none());
}

#[test]
fn review_learning_remains_private_and_bound_to_the_candidate() {
    use super::{knowledge_trace, Board};
    let mut row = super::tests::run("fixture".into());
    row.tree = "candidate".into();
    row.stage = Stage::Review;
    row.begin(Role::Review, "review");
    repair::review(&mut row,r#"{"verdict":"pass","report":"No issues","lesson":"Check both boundary values to prevent off by one errors."}"#).unwrap();
    assert!(row.observation.is_some());
    let mut board = Board::default();
    board.runs.push(row);
    assert!(!serde_json::to_string(&board)
        .unwrap()
        .contains("boundary values"));
    let mut saved = serde_json::to_value(knowledge_trace::storage(&board)).unwrap();
    let restore = |v| {
        serde_json::from_value::<knowledge_trace::Stored>(v)
            .unwrap()
            .restore()
    };
    assert!(restore(saved.clone()).runs[0].observation.is_some());
    saved["runs"][0]["tree"] = json!("other");
    assert!(restore(saved).runs[0].observation.is_none());
}

pub(super) struct Runner<'a> {
    pub changes: &'a Updates,
    pub signals: Option<&'a verification::Signals>,
    pub cancel: &'a watch::Receiver<bool>,
    pub deps: &'a std::sync::Arc<super::provision::Cache>,
}
impl Runner<'_> {
    pub(super) async fn check(
        &self,
        run: &mut Run,
        mut copy: git::Checkout,
        resumed: bool,
        retest: bool,
    ) -> Result<Option<(git::Checkout, Option<tempfile::TempDir>, bool)>> {
        let changes = self.changes;
        let cancel = self.cancel;
        let auto = run.check == Check::Auto;
        let automatic = !resumed && !run.repairs.is_empty();
        let baseline = if resumed || automatic {
            run.tree.clone()
        } else {
            run.base.clone()
        };
        let (next, patch, tree, paths) = spawn_blocking(move || {
            let (patch, tree) = copy.inspect()?;
            let paths = copy.changed_paths(&baseline)?;
            Ok::<_, &'static str>((copy, patch, tree, paths))
        })
        .await
        .map_err(|_| FAILURE)??;
        copy = next;
        // Retesting verifies the restored snapshot even when its contents are unchanged.

        if retest && tree != run.tree {
            return Err("The candidate changed. Reopen the latest Testing visit.");
        }
        if automatic {
            repair::guard_paths(run, &paths)?;
            if run.repairs.iter().any(|a| a.tree == tree) {
                return Err(
                    "Automatic repair repeated a previous patch. Inspect the last failure.",
                );
            }
            let protect_tests = !run.protected_paths.is_empty()
                || run
                    .repairs
                    .last()
                    .is_some_and(|a| a.from == Stage::Checking);
            git::Checkout::guard_repair(&paths, protect_tests)?;
        } else if resumed {
            git::Checkout::guard_repair(&paths, false)?;
        }
        if !retest && resumed && run.tree == tree {
            unchanged(run)?;
            return Ok(None);
        }
        let protect = !retest && super::coding::protects_edits(run, resumed);
        let repaired_paths = automatic.then(|| paths.clone());
        let accept = |run: &mut Run| {
            if !retest {
                run.record_coding_files(&paths);
            }
            if protect {
                run.protected_paths.extend(paths);
            }
            run.repair_paused = false;
            run.review_block = None;
            run.observation = None;
            run.assessments.clear();
            run.checks.clear();
            if let Some(kit) = &mut run.spec_kit {
                kit.review.clear();
            }
            run.recording_plan = None;
            run.patch = patch;
            run.tree = tree;
        };
        // Legacy recovery keeps the old result on startup failure. Autonomous
        // accepts the replacement now and records even interrupted generations.
        let deferred = if !auto && run.review_block.is_some() {
            Some(accept)
        } else {
            accept(run);
            None
        };
        if !retest {
            run.begin(
                Role::Testing,
                "Verify the candidate against the selected checks and report any defects.",
            );
        }
        let turn = run.turns.last_mut().ok_or(FAILURE)?;
        turn.automated = !turn.verified_worker;
        publish(
            run,
            changes,
            Stage::Checking,
            "Running checks on the candidate",
        );
        let (build, failed) = if let Some(base) = self.signals {
            let (next, build, failed) = autonomous::run(
                run,
                copy,
                base,
                changes,
                cancel,
                self.deps,
                repaired_paths.as_deref(),
            )
            .await?;
            copy = next;
            (build, failed)
        } else {
            let tool = match run.check {
                Check::Patch => "git_diff_check",
                Check::Node => "node_test",
                Check::Npm => "npm_test",
                Check::Auto => return Err(verification::STALE),
            };
            run.tool(tool, "running", "");
            changes.send_replace(Some(run.clone()));
            let check = run.check;
            let cancellation = cancel.clone();
            let (next, checks, logs) = spawn_blocking(move || {
                let mut logs = String::new();
                let result = copy.check(check, &cancellation, &mut logs);
                (copy, result, logs)
            })
            .await
            .map_err(|_| FAILURE)?;
            copy = next;
            let failed = checks.is_err();
            let results = match checks {
                Ok(passed) => passed,
                Err(checks::Failure::Stop(message)) => {
                    run.tool(tool, "interrupted", &format!("{message}\n{logs}"));
                    if deferred.is_none() {
                        run.checks = logs;
                    }
                    return Err(message);
                }
                Err(checks::Failure::Transient) => return Err(FAILURE),
                Err(checks::Failure::Test) => logs,
            };
            if let Some(accept) = deferred {
                accept(run);
            }
            run.checks = results;
            run.tool(
                tool,
                if failed { "interrupted" } else { "completed" },
                &run.checks.clone(),
            );
            (None, failed)
        };

        Ok(Some((copy, build, failed)))
    }
}
