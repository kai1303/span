// The host is chosen by the operator. Never accept destinations, paths or SSH
// options from a ticket, a repository, the model or an HTTP request.
use super::remote_session::{Mode, GONE};
use super::{remote_git, remote_wire::*, worker, Run, Stage};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{path::Path, process::Stdio};
use tokio::{
    process::Command,
    sync::{mpsc, oneshot, watch},
};
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub(super) struct Lease {
    pub key: String,
    pub stopping: bool,
}
type Result<T> = std::result::Result<T, &'static str>;
pub(super) const VERSION: u8 = 8;
const CONFIG: &str = "Restore the configured remote Factory worker for this repository and run.";
pub(super) const FAILED: &str = "Remote worker could not complete this stage.";

pub(super) fn on_worker() -> bool {
    std::env::args_os().nth(1).as_deref() == Some("--factory-worker".as_ref())
}
fn valid_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && !host.starts_with('-')
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"@._-".contains(&b))
}
pub(super) fn destination(run: &mut Run, continuing: bool) -> Result<Option<String>> {
    if continuing && run.worker_key.is_none() {
        return Ok(None);
    }
    let route = run
        .factory_profile
        .as_ref()
        .map(|p| p.worker)
        .unwrap_or_default();
    if route == super::profiles::Worker::Local {
        return Ok(None);
    }
    let enabled = std::env::var_os("SPAN_FACTORY_REMOTE_REPOS").is_some_and(|paths| {
        std::env::split_paths(&paths).any(|p| p.is_absolute() && p == Path::new(&run.path))
    });
    if !enabled {
        return if run.worker_key.is_some() || route == super::profiles::Worker::Remote {
            Err(CONFIG)
        } else {
            Ok(None)
        };
    }
    let host = std::env::var("SPAN_FACTORY_WORKER").map_err(|_| CONFIG)?;
    if !valid_host(&host) {
        return Err(CONFIG);
    }
    let key = format!("{:x}", Sha256::digest(host.as_bytes()));
    if run.worker_key.as_ref().is_some_and(|k| k != &key) {
        return Err(CONFIG);
    }
    run.worker_key = Some(key);
    Ok(Some(host))
}

use super::agents::Role;
use crate::agent_skills::{Entry, Selection};

fn required_skills(run: &Run) -> Vec<(Role, Selection)> {
    [Role::Coding, Role::Testing, Role::Review]
        .into_iter()
        .filter_map(|role| Some((role, run.profiles.get(&role)?.skill.clone()?)))
        .collect()
}

fn check_selected(skills: &[(Role, Selection)], available: &[Entry]) -> Event {
    for (role, skill) in skills {
        if !skill.valid() || skill.agent != crate::agents::Agent::Codex {
            return Event::Error("Invalid remote skill selection.".into());
        }
        if !available.iter().any(|e| e.selection == *skill) {
            return Event::Error(format!("Remote {role:?} skill {} is unavailable. Install the selected skill on the worker and retry.",skill.name));
        }
    }
    Event::Ready(VERSION)
}

// No checkout, ticket text, or turn is sent during discovery. Dispatch still
// resolves the exact selection again when starting each agent.
pub(super) async fn preflight(host: &str, run: &Run) -> std::result::Result<(), String> {
    let skills = required_skills(run);
    use super::agents::Role::*;
    let implementation: Vec<_> = [Coding, Testing]
        .into_iter()
        .filter_map(|role| {
            let opts = run.profiles.get(&role)?.options();
            Some((role, opts.model?, opts.effort))
        })
        .collect();
    if skills.is_empty() && implementation.is_empty() {
        return Ok(());
    }
    let check = async {
        let mut child = ssh(host)?;
        let mut input = child.stdout.take().ok_or(OFFLINE)?;
        let mut out = child.stdin.take().ok_or(OFFLINE)?;
        match read::<Event>(&mut input).await? {
            Event::Ready(VERSION) => (),
            Event::Error(reason) => return Err(reason),
            _ => return Err(OFFLINE.into()),
        }
        send(
            &mut out,
            &Request::CheckSetup {
                skills,
                implementation,
            },
        )
        .await?;
        drop(out);
        let response = read::<Event>(&mut input).await?;
        let status = child.wait().await.map_err(|_| OFFLINE)?;
        match response {
            Event::Ready(VERSION) if status.success() => Ok(()),
            Event::Error(reason) => Err(reason),
            _ => Err(OFFLINE.into()),
        }
    };
    tokio::time::timeout(std::time::Duration::from_secs(20), check)
        .await
        .map_err(|_| "Remote setup check timed out. Retry when the worker is available.")?
}

pub(super) async fn candidate(
    host: &str,
    run: &mut Run,
    job: worker::Job,
    changes: &worker::Updates,
    persistence: worker::Persistence<'_>,
) -> Result<()> {
    let path = run.path.clone();
    let base = run.base.clone();
    let pack = tokio::task::spawn_blocking(move || remote_git::pack(&path, &base))
        .await
        .map_err(|_| OFFLINE)??;
    let (factory, runtime) = persistence.ok_or(CONFIG)?;
    run.remote_job = Some(Lease {
        key: uuid::Uuid::new_v4().to_string(),
        stopping: false,
    });
    factory.save_remote(runtime, run, changes).await?;
    follow(
        host,
        run,
        Some((Request::Candidate(job), pack)),
        changes,
        persistence,
    )
    .await
}
pub(super) async fn discussion(
    host: &str,
    run: &mut Run,
    input: &Value,
    changes: &worker::Updates,
) -> Result<bool> {
    exchange(
        host,
        run,
        Request::Discussion(input.clone()),
        &[],
        changes,
        None,
    )
    .await
}

fn ssh(host: &str) -> Result<tokio::process::Child> {
    connection(host, false)
}
fn connection(host: &str, relay: bool) -> Result<tokio::process::Child> {
    if !valid_host(host) {
        return Err(CONFIG);
    }
    Command::new("/usr/bin/ssh")
        .args([
            "-T",
            "-a",
            "-x",
            "-oBatchMode=yes",
            "-oStrictHostKeyChecking=yes",
            "-oClearAllForwardings=yes",
            "-oConnectTimeout=8",
            "-oServerAliveInterval=10",
            "-oServerAliveCountMax=3",
            "--",
            host,
            if relay {
                "exec ~/.local/share/span-factory/start session"
            } else {
                "exec ~/.local/share/span-factory/start"
            },
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| OFFLINE)
}

pub(super) async fn exchange(
    host: &str,
    run: &mut Run,
    request: Request,
    pack: &[u8],
    changes: &worker::Updates,
    persistence: worker::Persistence<'_>,
) -> Result<bool> {
    transfer(host, run, Some((&request, pack)), changes, persistence).await
}

async fn transfer(
    host: &str,
    run: &mut Run,
    upload: Option<(&Request, &[u8])>,
    changes: &worker::Updates,
    persistence: worker::Persistence<'_>,
) -> Result<bool> {
    let mut child = connection(host, run.remote_job.is_some())?;
    let mut input = child.stdout.take().ok_or(OFFLINE)?;
    let mut out = child.stdin.take().ok_or(OFFLINE)?;
    if let Some(job) = &run.remote_job {
        send(
            &mut out,
            &(
                if upload.is_some() {
                    Mode::Launch
                } else {
                    Mode::Attach
                },
                &job.key,
            ),
        )
        .await?;
    }
    match tokio::time::timeout(
        std::time::Duration::from_secs(20),
        read::<Event>(&mut input),
    )
    .await
    {
        Ok(Ok(Event::Ready(VERSION))) => (),
        Ok(Ok(Event::Error(reason))) => {
            run.error = reason;
            return Err(FAILED);
        }
        _ => return Err(OFFLINE),
    }
    let mut videos = Videos::existing(run)?;
    if let Some((request, pack)) = upload {
        let retry =
            matches!(request,Request::Candidate(job) if job.prompt["phase"]=="retry_review");
        let mut snapshot = run.clone();
        snapshot.path.clear();
        send(&mut out, &request).await?;
        send(&mut out, &State::capture(snapshot)).await?;
        bytes(&mut out, pack).await?;
        if retry {
            videos.send_prior(run, &mut out).await?;
        }
    }
    let (mut relay, mut messages) = crate::codex::Steering::relay();
    let mut pending: Option<oneshot::Sender<bool>> = None;
    let mut active = None;
    loop {
        let event = {
            let frame = read::<Event>(&mut input);
            tokio::pin!(frame);
            loop {
                tokio::select! {
                    result=&mut frame=>break result?,
                    Some((text,reply))=messages.recv(),if pending.is_none()=>{
                        let started=active.ok_or(OFFLINE)?;
                        send(&mut out,&Control::Steer(started,text)).await?;
                        pending=Some(reply);
                    }
                }
            }
        };
        let (state, saving, end) = match event {
            Event::Video(name) => {
                videos.import(name, &mut input).await?;
                continue;
            }
            Event::Steering(accepted) => {
                if let Some(reply) = pending.take() {
                    let _ = reply.send(accepted);
                }
                continue;
            }
            Event::Progress(state) => (state, false, None),
            Event::Saved(state) => (state, true, None),
            Event::Done(state, ok, error) => (state, false, Some((ok, error))),
            Event::Error(reason) => {
                run.error = reason;
                return Err(FAILED);
            }
            Event::Ready(_) => return Err(OFFLINE),
        };
        let can_steer = state.steering;
        let mut next = state.restore();
        if next.id != run.id
            || next.base != run.base
            || next.task != run.task
            || next.worker_key != run.worker_key
            || next.branch != run.branch
            || next.feature_head != run.feature_head
            || next.github != run.github
            || next.factory_profile != run.factory_profile
            || next.profiles != run.profiles
            || next.shared_implementation != run.shared_implementation
            || next.continuous_implementation != run.continuous_implementation
            || next.check != run.check
            || next.commit != run.commit
            || next.pull_request != run.pull_request
            || matches!(
                next.stage,
                Stage::Approved | Stage::Approving | Stage::Discarded
            )
        {
            return Err(OFFLINE);
        }
        next.path = run.path.clone();
        next.remote_job = run.remote_job.clone();
        videos.attach(&mut next)?;
        if can_steer && end.is_none() {
            if let Some(turn) = next.turns.last_mut() {
                if active != Some(turn.started) {
                    (relay, messages) = crate::codex::Steering::relay();
                    active = Some(turn.started);
                }
                turn.steering = Some(relay.clone());
            }
        }
        *run = next;
        if saving {
            if let Some((factory, runtime)) = persistence {
                factory.save_testing(runtime, run, changes).await?;
            }
            if run.remote_job.is_none() {
                send(&mut out, &Control::Saved).await?;
            }
        }
        changes.send_replace(Some(run.clone()));
        if let Some((ok, error)) = end {
            drop(out);
            if run.remote_job.is_none() && !child.wait().await.map_err(|_| OFFLINE)?.success() {
                return Err(OFFLINE);
            }
            if let Some(reason) = error {
                run.error = reason;
                return Err(FAILED);
            }
            return Ok(ok);
        }
    }
}

async fn follow(
    host: &str,
    run: &mut Run,
    mut upload: Option<(Request, Vec<u8>)>,
    changes: &worker::Updates,
    persistence: worker::Persistence<'_>,
) -> Result<()> {
    let mut delay = 1;
    loop {
        // Never resubmit an ambiguous upload. Only attach by the original private ID.
        let payload = upload.take();
        let result = transfer(
            host,
            run,
            payload.as_ref().map(|(r, p)| (r, p.as_slice())),
            changes,
            persistence,
        )
        .await;
        if !matches!(result, Err(OFFLINE)) {
            return result.map(|_| ());
        }
        if delay == 1 {
            if let Some(t) = run.turns.last_mut() {
                t.steering = None;
            }
            run.event("Connection lost. Reconnecting to the remote job…");
            changes.send_replace(Some(run.clone()));
        }
        tokio::time::sleep(std::time::Duration::from_secs(delay)).await;
        delay = (delay * 2).min(15);
    }
}

pub(super) async fn reattach(
    run: &mut Run,
    changes: &worker::Updates,
    persistence: worker::Persistence<'_>,
) -> Result<()> {
    let host = destination(run, true)?.ok_or(CONFIG)?;
    run.event("Reconnecting to the remote job…");
    changes.send_replace(Some(run.clone()));
    follow(&host, run, None, changes, persistence).await
}

async fn signal(host: &str, key: &str, mode: Mode) -> Result<()> {
    let mut child = connection(host, true)?;
    let mut out = child.stdin.take().ok_or(OFFLINE)?;
    let mut input = child.stdout.take().ok_or(OFFLINE)?;
    send(&mut out, &(mode, key)).await?;
    match read::<Event>(&mut input).await? {
        Event::Ready(VERSION) => Ok(()),
        Event::Error(e) if e == GONE => Ok(()),
        _ => Err(OFFLINE),
    }
}
pub(super) async fn stop(run: &mut Run, changes: &worker::Updates) -> Result<()> {
    let host = destination(run, true)?.ok_or(CONFIG)?;
    let key = run.remote_job.as_ref().ok_or(CONFIG)?.key.clone();
    run.event("Stopping remote job. Waiting for the worker to confirm…");
    changes.send_replace(Some(run.clone()));
    loop {
        if matches!(
            tokio::time::timeout(
                std::time::Duration::from_secs(20),
                signal(&host, &key, Mode::Stop)
            )
            .await,
            Ok(Ok(()))
        ) {
            return Ok(());
        }
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
    }
}
pub(super) fn release(run: &Run) {
    let Some(job) = run.remote_job.clone() else {
        return;
    };
    if let Ok(Some(host)) = destination(&mut run.clone(), true) {
        tokio::spawn(async move {
            let _ = tokio::time::timeout(
                std::time::Duration::from_secs(20),
                signal(&host, &job.key, Mode::Release),
            )
            .await;
        });
    }
}

type Checkpoint = (Run, oneshot::Sender<()>);
tokio::task_local! {static SAVE:mpsc::Sender<Checkpoint>;}
pub(super) async fn save(run: &Run) -> Result<()> {
    let (tx, rx) = oneshot::channel();
    SAVE.with(Clone::clone)
        .send((run.clone(), tx))
        .await
        .map_err(|_| OFFLINE)?;
    rx.await.map_err(|_| OFFLINE)
}

async fn work(
    run: &mut Run,
    request: Request,
    pack: Vec<u8>,
    changes: &worker::Updates,
    cancel: watch::Receiver<bool>,
) -> Result<bool> {
    match request {
        Request::Discussion(input) => super::dispatch::discuss(run, changes, &input).await,
        request => {
            let original = run.clone();
            let (root, copy, signals) = tokio::task::spawn_blocking(move || {
                let root = tempfile::tempdir().map_err(|_| OFFLINE)?;
                let path = root.path().canonicalize().map_err(|_| OFFLINE)?;
                let (copy, signals) = remote_git::unpack(&path, &original, &pack)?;
                Ok::<_, &'static str>((root, copy, signals))
            })
            .await
            .map_err(|_| OFFLINE)??;
            run.path = root
                .path()
                .canonicalize()
                .map_err(|_| OFFLINE)?
                .to_str()
                .ok_or(OFFLINE)?
                .into();
            match request {
                Request::Candidate(job) => {
                    worker::candidate(run, job, changes, cancel, copy, signals, None).await?
                }
                Request::Probe => {
                    super::remote_bench::verify(
                        run,
                        copy,
                        signals.as_ref().ok_or(OFFLINE)?,
                        changes,
                        cancel,
                    )
                    .await?
                }
                _ => return Err(OFFLINE),
            }
            Ok(true)
        }
    }
}

pub(crate) async fn serve() -> Result<()> {
    serve_io(tokio::io::stdin(), tokio::io::stdout()).await
}

pub(super) async fn serve_io(
    mut input: impl tokio::io::AsyncRead + Send + Unpin + 'static,
    mut out: impl tokio::io::AsyncWrite + Unpin,
) -> Result<()> {
    let dir = std::env::current_exe()
        .map_err(|_| OFFLINE)?
        .parent()
        .ok_or(OFFLINE)?
        .to_owned();
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(dir.join("worker.lock"))
        .map_err(|_| OFFLINE)?;
    if lock.try_lock().is_err() {
        return send(
            &mut out,
            &Event::Error(
                "The remote worker is busy. Retry when the current job completes.".into(),
            ),
        )
        .await;
    }
    send(&mut out, &Event::Ready(VERSION)).await?;
    let request: Request = read(&mut input).await?;
    if let Request::CheckSetup {
        skills,
        implementation,
    } = &request
    {
        let check = async {
            if on_worker()
                && implementation
                    .iter()
                    .any(|(role, _, _)| *role == super::agents::Role::Coding)
            {
                if let Err(reason) = super::edit_probe::preflight().await {
                    return Event::Error(reason.into());
                }
            }
            if !implementation.is_empty() {
                let Ok(models) = crate::codex::models::catalog().await else {
                    return Event::Error(
                        "Could not load remote Codex models. Check the worker login and retry."
                            .into(),
                    );
                };
                for (role, model, effort) in implementation {
                    if crate::codex::models::resolve(&models, Some(model), effort.as_deref())
                        .is_err()
                    {
                        return Event::Error(format!("The selected {role:?} model or effort is unavailable on the worker. Check its Codex version and model access."));
                    }
                }
            }
            if skills.is_empty() {
                return Event::Ready(VERSION);
            }
            match crate::codex::skills::load().await {
                Ok(entries) => check_selected(skills, &entries),
                Err(_) => Event::Error(
                    "Could not list remote Codex skills. Check the worker and retry.".into(),
                ),
            }
        };
        let event = tokio::time::timeout(std::time::Duration::from_secs(14), check)
            .await
            .unwrap_or_else(|_| {
                Event::Error(
                    "Remote setup check timed out. Retry when the worker is available.".into(),
                )
            });
        return send(&mut out, &event).await;
    }
    let mut run = read::<State>(&mut input).await?.restore();
    if uuid::Uuid::parse_str(&run.id).is_err() || run.worker_key.is_none() || run.path != "" {
        return Err(OFFLINE);
    }
    let mut videos = Videos::existing(&mut run)?;
    let pack = receive(&mut input, 256 * 1024 * 1024).await?;
    if matches!(&request, Request::Candidate(job) if job.prompt["phase"]=="retry_review") {
        videos.receive_prior(&mut run, &mut input).await?;
    }
    let (cancel, rx) = watch::channel(false);
    let stop = cancel.clone();
    let (changes, mut status) = watch::channel(None);
    let (save, mut checkpoints) = mpsc::channel::<Checkpoint>(1);
    let (tx, mut controls) = mpsc::channel(4);
    tokio::spawn(async move {
        while let Ok(msg) = read::<Control>(&mut input).await {
            if tx.send(msg).await.is_err() {
                break;
            }
        }
        cancel.send_replace(true);
    });
    let mut stopped = rx.clone();
    let (accepted, mut replies) = mpsc::channel(1);
    let limits = super::remote_limits::monitor();
    tokio::pin!(limits);
    let mut commit: Option<oneshot::Sender<()>> = None;
    let result = {
        let job = SAVE.scope(save, work(&mut run, request, pack, &changes, rx));
        tokio::pin!(job);
        loop {
            let (mut progress, save) = tokio::select! {
                biased;
                _=stopped.changed()=>{
                    // The spawned sandbox observes cancellation before process exit.
                    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    return Err(OFFLINE);
                }
                reason=&mut limits=>{
                    stop.send_replace(true);
                    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    return send(&mut out,&Event::Error(reason.into())).await;
                }
                Some(ok)=replies.recv()=>{send(&mut out,&Event::Steering(ok)).await?; continue;}
                Some(msg)=controls.recv()=>{
                    match msg{
                        Control::Saved=>{if let Some(reply)=commit.take(){let _=reply.send(());}}
                        Control::Steer(started,text)=>{
                            let channel=changes.borrow().as_ref().and_then(|r|r.turns.last())
                                .filter(|t|t.started==started && text.len()<=12000).and_then(|t|t.steering.clone());
                            let reply=accepted.clone();
                            tokio::spawn(async move {
                                let ok=match channel {Some(c)=>c.send(text).await.is_ok(),None=>false};
                                let _=reply.send(ok).await;
                            });
                        }
                    }
                    continue;
                }
                result=&mut job=>break result,
                Some((snapshot,reply))=checkpoints.recv()=>{
                    commit=Some(reply);
                    status.borrow_and_update();
                    (snapshot,true)
                }
                Ok(())=status.changed()=>{
                    let Some(snapshot)=status.borrow_and_update().clone() else{continue};
                    (snapshot,false)
                }
            };
            videos.export(&mut progress, &mut out).await?;
            let state = Box::new(State::capture(progress));
            send(
                &mut out,
                &if save {
                    Event::Saved(state)
                } else {
                    Event::Progress(state)
                },
            )
            .await?;
        }
    };
    videos.export(&mut run, &mut out).await?;
    send(
        &mut out,
        &Event::Done(
            Box::new(State::capture(run)),
            matches!(result, Ok(true)),
            result.err().map(str::to_owned),
        ),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn remote_skills_require_exact_installed_identity_before_coding() {
        let entry = |path: &str| {
            crate::agent_skills::entry(
                crate::agents::Agent::Codex,
                Path::new(path),
                "test-helper",
                "",
                "Personal",
            )
            .unwrap()
        };
        let expected = entry("/selected/SKILL.md");
        let mut row = super::super::tests::run(String::new());
        for role in [Role::Intake, Role::Delivery, Role::Testing] {
            row.profiles.entry(role).or_default().skill = Some(expected.selection.clone());
        }
        let wire = serde_json::to_vec(&Request::CheckSetup {
            skills: required_skills(&row),
            implementation: vec![(Role::Coding, "other".into(), Some("medium".into()))],
        })
        .unwrap();
        let Request::CheckSetup {
            skills,
            implementation,
        } = serde_json::from_slice(&wire).unwrap()
        else {
            panic!()
        };
        assert_eq!(
            implementation,
            vec![(Role::Coding, "other".into(), Some("medium".into()))]
        );
        assert_eq!(skills, vec![(Role::Testing, expected.selection.clone())]);
        assert!(
            matches!(check_selected(&skills,&[entry("/other/SKILL.md")]),Event::Error(reason) if reason.contains("Testing")&&reason.contains("test-helper")&&!reason.contains("/selected"))
        );
        assert!(matches!(
            check_selected(&skills, &[expected]),
            Event::Ready(VERSION)
        ));
    }
    #[test]
    fn ssh_destination_cannot_supply_options_or_shell() {
        for bad in [
            "",
            "-p2222",
            "-oProxyCommand=x",
            "kai@mini;true",
            "user@host/path",
            "mini\n",
        ] {
            assert!(!valid_host(bad));
        }
        assert!(valid_host("worker@mini.local"));
    }
    #[test]
    fn existing_local_threads_stay_local() {
        let mut run = super::super::tests::run("fixture".into());
        assert_eq!(destination(&mut run, true).unwrap(), None);
        run.worker_key = Some("old".into());
        assert!(destination(&mut run, true).is_err());
    }
}
