// SSH is a replaceable viewer. A private process on the Mini owns one execution,
// its temporary workspace and the last unacknowledged result. No network listener.
use super::remote::VERSION;
use super::remote_wire::*;
use std::{path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncWrite, AsyncWriteExt},
    net::{UnixListener, UnixStream},
    sync::{mpsc, oneshot, watch},
    time::timeout,
};
type Result<T> = std::result::Result<T, &'static str>;
pub(super) const GONE: &str =
    "The remote session is unavailable or expired. No replacement job was started.";
const EXECUTION: Duration = Duration::from_secs(1800);
const RETENTION: Duration = Duration::from_secs(86400);

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Mode {
    Launch,
    Attach,
    Stop,
    Release,
}
fn directory(key: &str) -> Result<PathBuf> {
    let id = uuid::Uuid::parse_str(key).map_err(|_| OFFLINE)?;
    if id.to_string() != key {
        return Err(OFFLINE);
    }
    Ok(PathBuf::from(format!("session-{id}")))
}

// This command runs in the operator-installed launcher directory, never the checkout.
pub(crate) async fn relay() -> Result<()> {
    let mut input = tokio::io::stdin();
    let mut output = tokio::io::stdout();
    let (mode, key): (Mode, String) = read(&mut input).await?;
    let dir = directory(&key)?;
    let socket = dir.join("link");
    if mode == Mode::Launch {
        use std::os::unix::fs::DirBuilderExt;
        if std::fs::DirBuilder::new().mode(0o700).create(&dir).is_err() {
            return send(
                &mut output,
                &Event::Error("Remote session already exists or cannot be created.".into()),
            )
            .await;
        }
        let cwd = dir.canonicalize().map_err(|_| OFFLINE)?;
        // No inherited SSH streams. The owner creates a new session before accepting any input.
        if std::process::Command::new(std::env::current_exe().map_err(|_| OFFLINE)?)
            .args(["--factory-worker", &key])
            .env("TMPDIR", &cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_err()
        {
            let _ = std::fs::remove_dir(&dir);
            return Err(OFFLINE);
        }
    }
    let mut retries = if mode == Mode::Launch { 200 } else { 10 };
    let mut pipe = loop {
        match UnixStream::connect(&socket).await {
            Ok(s) => break s,
            Err(_) if retries > 0 => {
                retries -= 1;
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            Err(_) => return send(&mut output, &Event::Error(GONE.into())).await,
        }
    };
    send(&mut pipe, &mode).await?;
    let (mut rx, mut tx) = pipe.split();
    tokio::select! {
        result=tokio::io::copy(&mut rx,&mut output)=>{result.map_err(|_|OFFLINE)?;output.flush().await.map_err(|_|OFFLINE)},
        _=tokio::io::copy(&mut input,&mut tx)=>Ok(())
    }
}

#[derive(Clone, Default)]
struct Feed {
    videos: Vec<(String, PathBuf)>,
    saved: Option<Arc<Vec<u8>>>,
    latest: Option<Arc<Vec<u8>>>,
    done: bool,
}
type Steering = (Control, oneshot::Sender<bool>);

// Replay the last checkpoint, then the latest snapshot. No unbounded event log.
// A stalled viewer never blocks Codex or the memory guard.
async fn view(
    pipe: UnixStream,
    mut feed: watch::Receiver<Feed>,
    controls: mpsc::Sender<Steering>,
) -> Result<()> {
    let (mut input, mut out) = pipe.into_split();
    let (tx, mut rx) = mpsc::channel(1);
    let reader = async move {
        while let Ok(c) = read::<Control>(&mut input).await {
            if matches!(c, Control::Saved) {
                continue;
            }
            let (reply, ack) = oneshot::channel();
            if controls.send((c, reply)).await.is_err() {
                break;
            }
            if tx.send(ack.await.unwrap_or(false)).await.is_err() {
                break;
            }
        }
    };
    let writer = async move {
        let mut sent = 0;
        let mut saved = None;
        loop {
            let state = feed.borrow_and_update().clone();
            for (name, path) in state.videos.iter().skip(sent) {
                let data = tokio::fs::read(path).await.map_err(|_| OFFLINE)?;
                send(&mut out, &Event::Video(name.clone())).await?;
                bytes(&mut out, &data).await?;
                sent += 1;
            }
            if let Some(checkpoint) = state.saved {
                if !saved.as_ref().is_some_and(|s| Arc::ptr_eq(s, &checkpoint)) {
                    bytes(&mut out, &checkpoint).await?;
                    saved = Some(checkpoint);
                }
            }
            if let Some(latest) = state.latest {
                bytes(&mut out, &latest).await?;
            }
            if state.done {
                return Ok(());
            }
            tokio::select! {
                changed=feed.changed()=>changed.map_err(|_|OFFLINE)?,
                ack=rx.recv()=>{send(&mut out,&Event::Steering(ack.ok_or(OFFLINE)?)).await?;feed.mark_changed();}
            }
        }
    };
    tokio::select! {r=writer=>r,_=reader=>Ok(())}
}

// Consume complete worker frames even if SSH disappeared in the middle of one.
async fn collect(
    mut input: impl AsyncRead + Unpin,
    mut out: impl AsyncWrite + Unpin,
    mut controls: mpsc::Receiver<Steering>,
    feed: watch::Sender<Feed>,
    dir: &std::path::Path,
) -> Result<()> {
    let mut pending: Option<oneshot::Sender<bool>> = None;
    loop {
        let data = {
            let frame = receive(&mut input, MAX);
            tokio::pin!(frame);
            loop {
                tokio::select! {
                    result=&mut frame=>break result?,
                    Some((control,reply))=controls.recv(),if pending.is_none()=>{
                        send(&mut out,&control).await?;
                        pending=Some(reply);
                    }
                }
            }
        };
        let event: Event = serde_json::from_slice(&data).map_err(|_| OFFLINE)?;
        let data = Arc::new(data);
        match event {
            Event::Steering(ok) => {
                if let Some(tx) = pending.take() {
                    let _ = tx.send(ok);
                }
            }
            Event::Video(name) => {
                let n = feed.borrow().videos.len();
                if n >= 32 {
                    return Err(OFFLINE);
                }
                let path = dir.join(format!("capture-{n}"));
                tokio::fs::write(&path, receive(&mut input, MAX).await?)
                    .await
                    .map_err(|_| OFFLINE)?;
                feed.send_modify(|s| s.videos.push((name, path)));
            }
            Event::Saved(_) => {
                feed.send_modify(|s| {
                    s.saved = Some(data);
                    s.latest = None;
                });
                // The owner now retains this checkpoint for every subsequent attachment.
                send(&mut out, &Control::Saved).await?;
            }
            Event::Progress(_) => feed.send_modify(|s| s.latest = Some(data)),
            Event::Done(..) | Event::Error(_) => {
                feed.send_modify(|s| {
                    s.latest = Some(data);
                    s.done = true;
                });
                return Ok(());
            }
            Event::Ready(_) => return Err(OFFLINE),
        }
    }
}

async fn upload(pipe: &mut UnixStream, link: &mut tokio::io::DuplexStream) -> Result<()> {
    let ready = read::<Event>(link).await?;
    send(pipe, &ready).await?;
    if !matches!(ready, Event::Ready(VERSION)) {
        return Err(OFFLINE);
    }
    let request: Request = read(pipe).await?;
    let Request::Candidate(job) = &request else {
        return Err(OFFLINE);
    };
    send(link, &request).await?;
    bytes(link, &receive(pipe, MAX).await?).await?;
    bytes(link, &receive(pipe, 256 * 1024 * 1024).await?).await?;
    if job.prompt["phase"] == "retry_review" {
        let names: std::collections::BTreeSet<String> = read(pipe).await?;
        if names.len() > 32 {
            return Err(OFFLINE);
        }
        send(link, &names).await?;
        for _ in names {
            bytes(link, &receive(pipe, MAX).await?).await?;
        }
    }
    Ok(())
}

pub(crate) async fn host(key: &str) -> Result<()> {
    rustix::process::setsid().map_err(|_| OFFLINE)?;
    let dir = directory(key)?;
    if dir.canonicalize().map_err(|_| OFFLINE)? != std::env::temp_dir() {
        return Err(OFFLINE);
    }
    let listener = UnixListener::bind(dir.join("link")).map_err(|_| OFFLINE)?;
    let result = owner(listener, &dir).await;
    // This process owns the private directory created exclusively by relay.
    let _ = std::fs::remove_dir_all(dir);
    result
}

async fn owner(listener: UnixListener, dir: &std::path::Path) -> Result<()> {
    let (mut link, worker) = tokio::io::duplex(256 * 1024);
    let (reader, writer) = tokio::io::split(worker);
    let mut task = tokio::spawn(super::remote::serve_io(reader, writer));
    let mut pipe = timeout(Duration::from_secs(15), async {
        let (mut pipe, _) = listener.accept().await.map_err(|_| OFFLINE)?;
        if read::<Mode>(&mut pipe).await? != Mode::Launch {
            return Err(OFFLINE);
        }
        Ok(pipe)
    })
    .await
    .map_err(|_| OFFLINE)??;
    timeout(Duration::from_secs(120), upload(&mut pipe, &mut link))
        .await
        .map_err(|_| OFFLINE)??;
    let (feed, rx) = watch::channel(Feed::default());
    let (tx, commands) = mpsc::channel(4);
    tokio::spawn(view(pipe, rx.clone(), tx.clone()));
    let (read_half, write_half) = tokio::io::split(link);
    let mut pump: std::pin::Pin<Box<dyn std::future::Future<Output = Result<()>> + Send + '_>> =
        Box::pin(collect(read_half, write_half, commands, feed.clone(), dir));
    let mut finished = false;
    let deadline = tokio::time::sleep(EXECUTION);
    tokio::pin!(deadline);
    loop {
        let err = tokio::select! {
            result=&mut pump, if !finished=>{
                if result.is_err(){Some("Remote worker ended without a result.")}else{None}
            }
            _=&mut deadline=>{
                if finished {break}
                Some("Remote run exceeded 30 minutes.")
            }
            connection=listener.accept()=>{
                let (mut stream,_)=connection.map_err(|_|OFFLINE)?;
                let Ok(Ok(mode))=timeout(Duration::from_secs(2),read::<Mode>(&mut stream)).await else{continue};
                match mode {
                    Mode::Attach=>{
                        let (subscription,controls)=(rx.clone(),tx.clone());
                        tokio::spawn(async move{
                            send(&mut stream,&Event::Ready(VERSION)).await?;
                            view(stream,subscription,controls).await
                        });
                    }
                    Mode::Stop=>{
                        if !finished{
                            drop(pump);
                            let _=timeout(Duration::from_secs(5),&mut task).await;
                        }
                        let _=send(&mut stream,&Event::Ready(VERSION)).await;
                        break
                    }
                    Mode::Release if finished=>{
                        let _=send(&mut stream,&Event::Ready(VERSION)).await;
                        break
                    }
                    _=>{}
                }
                continue
            }
        };
        // Drop the worker's control pipe only for explicit cancellation or termination.
        pump = Box::pin(std::future::pending());
        if let Some(message) = err {
            let data = serde_json::to_vec(&Event::Error(message.into())).map_err(|_| OFFLINE)?;
            feed.send_modify(|s| {
                s.latest = Some(Arc::new(data));
                s.done = true;
            });
        }
        finished = true;
        deadline
            .as_mut()
            .reset(tokio::time::Instant::now() + RETENTION);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::{knowledge_trace, remote, tests::run, Board, Stage};
    #[test]
    fn restart_preserves_private_attachment_and_pending_stop() {
        assert!(directory("../unexpected").is_err());
        let mut board = Board::default();
        let mut row = run("isolated".into());
        row.stage = Stage::Coding;
        let key = uuid::Uuid::new_v4().to_string();
        row.remote_job = Some(remote::Lease {
            key: key.clone(),
            stopping: true,
        });
        board.runs.push(row);
        let public = serde_json::to_string(&board).unwrap();
        assert!(!public.contains(&key));
        let saved = serde_json::to_vec(&knowledge_trace::storage(&board)).unwrap();
        let mut restored = serde_json::from_slice::<knowledge_trace::Stored>(&saved)
            .unwrap()
            .restore();
        crate::factory::recover(&mut restored);
        let row = restored.runs[0].clone();
        assert_eq!(row.stage, Stage::Coding);
        let lease = row.remote_job.as_ref().unwrap();
        assert_eq!(lease.key, key);
        assert!(lease.stopping);
        assert!(restored.complete(row, false, None));
        assert!(restored.runs[0].remote_job.is_none());
    }

    #[tokio::test]
    async fn offline_checkpoint_and_video_replay_to_two_viewers() {
        let tmp = tempfile::tempdir().unwrap();
        let (feed, rx) = watch::channel(Feed::default());
        let (controls, commands) = mpsc::channel(1);
        let (mut worker, link) = tokio::io::duplex(32768);
        let (r, w) = tokio::io::split(link);
        let mut video = vec![0; 1000];
        video[..4].copy_from_slice(&[0x1a, 0x45, 0xdf, 0xa3]);
        let row = run("isolated".into());
        let id = row.id.clone();
        let send_frames = async {
            send(&mut worker, &Event::Video("demo".into()))
                .await
                .unwrap();
            bytes(&mut worker, &video).await.unwrap();
            send(
                &mut worker,
                &Event::Saved(Box::new(State::capture(row.clone()))),
            )
            .await
            .unwrap();
            assert!(matches!(
                read::<Control>(&mut worker).await.unwrap(),
                Control::Saved
            ));
            send(
                &mut worker,
                &Event::Done(Box::new(State::capture(row)), true, None),
            )
            .await
            .unwrap();
        };
        let (_, result) = tokio::join!(send_frames, collect(r, w, commands, feed, tmp.path()));
        result.unwrap();
        for _ in 0..2 {
            let (mut reader, pipe) = UnixStream::pair().unwrap();
            let writer = tokio::spawn(view(pipe, rx.clone(), controls.clone()));
            assert!(
                matches!(read::<Event>(&mut reader).await.unwrap(),Event::Video(name) if name=="demo")
            );
            assert_eq!(receive(&mut reader, MAX).await.unwrap(), video);
            assert!(
                matches!(read::<Event>(&mut reader).await.unwrap(),Event::Saved(state) if state.run.id==id)
            );
            assert!(
                matches!(read::<Event>(&mut reader).await.unwrap(),Event::Done(state,true,None) if state.run.id==id)
            );
            writer.await.unwrap().unwrap();
        }
    }
}
