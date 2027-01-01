// Authenticated SSH stdio only. Frames are bounded and never logged. Binary packs
// and video bytes travel separately from the public transcript.
use super::{browser, knowledge_trace, lesson_outcome, worker, Run};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
pub(super) const OFFLINE: &str =
    "Remote worker disconnected or incompatible. Check SSH and the installed worker.";
const INVALID: &str = "Invalid remote Factory evidence.";
type Result<T> = std::result::Result<T, &'static str>;
pub(super) const MAX: u64 = 32 * 1024 * 1024;

pub(super) async fn bytes(out: &mut (impl AsyncWrite + Unpin), data: &[u8]) -> Result<()> {
    out.write_u64(data.len() as u64)
        .await
        .map_err(|_| OFFLINE)?;
    out.write_all(data).await.map_err(|_| OFFLINE)?;
    out.flush().await.map_err(|_| OFFLINE)
}
pub(super) async fn receive(input: &mut (impl AsyncRead + Unpin), max: u64) -> Result<Vec<u8>> {
    let size = input.read_u64().await.map_err(|_| OFFLINE)?;
    if size > max {
        return Err(INVALID);
    }
    let mut data = vec![0; size as usize];
    input.read_exact(&mut data).await.map_err(|_| OFFLINE)?;
    Ok(data)
}
pub(super) async fn send(
    out: &mut (impl AsyncWrite + Unpin),
    value: &impl Serialize,
) -> Result<()> {
    let data = serde_json::to_vec(value).map_err(|_| INVALID)?;
    if data.len() as u64 > MAX {
        return Err(INVALID);
    }
    bytes(out, &data).await
}
pub(super) async fn read<T: serde::de::DeserializeOwned>(
    input: &mut (impl AsyncRead + Unpin),
) -> Result<T> {
    serde_json::from_slice(&receive(input, MAX).await?).map_err(|_| OFFLINE)
}

// Preserve private, transient audit fields without adding them to REST or stored views.
#[derive(Serialize, Deserialize)]
pub(super) struct State {
    pub run: Run,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    recording_plan: Option<browser::Replay>,
    knowledge: Option<Value>,
    reads: Vec<knowledge_trace::Read>,
    assessments: BTreeMap<String, lesson_outcome::Assessment>,
    observation: Option<String>,
    preview: String,
    pub steering: bool,
}
impl State {
    pub fn capture(mut run: Run) -> Self {
        let last = run.turns.last_mut();
        let steering = last.as_ref().is_some_and(|t| t.steering.is_some());
        let preview = last
            .map(|t| std::mem::take(&mut t.preview))
            .unwrap_or_default();
        Self {
            recording_plan: run.recording_plan.take(),
            knowledge: run.knowledge.take(),
            reads: std::mem::take(&mut run.reads),
            assessments: std::mem::take(&mut run.assessments),
            observation: run.observation.take(),
            preview,
            steering,
            run,
        }
    }
    pub fn restore(mut self) -> Run {
        self.run.recording_plan = self.recording_plan;
        self.run.knowledge = self.knowledge;
        self.run.reads = self.reads;
        self.run.observation = self.observation;
        self.run.assessments = self.assessments;
        if let Some(t) = self.run.turns.last_mut() {
            t.preview = self.preview;
        }
        self.run
    }
}

#[derive(Serialize, Deserialize)]
pub(super) enum Request {
    CheckSetup {
        skills: Vec<(super::agents::Role, crate::agent_skills::Selection)>,
        implementation: Vec<(super::agents::Role, String, Option<String>)>,
    },
    Candidate(worker::Job),
    Discussion(Value),
    Probe,
}
#[derive(Serialize, Deserialize)]
pub(super) enum Event {
    Ready(u8),
    Video(String),
    Progress(Box<State>),
    Saved(Box<State>),
    Steering(bool),
    Done(Box<State>, bool, Option<String>),
    Error(String),
}
#[derive(Serialize, Deserialize)]
pub(super) enum Control {
    Steer(i64, String),
    Saved,
}

fn recordings(run: &mut Run, mut visit: impl FnMut(&str) -> Result<Option<String>>) -> Result<()> {
    for t in &mut run.turns {
        for event in &mut t.activity {
            if event["tool"]["name"] != "run_playwright" {
                continue;
            }
            let Some(raw) = event["tool"]["result"].as_str() else {
                continue;
            };
            let Ok(mut value) = serde_json::from_str::<Value>(raw) else {
                continue;
            };
            let Some(path) = value["recording"].as_str() else {
                continue;
            };
            if let Some(new) = visit(path)? {
                value["recording"] = Value::String(new);
                event["tool"]["result"] = Value::String(value.to_string());
            }
        }
    }
    Ok(())
}

#[derive(Default)]
pub(super) struct Videos {
    sent: BTreeSet<String>,
    local: BTreeMap<String, String>,
    cleanup: Vec<tempfile::TempDir>,
    prior: BTreeMap<String, String>,
}
impl Videos {
    pub fn existing(run: &mut Run) -> Result<Self> {
        let mut this = Self::default();
        recordings(run, |name| {
            this.sent.insert(name.into());
            Ok(None)
        })?;
        Ok(this)
    }
    // A Review retry must be able to verify the original checked videos on
    // the worker. Restore their coordinator names before returning any frame.
    pub async fn send_prior(&self, run: &Run, out: &mut (impl AsyncWrite + Unpin)) -> Result<()> {
        let test = run.tested_candidate().ok_or(INVALID)?;
        let mut snapshot = run.clone();
        snapshot.turns = vec![test.clone()];
        let mut paths = BTreeSet::new();
        recordings(&mut snapshot, |name| {
            paths.insert(name.to_owned());
            Ok(None)
        })?;
        send(out, &paths).await?;
        for name in paths {
            let data = browser::read_recording(Path::new(&name)).ok_or(INVALID)?;
            bytes(out, &data).await?;
        }
        Ok(())
    }
    pub async fn receive_prior(
        &mut self,
        run: &mut Run,
        input: &mut (impl AsyncRead + Unpin),
    ) -> Result<()> {
        let paths: BTreeSet<String> = read(input).await?;
        if paths.len() > 32 {
            return Err(INVALID);
        }
        let mut imported = Self::default();
        for name in paths {
            if !self.sent.contains(&name) {
                return Err(INVALID);
            }
            imported.import(name, input).await?;
        }
        self.prior = imported
            .local
            .iter()
            .map(|(a, b)| (b.clone(), a.clone()))
            .collect();
        recordings(run, |name| Ok(imported.local.get(name).cloned()))?;
        self.cleanup.append(&mut imported.cleanup);
        Ok(())
    }
    pub async fn export(
        &mut self,
        run: &mut Run,
        out: &mut (impl AsyncWrite + Unpin),
    ) -> Result<()> {
        let mut names = Vec::new();
        recordings(run, |name| {
            if let Some(local) = self.prior.get(name) {
                return Ok(Some(local.clone()));
            }
            if self.sent.insert(name.into()) {
                names.push(name.to_owned());
            }
            Ok(None)
        })?;
        for name in names {
            let path = Path::new(&name);
            let data = browser::read_recording(path).ok_or(INVALID)?;
            // Never remove a directory derived from transcript text.
            send(out, &Event::Video(name.clone())).await?;
            bytes(out, &data).await?;
        }
        Ok(())
    }
    pub async fn import(
        &mut self,
        name: String,
        input: &mut (impl AsyncRead + Unpin),
    ) -> Result<()> {
        if self.sent.contains(&name)
            || self.local.len() >= 32
            || name.len() > 4096
            || self.local.contains_key(&name)
        {
            return Err(INVALID);
        }
        let data = receive(input, MAX).await?;
        if data.len() < 513 || !data.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
            return Err(INVALID);
        }
        let dir = tempfile::Builder::new()
            .prefix("span-recording-")
            .tempdir()
            .map_err(|_| INVALID)?;
        let path = dir.path().join("test.webm");
        tokio::fs::write(&path, data).await.map_err(|_| INVALID)?;
        self.local
            .insert(name, path.to_str().ok_or(INVALID)?.to_owned());
        self.cleanup.push(dir);
        Ok(())
    }
    pub fn attach(&mut self, run: &mut Run) -> Result<()> {
        recordings(run, |name| {
            if self.sent.contains(name) {
                return Ok(None);
            }
            self.local.get(name).cloned().map(Some).ok_or(INVALID)
        })?;
        for dir in self.cleanup.drain(..) {
            let _ = dir.keep();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn rejects_oversize_and_truncated_frames() {
        let input = 100_u64.to_be_bytes();
        assert!(receive(&mut &input[..], 99).await.is_err());
        assert!(receive(&mut &input[..], 101).await.is_err());
    }
    #[tokio::test]
    async fn invalid_video_does_not_create_a_recording() {
        let mut videos = Videos::default();
        let mut data = Vec::new();
        bytes(&mut data, &[0; 800]).await.unwrap();
        assert!(videos
            .import("/tmp/fake".into(), &mut &data[..])
            .await
            .is_err());
        assert!(videos.local.is_empty());
    }
    #[test]
    fn private_context_and_preview_do_not_change_the_saved_schema() {
        let mut run = super::super::tests::run("fixture".into());
        run.knowledge = Some(serde_json::json!({"test":true}));
        run.begin(super::super::agents::Role::Coding, "Code");
        run.turns[0].preview = "streamed".into();
        let wire = serde_json::to_vec(&State::capture(run)).unwrap();
        let row = serde_json::from_slice::<State>(&wire).unwrap().restore();
        assert_eq!(row.turns[0].preview, "streamed");
        assert!(row.knowledge.is_some());
        assert!(serde_json::to_value(row)
            .unwrap()
            .get("knowledge")
            .is_none());
    }
}
