// Per-worker input savings. Never persist source text or share a cache across
// workers. A new attempt, visit or skill must see the evidence for itself.
use super::{agents::Role, usage::Tracker};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

// The source line may move after a Coding edit. Keep the original call
// and its original line number, never a reference to another reference.
type Lines = BTreeMap<usize, ([u8; 32], usize, usize)>;

pub(super) struct Budget {
    ranges: Option<BTreeMap<std::path::PathBuf, Lines>>,
    tracker: Tracker,
    target: u64,
    reminded: bool,
    pressure: u8,
    notified: u8,
    reads: BTreeMap<[u8; 32], ([u8; 32], usize)>,
}

impl Budget {
    pub fn new(role: Role, tracker: Tracker) -> Self {
        let target = match role {
            Role::Intake => 60_000,
            Role::Coding => 120_000,
            Role::Testing => 32_000,
            Role::Review => 48_000,
            Role::Delivery => 0,
        };
        Self {
            ranges: matches!(role, Role::Coding | Role::Review).then(BTreeMap::new),
            tracker,
            target,
            reminded: false,
            pressure: 0,
            notified: 0,
            reads: Default::default(),
        }
    }

    pub(super) fn enable_ranges(&mut self) {
        self.ranges.get_or_insert_with(BTreeMap::new);
    }

    pub fn supports_ranges(&self) -> bool {
        self.ranges.is_some()
    }

    pub fn guidance(&self) -> String {
        format!("Aim for {} total tokens in this visit. Reuse supplied context. Read only what resolves an open question. Always complete required checks, evidence and output.",self.target)
    }

    pub fn reminder(&mut self) -> Option<String> {
        if self.reminded || self.target == 0 || self.tracker.visit_tokens()? < self.target {
            return None;
        }
        self.reminded = true;
        Some("Visit token target reached. Reuse earlier results and focus remaining reads on unresolved requirements. Keep all required checks and evidence.".into())
    }

    // Last model input approximates active context. Never use the cumulative
    // thread/visit counters for compaction guidance or alter the usage ledger.
    pub fn observe_input(&mut self, tokens: u64) {
        let limit = crate::codex::CODING_COMPACT_TOKENS;
        self.pressure = if tokens >= limit * 9 / 10 {
            2
        } else if tokens >= limit * 3 / 4 {
            1
        } else {
            0
        };
    }

    pub fn tight(&self) -> bool {
        self.pressure > 0
    }

    pub fn context_notice(&mut self) -> Option<&'static str> {
        if self.pressure <= self.notified {
            return None;
        }
        self.notified = self.pressure;
        Some(if self.pressure == 1 {
            "Context is filling up. Batch remaining targeted reads and use find for specific definitions. Keep all required checks."
        } else {
            "Near context compaction. Keep the current task and remaining checks clear. Reuse evidence and fetch only missing lines. Do not skip verification."
        })
    }

    pub fn context_compacted(&mut self) {
        if let Some(files) = &mut self.ranges {
            files.clear();
        }
        self.reads.clear();
        self.pressure = 0;
        self.notified = 0;
    }

    // Only the actual opening payload is eligible. Origin zero is reserved
    // for these lines. Never infer visibility from the plan or a shell read.
    pub fn seed_opening(&mut self, prompt: &Value) {
        let Some(files) = &mut self.ranges else {
            return;
        };
        let mut seed = |path: &str, start: usize, text: &str, excerpt: bool| {
            let lines = files.entry(normalized_path(path)).or_default();
            for (i, line) in text.split_inclusive('\n').take(4096).enumerate() {
                // Intake excerpts omit the final line delimiter.
                if excerpt && !line.ends_with('\n') {
                    break;
                }
                lines.insert(start + i, (Sha256::digest(line).into(), 0, start + i));
            }
        };
        for entry in prompt["intakeMap"].as_array().into_iter().flatten() {
            let excerpt = &entry["excerpt"];
            if let (Some(path), Some(start), Some(text)) = (
                entry["path"].as_str(),
                excerpt["startLine"].as_u64(),
                excerpt["text"].as_str(),
            ) {
                seed(path, start as usize, text, true);
            }
        }
        for (key, prefix) in [
            (&prompt["codingStart"]["rules"], ""),
            (&prompt["specKit"]["files"], "specs/001-span/"),
        ] {
            for (path, value) in key.as_object().into_iter().flatten() {
                if let Some(text) = value.as_str() {
                    seed(&format!("{prefix}{path}"), 1, text, false);
                }
            }
        }
    }

    // Compare only lines actually provided in the opening or by this tool.
    pub fn range_excerpt(&mut self, call: usize, args: &Value, data: &mut Value, size: usize) {
        let Some(files) = &mut self.ranges else {
            return;
        };
        let (Some(path), Some(body), Some(start)) = (
            args["path"].as_str(),
            data["text"].as_str(),
            data["startLine"].as_u64(),
        ) else {
            return;
        };
        let lines = files.entry(normalized_path(path)).or_default();
        let start = start as usize;
        let refresh = args["refresh"] == true;
        // Anchor moved blocks with a unique nontrivial line. Verify every
        // subsequent line independently. Never infer context from shell output.
        let mut anchors = BTreeMap::new();
        if !refresh && !lines.is_empty() {
            for (&n, &(hash, _, _)) in lines.iter() {
                anchors
                    .entry(hash)
                    .and_modify(|v| *v = None)
                    .or_insert(Some(n));
            }
        }
        let mut parts = Vec::<Value>::new();
        let mut previous = None;
        let mut offset = 0;
        let mut first = start;
        let mut pos = 0;
        let mut end = first;
        let mut reused = false;
        let mut next = None;
        let mut updates = Vec::new();
        for (i, line) in body.split_inclusive('\n').enumerate() {
            let number = start + i;
            let mut seen = None;
            if (line.ends_with('\n') || data["shortened"] == false)
                && (lines.len() + updates.len() < 4096 || lines.contains_key(&number))
            {
                let digest: [u8; 32] = Sha256::digest(line).into();
                let same = |n: &usize| lines.get(n).is_some_and(|v| v.0 == digest);
                let old = if refresh {
                    None
                } else {
                    next.filter(same)
                        .or_else(|| Some(number).filter(same))
                        .or_else(|| {
                            if line.trim().len() >= 12 {
                                anchors.get(&digest).copied().flatten()
                            } else {
                                None
                            }
                        })
                };
                next = old.map(|n| n + 1);
                if let Some((_, origin, source)) = old.and_then(|n| lines.get(&n)).copied() {
                    seen = Some((origin, source as isize - number as isize));
                }
                updates.push((number, digest, seen));
            }
            if seen != previous && pos > offset {
                parts.push(segment(first, number - 1, previous, &body[offset..pos]));
                first = number;
                offset = pos;
            }
            previous = seen;
            reused |= seen.is_some();
            pos += line.len();
            end = number;
            if parts.len() >= 32 {
                return;
            }
        }
        // Snapshot lookups must finish before updating the index. Otherwise
        // an insertion overwrites the original line before it is compared.
        for (number, digest, reference) in updates {
            let (origin, delta) = reference.unwrap_or((call, 0));
            lines.insert(
                number,
                (digest, origin, number.checked_add_signed(delta).unwrap()),
            );
        }
        if !reused {
            return;
        }
        parts.push(segment(first, end, previous, &body[offset..]));
        let mut compact = data.clone();
        compact.as_object_mut().unwrap().remove("text");
        compact["segments"] = Value::Array(parts);
        compact["call"] = json!(call);
        if compact.to_string().len() < size {
            *data = compact;
        }
    }

    pub fn compact(&mut self, call: usize, name: &str, args: &Value, text: &mut String) {
        if text.len() < 1024
            || !matches!(
                name,
                "get_session" | "get_artifact" | "get_spec" | "read_file" | "list_files"
            )
        {
            return;
        }
        // Execute reads before comparing. A changed file must always be sent.
        if name == "read_file" && args["refresh"] == true {
            return;
        }
        let mut normalized;
        let args = if name == "read_file" {
            normalized = args.clone();
            if let Some(path) = args["path"].as_str() {
                normalized["path"] = json!(normalized_path(path));
            }
            if let Some(fields) = normalized.as_object_mut() {
                fields.remove("refresh");
            }
            &normalized
        } else {
            args
        };
        let key: [u8; 32] = Sha256::new()
            .chain_update(name)
            .chain_update([0])
            .chain_update(args.to_string())
            .finalize()
            .into();
        let digest: [u8; 32] = Sha256::digest(text.as_bytes()).into();
        if name == "read_file" {
            if let Some((_, previous)) = self.reads.get(&key).filter(|(seen, _)| *seen == digest) {
                *text=json!({"unchangedSinceCall":previous,"message":"Reuse that result, request a line range, or set refresh=true if needed."}).to_string();
                return;
            }
        }
        if let Some((_, previous)) = self.reads.remove(&key).filter(|(seen, _)| *seen == digest) {
            *text = json!({"unchangedSinceCall":previous,"message":"Identical to that result. Reuse it, or repeat once to fetch the full content again."}).to_string();
        } else {
            self.reads.insert(key, (digest, call));
        }
    }
}

fn normalized_path(path: &str) -> std::path::PathBuf {
    std::path::Path::new(path)
        .components()
        .filter(|c| !matches!(c, std::path::Component::CurDir))
        .collect()
}

fn segment(start: usize, end: usize, previous: Option<(usize, isize)>, text: &str) -> Value {
    match previous {
        Some((0, delta)) => {
            json!({"startLine":start,"endLine":end,"unchangedSinceOpening":true,"sourceStartLine":start.checked_add_signed(delta).unwrap()})
        }
        Some((call, 0)) => json!({"startLine":start,"endLine":end,"unchangedSinceCall":call}),
        Some((call, delta)) => {
            json!({"startLine":start,"endLine":end,"unchangedSinceCall":call,"sourceStartLine":start.checked_add_signed(delta).unwrap()})
        }
        None => json!({"startLine":start,"endLine":end,"text":text}),
    }
}

#[test]
fn repeated_reads_are_compact_recoverable_and_scoped_to_one_worker() {
    let ledger = super::usage::Ledger::default();
    let worker = || Budget::new(Role::Review, ledger.track(Role::Review, Some(0)));
    let mut budget = worker();
    let data = "source".repeat(500);
    let mut text = data.clone();
    let args = json!({"path":"main"});
    budget.compact(1, "read_file", &args, &mut text);
    assert_eq!(text, data);
    budget.compact(2, "read_file", &args, &mut text);
    assert!(text.len() < 160 && text.contains("unchangedSinceCall"));
    for path in ["./main", "././main", "main"] {
        let mut same = data.clone();
        budget.compact(3, "read_file", &json!({"path":path}), &mut same);
        assert!(same.contains("unchangedSinceCall"));
    }
    for (mut current, tool, arg) in [
        (
            data.clone(),
            "read_file",
            json!({"path":"main","refresh":true}),
        ),
        (data.clone(), "read_file", json!({"path":"other"})),
        (data.clone(), "run_playwright", args.clone()),
        ("changed".repeat(500), "read_file", args.clone()),
    ] {
        let expected = current.clone();
        budget.compact(3, tool, &arg, &mut current);
        assert_eq!(current, expected);
    }
    let mut next = data.clone();
    worker().compact(1, "read_file", &args, &mut next);
    assert_eq!(next, data);
}

#[test]
fn reminder_uses_only_measured_deltas_from_this_role_and_visit() {
    let ledger = super::usage::Ledger::default();
    let mut budget = Budget::new(Role::Review, ledger.track(Role::Review, Some(2)));
    for (role, index, base) in [
        (Role::Coding, 2, Some(0)),
        (Role::Review, 1, Some(0)),
        (Role::Review, 2, None),
        (Role::Review, 2, Some(99_000)),
    ] {
        let mut t = ledger.track(role, Some(index));
        t.start("thread", &format!("{role:?}{index}{base:?}"), None, base);
        t.update(100_000);
        assert!(budget.reminder().is_none());
    }
    let mut t = ledger.track(Role::Review, Some(2));
    t.start("thread", "new", None, Some(100_000));
    t.update(147_000);
    assert!(budget.reminder().is_some());
    assert!(budget.reminder().is_none());
}

#[test]
fn coding_never_elides_a_shortened_last_line() {
    let ledger = super::usage::Ledger::default();
    let mut budget = Budget::new(Role::Coding, ledger.track(Role::Coding, Some(0)));
    let partial = "x".repeat(1500);
    let data = json!({"text":format!("{}\n{partial}","a".repeat(1000)), "startLine":1, "shortened":true, "nextLine":2});
    for call in 1..=2 {
        let mut part = data.clone();
        budget.range_excerpt(
            call,
            &json!({"path":"file"}),
            &mut part,
            data.to_string().len(),
        );
        let text = part.to_string();
        assert!(text.contains(&partial));
        if call == 2 {
            assert!(text.contains("unchangedSinceCall"));
        }
    }
}

#[test]
fn shifted_context_keeps_original_locations_and_always_delivers_changes() {
    let ledger = super::usage::Ledger::default();
    let mut b = Budget::new(Role::Coding, ledger.track(Role::Coding, Some(0)));
    let mut read = |call, text: String, refresh| {
        let mut data = json!({"text":text,"startLine":1,"shortened":false});
        let size = data.to_string().len();
        b.range_excerpt(
            call,
            &json!({"path":"job.rs","refresh":refresh}),
            &mut data,
            size,
        );
        data
    };
    let original = (1..=60)
        .map(|i| format!("fn unique_method_{i}() {{}}\n"))
        .collect::<String>();
    read(1, original.clone(), false);
    let shifted = format!("// inserted\n{original}").replace("method_35", "new_body");
    let result = read(2, shifted.clone(), false);
    assert!(result.to_string().contains("new_body"));
    assert!(result.to_string().contains("inserted"));
    assert_eq!(result["segments"][1]["sourceStartLine"], 1);
    assert_eq!(result["segments"][1]["unchangedSinceCall"], 1);
    assert!(result.to_string().len() < shifted.len() / 2);
    assert_eq!(
        read(3, shifted.clone(), false)["segments"][1]["unchangedSinceCall"],
        1
    );
    assert_eq!(read(4, shifted.clone(), true)["text"], shifted);
    let after = read(5, original, false);
    assert_eq!(after["segments"][0]["sourceStartLine"], 2);
    assert!(after.to_string().contains("method_35"));
}
