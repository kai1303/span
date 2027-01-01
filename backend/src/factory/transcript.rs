use super::{agents::Role, Run};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

// Keep a bounded summary of the delta from this turn's starting tree. The
// complete patch on the run is cumulative and may change after a follow-up.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct FileSummary {
    count: usize,
    paths: Vec<String>,
}

// Only accept the Codex adapter's public activity format. Never store raw JSON-RPC,
// reasoning, full prompts or the contents returned by file-reading tools.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Turn {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub routing_fallback: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub routing_reason: Option<super::routing::Fallback>,
    pub role: Role,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prompt_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intake_steps_avoided: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thread_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thread_id: Option<String>,
    // Only set after opening a verified worker, never by inheriting a visit ID.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub verified_worker: bool,
    // This visit continues the Codex turn whose receipt belongs to this index.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub implementation_visit: Option<usize>,
    // Shared with the worker snapshot, but never serialized directly.
    #[serde(skip)]
    pub opening: crate::codex::WorkerOpening,
    #[serde(
        skip_deserializing,
        skip_serializing_if = "Option::is_none",
        rename = "canSteer"
    )]
    pub steering: Option<crate::codex::Steering>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub test_plan: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub automated: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub checked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checked_tree: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub recording_required: bool,
    // Discussions stay in the transcript but are never verification evidence.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub discussion: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub changed_files: Option<FileSummary>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub user_message: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub triage_reply: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub evidence: Option<super::verification::Evidence>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub passed_generation: Option<u64>,
    pub attempt: usize,
    pub input: String,
    pub output: String,
    #[serde(skip_deserializing, skip_serializing_if = "String::is_empty")]
    pub preview: String,
    pub activity: Vec<Value>,
    pub started: i64,
    pub elapsed_ms: Option<i64>,
    #[serde(default)]
    shortened: bool,
}
fn clip(text: &str, n: usize) -> String {
    if text.len() <= n {
        return text.into();
    }
    format!("{}…", &text[..text.floor_char_boundary(n)])
}
pub(super) fn clean(text: &str) -> String {
    text.lines()
        .map(|line| {
            let lower = line.to_ascii_lowercase();
            if [
                "[sensitive line omitted]",
                "-----begin ",
                "authorization:",
                "password=",
                "secret=",
                "token=",
                "api_key=",
                "ghp_",
                "github_pat_",
                "sk-proj-",
                "bearer ",
            ]
            .iter()
            .any(|p| lower.contains(p))
            {
                "[sensitive line omitted]"
            } else {
                line
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}
// A preview is display-only. Never publish the structured envelope, verdict or
// control fields. Final validation and stage transitions still use the full output.
fn document_preview(raw: &str, fields: &[&str]) -> String {
    let mut rest = raw.trim_start();
    let mut documents = vec![];
    let mut separator = '{';
    while let Some(tail) = rest.strip_prefix(separator) {
        let mut keys = serde_json::Deserializer::from_str(tail).into_iter::<String>();
        let Some(Ok(key)) = keys.next() else { break };
        let Some(value) = tail[keys.byte_offset()..].trim_start().strip_prefix(':') else {
            break;
        };
        let value = value.trim_start();
        if !value.starts_with('"') {
            break;
        }
        let mut strings = serde_json::Deserializer::from_str(value).into_iter::<String>();
        let complete = strings.next();
        let keep = fields.contains(&key.as_str());
        match complete {
            Some(Ok(text)) => {
                if keep {
                    documents.push(text);
                }
                rest = value[strings.byte_offset()..].trim_start();
                separator = ',';
            }
            Some(Err(e)) if keep && e.is_eof() => {
                // Finish only an unterminated string. Wait for incomplete escape sequences.
                if let Ok(text) = serde_json::from_str::<String>(&format!("{value}\"")) {
                    documents.push(text);
                }
                break;
            }
            _ => break,
        }
    }
    documents.join("\n\n")
}

impl Run {
    pub(super) fn record_coding_files(&mut self, paths: &[String]) {
        if paths.is_empty() {
            return;
        }
        if let Some(turn) =
            self.turns.iter_mut().rev().find(|t| {
                t.role == Role::Coding && t.attempt == self.repairs.len() && !t.discussion
            })
        {
            turn.changed_files = Some(FileSummary {
                count: paths.len(),
                paths: paths.iter().take(3).map(|p| clip(&clean(p), 200)).collect(),
            });
        }
    }
    pub(super) fn preview_at(&mut self, index: usize, raw: &str) {
        let turn = &mut self.turns[index];
        let text = match turn.role {
            Role::Coding => raw.to_owned(),
            Role::Testing if turn.test_plan || turn.discussion => raw.to_owned(),
            Role::Intake if self.spec_kit.is_none() => raw.to_owned(),
            Role::Intake => document_preview(raw, &["explanation"]),
            _ => document_preview(raw, &["report"]),
        };
        if !text.is_empty() && !turn.preview.starts_with(&text) {
            turn.preview = clip(&clean(&text), 16000);
        }
    }

    // An append-only transcript index groups invocations without defining their identity.
    pub(super) fn tracker(&self, role: Role) -> super::usage::Tracker {
        let index = self.turns.iter().rposition(|t| {
            t.role == role && t.attempt == self.repairs.len() && t.elapsed_ms.is_none()
        });
        self.usage.track(role, index)
    }

    pub(super) fn thread_id(&self, role: Role, attempt: usize) -> Option<&str> {
        self.turns
            .iter()
            .rev()
            .filter(|t| {
                t.attempt == attempt
                    && (t.role == role || (self.implementation(role) && t.role == Role::Coding))
            })
            .find_map(|t| t.thread_id.as_deref())
    }
    pub(super) fn begin(&mut self, role: Role, input: &str) {
        self.turns.push(Turn {
            routing_fallback: false,
            routing_reason: None,
            role,
            prompt_version: Some(super::prompts::VERSION.into()),
            intake_steps_avoided: None,
            thread_tokens: None,
            thread_id: self.thread_id(role, self.repairs.len()).map(str::to_owned),
            verified_worker: false,
            implementation_visit: None,
            opening: Default::default(),
            steering: None,
            test_plan: false,
            automated: false,
            checked: false,
            checked_tree: None,
            recording_required: false,
            discussion: false,
            changed_files: None,
            user_message: false,
            triage_reply: false,
            evidence: None,
            passed_generation: None,
            attempt: self.repairs.len(),
            input: clip(&clean(input), 3000),
            output: String::new(),
            preview: String::new(),
            activity: vec![],
            started: chrono::Utc::now().timestamp_millis(),
            elapsed_ms: None,
            shortened: false,
        })
    }
    pub(super) fn record(&mut self, event: Value) -> bool {
        self.record_at(self.turns.len().saturating_sub(1), event)
    }
    pub(super) fn record_at(&mut self, index: usize, mut event: Value) -> bool {
        let Some(turn) = self.turns.get_mut(index).filter(|t| t.elapsed_ms.is_none()) else {
            return false;
        };
        if let Some(text) = event["userInput"].as_str() {
            event = json!({"userInput":clip(&clean(text), 3000)});
        } else if let Some(step) = event["intakeStep"].as_str() {
            if turn.role != Role::Intake || !super::intake::known_step(step) {
                return false;
            }
            let count = event["taskCount"].as_u64();
            event = json!({"intakeStep":step});
            if let Some(n) = count.filter(|n| *n > 0 && *n <= 1000) {
                event["taskCount"] = json!(n);
            }
        } else if event["commentary"]["text"].is_string() {
            let c = &event["commentary"];
            let id = c["id"]
                .as_str()
                .filter(|id| !id.is_empty() && id.len() <= 128)
                .map(str::to_owned)
                .unwrap_or_else(|| format!("message-{}", turn.activity.len()));
            let status = if c["status"] == "streaming" {
                "streaming"
            } else {
                "complete"
            };
            event = json!({"commentary":{"id":id,"phase":"commentary","status":status,"text":clip(&clean(c["text"].as_str().unwrap()),3000)}});
            if let Some(existing) = turn
                .activity
                .iter_mut()
                .find(|e| e["commentary"]["id"] == id)
            {
                *existing = event;
                return true;
            }
        } else if let Some(delta) = event["toolDelta"]["text"].as_str() {
            let Some(id) = event["toolDelta"]["id"].as_str() else {
                return false;
            };
            let Some(row) = turn
                .activity
                .iter_mut()
                .find(|e| e["tool"]["id"] == id && e["tool"]["status"] == "running")
            else {
                return false;
            };
            let old = row["tool"]["result"].as_str().unwrap_or_default();
            if old.len() >= 14000 {
                turn.shortened = true;
                return false;
            }
            let joined = format!("{old}{delta}");
            if joined.len() > 14000 {
                turn.shortened = true;
            }
            let mut safe = clean(&joined);
            if joined.ends_with('\n') {
                safe.push('\n');
            }
            row["tool"]["result"] = json!(clip(&safe, 14000));
            return true;
        } else if let Some(id) = event["tool"]["id"].as_str() {
            if id.len() > 128 {
                return false;
            }
            let previous = turn.activity.iter().position(|e| e["tool"]["id"] == id);
            for key in ["arguments", "result"] {
                if let Some(value) = event["tool"][key].as_str() {
                    let text = clean(value);
                    event["tool"][key] =
                        if key == "arguments" && (text.len() > 14000 || text != value) {
                            json!("{\"preview\":\"Large or sensitive input omitted\"}")
                        } else {
                            json!(clip(&text, 14000))
                        };
                }
            }
            if let Some(i) = previous {
                if event["tool"]["result"]
                    .as_str()
                    .unwrap_or_default()
                    .is_empty()
                    && turn.activity[i]["tool"]["result"].is_string()
                {
                    event["tool"]["result"] = turn.activity[i]["tool"]["result"].take();
                }
                turn.activity[i] = event;
                return true;
            }
        } else {
            return false;
        }
        // Coding streams command output throughout implementation. A full turn
        // must still publish later tools and progress. Keep per-field redaction
        // and clipping above, without rescanning the entire Coding history.
        if turn.role != Role::Coding
            && (turn.activity.len() >= 95
                || turn
                    .activity
                    .iter()
                    .map(|e| e.to_string().len())
                    .sum::<usize>()
                    > 64_000)
        {
            turn.shortened = true;
            return false;
        }
        turn.activity.push(event);
        true
    }
    pub(super) fn tool(&mut self, name: &str, status: &str, result: &str) {
        let mut event = json!({"tool":{"id":format!("span-{name}"),"name":name,"status":status,"arguments":"{}","result":result}});
        if status == "interrupted" {
            event["tool"]["outcome"] = json!("failed")
        }
        self.record(event);
    }
    pub(super) fn finish_turn(&mut self, text: &str) {
        self.finish_at(self.turns.len().saturating_sub(1), text);
    }
    pub(super) fn finish_pending(&mut self, text: &str) {
        for index in 0..self.turns.len() {
            self.finish_at(index, text);
        }
    }
    pub(super) fn finish_at(&mut self, index: usize, text: &str) {
        if let Some(turn) = self.turns.get_mut(index).filter(|t| t.elapsed_ms.is_none()) {
            // Verification can succeed before metadata or turn/start is interrupted.
            if let Some(id) = turn.opening.get() {
                turn.thread_id = Some(id.clone());
                turn.verified_worker = true;
            }
            turn.steering = None;
            turn.preview.clear();
            turn.output = clip(&clean(text), 16000);
            turn.elapsed_ms = Some((chrono::Utc::now().timestamp_millis() - turn.started).max(0));
            for event in &mut turn.activity {
                if event["commentary"]["status"] == "streaming" {
                    event["commentary"]["status"] = json!("complete");
                }
                if event["tool"]["status"] == "running" {
                    event["tool"]["status"] = json!("interrupted")
                }
            }
        }
    }
}

#[test]
fn long_coding_turn_keeps_streaming_and_survives_reload() {
    let mut run = super::tests::run(String::new());
    run.begin(Role::Coding, "Implement");
    for n in 0..100 {
        assert!(run.record(json!({"tool":{
            "id": format!("cmd-{n}"), "name":"shell", "status":"completed",
            "result": "log line\n".repeat(120)
        }})));
    }
    assert!(serde_json::to_vec(&run.turns[0].activity).unwrap().len() > 64_000);
    assert!(run.record(json!({"tool":{"id":"last","name":"shell","status":"running"}})));
    assert!(run.record(json!({"toolDelta":{"id":"last","text":"passed"}})));
    assert!(run.record(json!({"tool":{"id":"last","name":"shell","status":"completed"}})));
    assert!(run.record(json!({"commentary":{"id":"update","text":"Ready for Testing"}})));
    assert!(run.record(json!({"tool":{"id":"private","name":"shell","status":"completed","result":"password=hidden"}})));
    run.finish_turn("Done");
    let restored: Run = serde_json::from_slice(&serde_json::to_vec(&run).unwrap()).unwrap();
    let turn = &restored.turns[0];
    assert!(!turn.shortened);
    assert_eq!(turn.activity.len(), 103);
    assert_eq!(turn.activity[0]["tool"]["id"], "cmd-0");
    assert_eq!(turn.activity[100]["tool"]["result"], "passed");
    assert_eq!(
        turn.activity[101]["commentary"]["text"],
        "Ready for Testing"
    );
    assert_eq!(
        turn.activity[102]["tool"]["result"],
        "[sensitive line omitted]"
    );
}
