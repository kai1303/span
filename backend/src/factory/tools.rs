// Per-turn dynamic tools. No credentials, client-supplied workspace IDs, shell or
// external transports. Decisions are applied by the worker only after the turn.
use super::{
    agents::{Profile, Role},
    Run,
};
use serde_json::{json, Value};
use std::{
    io::Read,
    path::{Component, Path, PathBuf},
};
pub(super) type Result<T> = std::result::Result<T, &'static str>;
const INVALID: &str = "Invalid factory tool call.";
pub(super) const UNAVAILABLE: &str = "This source path is unavailable.";
pub(crate) struct Tools {
    pub(crate) testing_skill: Option<crate::agent_skills::Selection>,
    pub(super) budget: super::budget::Budget,
    pub definitions: Vec<Value>,
    pub tracker: Option<super::usage::Tracker>,
    pub adaptive: Option<&'static str>,
    pub thread_tokens: Option<u64>,
    pub(super) reports: super::knowledge_trace::Reports,
    pub decision: Option<(String, String)>,
    root: PathBuf,
    coding: bool,
    protected: std::collections::BTreeSet<String>,
    pub(super) replay_args: Option<Value>,
    pub(super) preview: Option<PathBuf>,
    pub(super) recordings: Vec<Value>,
    matrix: bool,
    span: bool,
    session: Value,
    artifact: Value,
    pub(super) spec: Value,
    pub(super) calls: usize,
    correction: Option<super::browser::Correction>,
    pub(super) browser_result: Option<&'static str>,
}
fn schema(name: &str, description: &str, field: Option<&str>) -> Value {
    let mut props = json!({});
    if let Some(key) = field {
        props[key] = json!({"type":"string"});
    }
    json!({"type":"function","name":name,"description":description,"inputSchema":{"type":"object","additionalProperties":false,"properties":props,"required":field.into_iter().collect::<Vec<_>>()},"deferLoading":false})
}
fn file_definition() -> Value {
    let mut tool = schema("read_file","Read a relative text file. Use 1-based startLine and endLine (inclusive) for targeted excerpts or to continue a shortened file. Use refresh only if an earlier result is no longer available.",Some("path"));
    let fields = &mut tool["inputSchema"]["properties"];
    for name in ["startLine", "endLine"] {
        fields[name] = json!({"type":"integer","minimum":1,"maximum":1000000});
    }
    fields["refresh"] = json!({"type":"boolean"});
    tool
}

const MAX_EXTRA: usize = 4;
const MAX_CALLS: usize = 100;
const MAX_REJECTIONS: usize = 4;

fn range_file_definition(coding: bool) -> Value {
    let mut tool = file_definition();
    if coding {
        let fields = &mut tool["inputSchema"]["properties"];
        fields["find"] = json!({"type":"string","minLength":1,"maxLength":128,"description":"Coding only. First literal match from startLine, up to 128 bytes. Omit endLine."});
        fields["contextLines"] = json!({"type":"integer","minimum":0,"maximum":12,"description":"Lines on each side of find (default 3)."});
    }
    let item = tool["inputSchema"].clone();
    tool["inputSchema"]["properties"]["also"] = json!({
        "type":"array","minItems":usize::from(!coding),"maxItems":MAX_EXTRA,"items":item,
        "description":"Batch related excerpts. Results follow request order, primary first. Retry only deferred ranges separately."
    });
    tool
}

fn requests(args: &Value) -> impl Iterator<Item = &Value> {
    std::iter::once(args).chain(args["also"].as_array().into_iter().flatten())
}

fn validate_read(args: &Value, batch: bool, coding: bool) -> Result<()> {
    // Coding helpers commonly spread [first, ...also] into a call. An empty
    // top-level list still reads the primary file. Nested lists remain invalid.
    if let Some(extra) = args.get("also") {
        if !batch
            || !extra
                .as_array()
                .is_some_and(|a| a.len() <= MAX_EXTRA && (coding || !a.is_empty()))
        {
            return Err(INVALID);
        }
    }
    for (index, request) in requests(args).enumerate() {
        let fields = request.as_object().ok_or(INVALID)?;
        if fields.keys().any(|k| {
            !(matches!(k.as_str(), "path" | "startLine" | "endLine" | "refresh")
                || coding && matches!(k.as_str(), "find" | "contextLines")
                || index == 0 && k == "also")
        }) || request["path"]
            .as_str()
            .is_none_or(|s| s.trim().is_empty() || s.len() > 2000)
        {
            return Err(INVALID);
        }
        lines(request)?;
        if let Some(find) = request.get("find") {
            if !find.as_str().is_some_and(|s| {
                !s.trim().is_empty() && s.len() <= 128 && !s.chars().any(char::is_control)
            }) || request.get("endLine").is_some()
                || request
                    .get("contextLines")
                    .is_some_and(|n| n.as_u64().is_none_or(|v| v > 12))
            {
                return Err(INVALID);
            }
        } else if request.get("contextLines").is_some() {
            return Err(INVALID);
        }
    }
    Ok(())
}

fn lines(args: &Value) -> Result<(usize, usize)> {
    let read = |key: &str, default| match args.get(key) {
        None => Ok(default),
        Some(value) => value
            .as_u64()
            .filter(|n| (1..=1_000_000).contains(n))
            .map(|n| n as usize)
            .ok_or(INVALID),
    };
    let start = read("startLine", 1)?;
    let end = read("endLine", usize::MAX)?;
    if end < start || args.get("refresh").is_some_and(|v| !v.is_boolean()) {
        return Err(INVALID);
    }
    Ok((start, end))
}

impl Tools {
    pub(super) fn new(run: &Run, role: Role, profile: &Profile, root: &Path) -> Self {
        let planning = role == Role::Intake && run.spec_kit.is_some();
        let mut definitions=vec![
   schema("handoff","Only for a read-only discussion requesting an edit or rerun. During execution finish directly. This cannot grant approval.",Some("summary")),
   schema("request_human_input","Stop for human help with a specific question.",Some("question")),
  ];
        definitions.push(json!({"type":"function","name":"record_knowledge_use",
            "description":"Record how one source in the current knowledge briefing affected this turn. Does not change the workflow.",
            "inputSchema":{"type":"object","additionalProperties":false,"required":["source","action"],
              "properties":{"source":{"type":"string","description":"Exact ref from this briefing."},
              "action":{"type":"string","description":"One public sentence describing the change, test or recommendation."}}},
              "deferLoading":false}));
        for &name in role.optional().iter().filter(|n| profile.enabled(n)) {
            match name{
    "run_playwright"=>definitions.push(super::browser::definition()),
    "source" if planning || matches!(role, Role::Coding | Role::Review) || run.implementation(role) => {
        if role != Role::Coding {definitions.push(schema("list_files","List snapshot entries. Use . for the root.",Some("path")));}
        definitions.push(range_file_definition(role == Role::Coding));
    },
    "source"=>{definitions.push(schema("list_files","List entries in a snapshot directory. Use . for the root.",Some("path")));definitions.push(file_definition());},
    "request_changes"=>definitions.push(schema(name,"Report a concrete defect to Coding with expected and actual behavior. Return a matching repair verdict.",Some("issue"))),
    _=>definitions.push(schema(name,match name{"get_spec"=>"Read the current specification for this ticket.","get_session"=>"Read this run's status and last agent report.",_=>"Read this candidate's patch and selected check results."},None)),
   }
        }
        let editor =
            role == Role::Coding && profile.enabled("source") && super::remote::on_worker();
        if editor {
            definitions.push(super::edit::definition());
        }
        let mut budget = super::budget::Budget::new(role, run.tracker(role));
        if planning || run.implementation(role) {
            if role == Role::Testing {
                definitions.retain(|tool| tool["name"] != "request_changes");
            }
            budget.enable_ranges();
        }
        Self {
            testing_skill: None,
            definitions,
            budget,
            tracker: Some(run.tracker(role)),
            adaptive: super::effort::target(run, role, profile),
            thread_tokens: None,
            decision: None,
            reports: super::knowledge_trace::Reports::new(run),
            calls: 0,
            correction: None,
            browser_result: None,
            root: root.to_path_buf(),
            coding: role == Role::Coding,
            protected: run.protected_paths.clone(),
            replay_args: None,
            preview: None,
            recordings: vec![],
            matrix: run.check == super::Check::Auto && run.browser_required(),
            span: run.check == super::Check::Auto
                && role == Role::Testing
                && run.browser_required()
                && root.join("src/domains/factory/Factory.tsx").is_file(),
            session: json!({"title":run.title,"stage":run.stage,"attempt":run.repairs.len()+1,"previous":run.turns.iter().rev().find(|t|!t.output.is_empty() && !t.discussion && (role != Role::Testing || t.role == Role::Testing)).map(|t|&t.output)}),
            artifact: json!({"patch":run.patch,"checks":run.checks,"check":run.check,"base":run.base}),
            spec: run
                .spec_kit
                .as_ref()
                .and_then(|k| k.handoff(run.check).ok())
                .map(|v| v["specKit"]["approved"].clone())
                .unwrap_or_else(|| json!({"title":run.title})),
        }
    }
    // Codex retains the original catalog on resume. Only the current checked
    // candidate can use handoff to request an edit or a fresh verification.
    pub(super) fn discussion(run: &Run, role: Role, profile: &Profile) -> Self {
        let mut tools = Self::new(run, role, profile, Path::new(""));
        if role == Role::Testing {
            tools.session["lastTestingReport"] = json!(run
                .turns
                .iter()
                .rev()
                .find(|t| t.role == role
                    && !t.discussion
                    && !t.test_plan
                    && t.attempt == run.repairs.len())
                .map(|t| &t.output));
        }
        tools.definitions.retain(|tool| {
            matches!(
                tool["name"].as_str(),
                Some("get_session" | "get_spec" | "get_artifact" | "handoff")
            )
        });
        tools
    }

    // Codex persists dynamic tool schemas at thread/start. This union is
    // discovery only. begin() still checks the active phase's definitions.
    pub(super) fn implementation_catalog(&self, run: &Run, root: &Path) -> Vec<Value> {
        let profile = run
            .profiles
            .get(&Role::Testing)
            .cloned()
            .unwrap_or_default();
        let testing = Self::new(run, Role::Testing, &profile, root);
        let mut catalog = self.definitions.clone();
        for tool in testing.definitions {
            if tool["name"] != "request_changes"
                && !catalog.iter().any(|t| t["name"] == tool["name"])
            {
                catalog.push(tool);
            }
        }
        catalog
    }

    pub(super) fn read_only(&mut self, turn: Option<&super::transcript::Turn>) {
        self.definitions.retain(|v| {
            matches!(
                v["name"].as_str(),
                Some("get_session" | "get_spec" | "get_artifact")
            )
        });
        if let Some(turn) = turn {
            self.session = json!({"agent":turn.role,"attempt":turn.attempt,"report":turn.output});
            self.artifact = json!({"activity":turn.activity});
        }
    }
    // Code-mode reads the joined text items as one JSON value, including
    // invalid requests. A separate prose response breaks the caller's parser.
    pub(crate) fn rejection(&self, p: &Value, reason: &str) -> Value {
        let text = if self.coding && p["tool"] == "read_file" {
            json!({"error":reason}).to_string()
        } else {
            reason.to_owned()
        };
        json!({"success":false,"contentItems":[{"type":"inputText","text":text}]})
    }

    // A rejected argument has no side effects. Let the model correct it in
    // the current turn. Never dispatch malformed calls or unknown tools.
    pub fn correction_for(&mut self, p: &Value) -> Option<&'static str> {
        let name = p["tool"].as_str()?;
        if !p["namespace"].is_null()
            || !self.definitions.iter().any(|t| t["name"] == name)
            || self.calls >= MAX_CALLS + MAX_REJECTIONS
        {
            return None;
        }
        let error = self.begin(p).err()?;
        let message = if self.calls >= MAX_CALLS {
            "Factory tool budget exhausted. No action was taken. Finish from existing evidence or report the specific missing evidence. Do not retry."
        } else {
            match name {
                "read_file" if self.budget.supports_ranges() && p["arguments"]["also"].as_array().is_some_and(|a|a.len()>MAX_EXTRA)=>
                    "Nothing was read. Split the request into batches of at most five files: one path plus up to four entries in also. Never nest also.",
                "read_file" if self.coding =>
                    "Nothing was read. Use a path with a positive startLine and optional endLine, or find (one literal up to 128 bytes) with optional contextLines 0–12. Batch up to four additional requests in also.",
                "read_file" if self.budget.supports_ranges()=>
                    "Nothing was read. Use a nonempty relative path, optional integer startLine <= endLine (1 through 1000000), boolean refresh, and at most four additional ranges in also.",
                "read_file"=>"Use one relative path per read_file call with optional positive startLine and endLine. No batch was read.",
                "edit_file"=>"Use one permitted source path and exact before and after strings (32 KiB each). No file was changed.",
                "list_files"=>"Supply only a nonempty path. Use . for the root.",
                "handoff"=>"Supply only a nonempty summary up to 2000 bytes.",
                "request_changes"=>"Supply only a nonempty issue up to 2000 bytes.",
                "request_human_input"=>"Supply only a nonempty question up to 2000 bytes.",
                "get_spec"|"get_session"|"get_artifact"=>"This tool accepts an empty arguments object only.",
                _=>error,
            }
        };
        self.calls += 1;
        Some(message)
    }
    // Resumed threads retain their original catalog. Deny stale tools here.
    pub fn unavailable(&mut self, p: &Value) -> bool {
        let name = p["tool"].as_str().unwrap_or_default();
        if self.calls < MAX_CALLS
            && p["namespace"].is_null()
            && matches!(
                name,
                "run_checks"
                    | "run_playwright"
                    | "plan_browser_check"
                    | "edit_file"
                    | "read_file"
                    | "list_files"
                    | "get_artifact"
                    | "get_session"
                    | "get_spec"
                    | "record_knowledge_use"
                    | "handoff"
                    | "request_changes"
                    | "request_human_input"
            )
            && !self.definitions.iter().any(|tool| tool["name"] == name)
        {
            self.calls += 1;
            return true;
        }
        false
    }

    pub(super) fn enable_checks(&mut self) {
        self.definitions.push(schema("run_checks", "Finish edits and run the selected Factory checks on a frozen snapshot. Supply a concise summary of your edits. Follow the returned browser or repair instructions before finishing.", Some("summary")));
    }

    pub(super) fn change_phase(&mut self, mut next: Self) {
        next.calls = self.calls;
        next.thread_tokens = self.thread_tokens;
        next.reports = std::mem::take(&mut self.reports);
        *self = next;
    }

    pub(crate) fn observe_context(&mut self, last: &Value) {
        if self.coding {
            if let Some(tokens) = last["inputTokens"].as_u64() {
                self.budget.observe_input(tokens);
            }
        }
    }

    pub(crate) fn context_compacted(&mut self) {
        if self.coding {
            self.budget.context_compacted();
        }
    }

    pub(super) fn correction_pending(&self) -> bool {
        self.correction.is_some()
    }

    pub fn begin(&self, p: &Value) -> Result<Value> {
        let name = p["tool"].as_str().ok_or(INVALID)?;
        if self.calls >= MAX_CALLS
            || !p["namespace"].is_null()
            || !self.definitions.iter().any(|t| t["name"] == name)
        {
            return Err(INVALID);
        }
        let args = p["arguments"].as_object().ok_or(INVALID)?;
        if name == "record_knowledge_use" {
            // Keep the model's note out of public activity and follow-up transcripts.
            return Ok(
                json!({"tool":{"id":format!("factory-{}",self.calls+1),"name":name,
                "arguments":"{}","status":"running"}}),
            );
        }
        if name == "run_playwright" {
            super::browser::validate(&p["arguments"])?;
            return Ok(
                json!({"tool":{"id":format!("factory-{}",self.calls+1),"name":name,
                "arguments":json!({"entry":args["entry"],"steps":args["steps"].as_array().unwrap().len()}).to_string(),"status":"running"}}),
            );
        }
        if name == "edit_file" {
            if !self.coding {
                return Err(INVALID);
            }
            let edit = super::edit::Edit::parse(&p["arguments"], &self.protected)?;
            return Ok(
                json!({"tool":{"id":format!("factory-{}",self.calls+1),"name":name,"arguments":edit.activity().to_string(),"status":"running"}}),
            );
        }
        if name == "read_file" {
            validate_read(&p["arguments"], self.budget.supports_ranges(), self.coding)?;
            // A literal may contain source. Keep it out of persisted activity.
            let mut public = p["arguments"].clone();
            for entry in public
                .get_mut("also")
                .and_then(Value::as_array_mut)
                .into_iter()
                .flatten()
            {
                entry.as_object_mut().unwrap().remove("find");
            }
            public.as_object_mut().unwrap().remove("find");
            return Ok(
                json!({"tool":{"id":format!("factory-{}",self.calls+1),"name":name,"arguments":public.to_string(),"status":"running"}}),
            );
        }
        let key = match name {
            "handoff" | "run_checks" => "summary",
            "request_human_input" => "question",
            "request_changes" => "issue",
            "list_files" => "path",
            _ => "",
        };
        if key.is_empty() && !args.is_empty()
            || !key.is_empty()
                && (args.len() != 1
                    || args
                        .get(key)
                        .and_then(Value::as_str)
                        .is_none_or(|v| v.trim().is_empty() || v.len() > 2000))
        {
            return Err(INVALID);
        }
        Ok(
            json!({"tool":{"id":format!("factory-{}",self.calls+1),"name":name,"arguments":p["arguments"].to_string(),"status":"running"}}),
        )
    }
    async fn batch(&mut self, args: &Value) -> Result<Value> {
        let root = self.root.clone();
        let args_copy = args.clone();
        let coding = self.coding;
        let tight = self.budget.tight();
        let reads = tokio::task::spawn_blocking(move || {
            requests(&args_copy)
                .map(|item| read_request(&root, item, coding, tight))
                .collect::<Vec<_>>()
        })
        .await
        .map_err(|_| UNAVAILABLE)?;
        if reads.iter().all(Result::is_err) {
            return Err(reads[0].as_ref().unwrap_err());
        }
        // Keep the response structured. Reserve space for the envelope and
        // errors before recording hashes so a deferred range is always fresh.
        let mut remaining = if !coding {
            47_000
        } else if tight {
            9_000
        } else {
            16_000
        };
        let mut results = Vec::new();
        for (item, read) in requests(args).zip(reads) {
            let mut data = match read {
                Ok(data) => data,
                Err(error) => {
                    results.push(json!({"error":error}));
                    continue;
                }
            };
            data["call"] = json!(self.calls);
            let size = data.to_string().len();
            if size > remaining {
                results.push(json!({"error":"Deferred. Request a smaller range separately."}));
                continue;
            }
            self.budget.range_excerpt(self.calls, item, &mut data, size);
            remaining -= data.to_string().len();
            results.push(data);
        }
        Ok(json!({"results":results}))
    }

    async fn record(&mut self, args: &Value) -> Result<Value> {
        let root = self.preview.as_ref().unwrap_or(&self.root);
        if !self.matrix {
            return super::browser::record(root, args, None, false)
                .await
                .map(super::browser::Capture::keep);
        }
        // A single validated flow, no extra agent-specified programs or retries.
        let mobile = args["viewport"] == "mobile";
        self.recordings.clear();
        let mut captures = Vec::with_capacity(4);
        for small in [mobile, !mobile] {
            let mut plan = args.clone();
            plan["viewport"] = json!(if small { "mobile" } else { "desktop" });
            // Each child has a separate browser, process group and video directory.
            let (dark, light) = tokio::join!(
                super::browser::record(root, &plan, Some("dark"), self.span),
                super::browser::record(root, &plan, Some("light"), self.span)
            );
            for capture in [dark, light] {
                let capture = capture?;
                if capture.result["passed"] != true {
                    return Ok(capture.keep());
                }
                captures.push(capture);
            }
        }
        let mut primary = captures.remove(0).keep();
        self.recordings
            .extend(captures.into_iter().map(super::browser::Capture::keep));
        primary["matrix"] = json!("Desktop and mobile, dark and light passed.");
        Ok(primary)
    }

    pub async fn call(&mut self, p: &Value) -> Result<(Value, Value)> {
        let mut event = self.begin(p)?;
        self.calls += 1;
        let name = p["tool"].as_str().unwrap();
        let args = &p["arguments"];
        let data = match name {
            "run_checks" => {
                return Err("Factory verification is unavailable outside an implementation turn.")
            }
            "record_knowledge_use" => self.reports.record(args),
            "edit_file" => super::edit::Edit::parse(args, &self.protected)?.apply(&self.root),
            "run_playwright" if self.browser_result.is_some() && self.correction.is_none() => {
                Err("No further recording is allowed for this candidate.")
            }
            "run_playwright" if self.correction.take().is_some_and(|c| !c.accepts(args)) => {
                Err("Correction rejected. Only the incompatible assertion can change.")
            }
            "run_playwright" => {
                // Remember only safe steps that Testing actually attempted.
                // A corrected assertion supersedes the previous attempt.
                self.replay_args =
                    (self.matrix && super::browser::replayable(args)).then(|| args.clone());
                let mut result = self.record(args).await;
                if self.browser_result.is_none() {
                    if let Ok(data) = &mut result {
                        self.correction = super::browser::Correction::offer(args, data);
                    }
                }
                self.browser_result = Some(match &result {
                    Ok(data) if data["passed"] == true => "passed",
                    Ok(data) if data["failure"] == "assertion" => "failed",
                    Err(message) if *message == super::browser::TIMEOUT => "timeout",
                    _ => "blocked",
                });
                result
            }
            "get_session" => Ok(self.session.clone()),
            "get_spec" => Ok(self.spec.clone()),
            "get_artifact" => Ok(self.artifact.clone()),
            "read_file" if args.get("also").is_some() => self.batch(args).await,
            "read_file" => {
                let root = self.root.clone();
                let request = args.clone();
                let coding = self.coding;
                let tight = self.budget.tight();
                tokio::task::spawn_blocking(move || read_request(&root, &request, coding, tight))
                    .await
                    .map_err(|_| UNAVAILABLE)?
            }
            "list_files" => {
                let root = self.root.clone();
                let path = args["path"].as_str().unwrap().to_string();
                tokio::task::spawn_blocking(move || source(&root, &path, true, (1, usize::MAX)))
                    .await
                    .map_err(|_| UNAVAILABLE)?
            }
            _ => {
                let message = args
                    .as_object()
                    .unwrap()
                    .values()
                    .next()
                    .unwrap()
                    .as_str()
                    .unwrap();
                if self.decision.is_some() {
                    Err("A decision has already been submitted.")
                } else {
                    self.decision = Some((name.to_owned(), message.to_owned()));
                    Ok(json!({"accepted":true,"pendingValidation":true}))
                }
            }
        };
        let success =
            data.is_ok() && (name != "run_playwright" || self.browser_result == Some("passed"));
        let mut data = data.unwrap_or_else(|error| json!({"error":error}));
        let file = success && name == "read_file" && args.get("also").is_none();
        if file && self.budget.supports_ranges() {
            data["call"] = json!(self.calls);
        }
        let mut text = data.to_string();
        if text.len() > 48000 {
            text = json!({"preview":&text[..text.floor_char_boundary(45000)],"shortened":true})
                .to_string();
        } else if file && self.budget.supports_ranges() {
            self.budget
                .range_excerpt(self.calls, args, &mut data, text.len());
            if data.get("segments").is_some() {
                text = data.to_string();
            }
        } else if success && (file || name != "read_file") {
            self.budget.compact(self.calls, name, args, &mut text);
        }
        event["tool"]["status"] = json!("completed");
        event["tool"]["outcome"] = json!(if success { "success" } else { "failed" });
        // Do not duplicate repository contents, tickets or patches into chat history.
        event["tool"]["result"] = json!(if name == "edit_file" && success {
            "File edited".to_string()
        } else if success && name != "run_playwright" {
            if let Some(results) = data["results"].as_array().filter(|_| name == "read_file") {
                let excerpts = results
                    .iter()
                    .map(|entry| match entry.get("error") {
                        Some(error)
                            if error.as_str().is_some_and(|s| s.starts_with("Deferred")) =>
                        {
                            "Deferred"
                        }
                        Some(_) => "Unavailable",
                        None if entry["found"] == false => "No match",
                        None if entry.get("segments").is_some() => "Reused",
                        None => "Read",
                    })
                    .collect::<Vec<_>>();
                json!({"excerpts":excerpts,"bytes":text.len()}).to_string()
            } else {
                format!("Returned {} bytes", text.len())
            }
        } else {
            text.clone()
        });
        let mut notices = Vec::new();
        if matches!(self.calls, 75 | 90 | 98 | MAX_CALLS) {
            let left = MAX_CALLS - self.calls;
            notices.push(format!("Remaining Factory calls: {left}. Reuse earlier results. Finish outstanding requirements and hand off when ready. Report missing evidence honestly."));
        }
        if let Some(reminder) = self.budget.reminder() {
            notices.push(reminder.into());
        }
        if let Some(notice) = self.budget.context_notice() {
            notices.push(notice.to_owned());
        }
        if self.coding && !notices.is_empty() {
            // Use the final wire representation, preserving range references,
            // compact responses and preview limits. Never resend the raw data.
            let mut wire: Value = serde_json::from_str(&text).map_err(|_| INVALID)?;
            if let Some(fields) = wire.as_object_mut() {
                fields.insert("notices".into(), json!(notices));
                notices.clear();
                text = wire.to_string();
            }
        }
        let mut content = vec![json!({"type":"inputText","text":text})];
        content.extend(
            notices
                .into_iter()
                .map(|s| json!({"type":"inputText","text":s})),
        );
        Ok((json!({"success":success,"contentItems":content}), event))
    }
}
// Anchor each lookup to the previous open directory. The writable
// checkout can change between calls, including replacement with symlinks.
pub(super) fn open_text(root: &Path, path: &str) -> Result<std::fs::File> {
    use rustix::fs::{open, openat, Mode, OFlags};
    let flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK;
    let mut fd = open(root, flags | OFlags::DIRECTORY, Mode::empty()).map_err(|_| UNAVAILABLE)?;
    for part in Path::new(path).components() {
        match part {
            Component::CurDir => continue,
            Component::Normal(v) if allowed(v) => {
                fd = openat(&fd, v, flags, Mode::empty()).map_err(|_| UNAVAILABLE)?;
            }
            _ => return Err(UNAVAILABLE),
        }
    }
    let file = std::fs::File::from(fd);
    if !file.metadata().is_ok_and(|m| m.is_file()) {
        return Err(UNAVAILABLE);
    }
    Ok(file)
}

fn allowed(name: &std::ffi::OsStr) -> bool {
    let lower = name.to_string_lossy().to_ascii_lowercase();
    lower != ".git" && !lower.starts_with(".env")
}

// Read the current checkout on every request. The budget may replace verified
// overlaps with references only after the new excerpt fits in the response.
fn read_request(root: &Path, args: &Value, coding: bool, tight: bool) -> Result<Value> {
    let path = args["path"].as_str().ok_or(INVALID)?;
    let (start, end) = lines(args)?;
    if !coding {
        return source(root, path, false, (start, end));
    }
    super::coding_reads::excerpt(root, path, args, start, end, tight)
}

pub(super) fn source(
    root: &Path,
    path: &str,
    list: bool,
    (start, end): (usize, usize),
) -> Result<Value> {
    if list {
        let mut target = root.to_path_buf();
        for part in Path::new(path).components() {
            match part {
                Component::CurDir => continue,
                Component::Normal(v) if allowed(v) => target.push(v),
                _ => return Err(UNAVAILABLE),
            }
            if target
                .symlink_metadata()
                .map_err(|_| UNAVAILABLE)?
                .is_symlink()
            {
                return Err(UNAVAILABLE);
            }
        }
        let mut names = std::fs::read_dir(target)
            .map_err(|_| UNAVAILABLE)?
            .flatten()
            .filter_map(|f| f.file_name().into_string().ok())
            .filter(|v| allowed(v.as_ref()))
            .take(500)
            .collect::<Vec<_>>();
        names.sort();
        return Ok(json!({"entries":names}));
    }
    // Seek only within a bounded snapshot. Keep the original response byte limit.
    use std::io::{BufRead, BufReader};
    let file = open_text(root, path)?;
    let mut reader = BufReader::new(file.take(8 * 1024 * 1024));
    for _ in 1..start {
        if reader.skip_until(b'\n').map_err(|_| UNAVAILABLE)? == 0 {
            return Err(UNAVAILABLE);
        }
    }
    let mut buf = Vec::new();
    reader
        .take(32001)
        .read_to_end(&mut buf)
        .map_err(|_| UNAVAILABLE)?;
    let n = buf
        .iter()
        .enumerate()
        .filter(|(_, b)| **b == b'\n')
        .nth(end - start)
        .map(|(i, _)| i + 1)
        .unwrap_or(buf.len());
    let n = n.min(32000);
    let text = match std::str::from_utf8(&buf[..n]) {
        Ok(s) => s,
        Err(e) if e.error_len().is_none() && buf.len() > n => {
            std::str::from_utf8(&buf[..e.valid_up_to()]).map_err(|_| UNAVAILABLE)?
        }
        _ => return Err(UNAVAILABLE),
    };
    let shortened = text.len() < buf.len();
    let mut result = json!({"text":text,"shortened":shortened,"startLine":start});
    if shortened {
        let count = text.bytes().filter(|&b| b == b'\n').count();
        if count > 0 {
            result["nextLine"] = json!(start + count);
        }
    }
    Ok(result)
}

#[cfg(test)]
mod scoped_tests {
    use super::*;

    #[test]
    fn review_can_follow_a_line_range_past_a_large_prefix_without_repeating_content() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("large"),
            format!("{}boundary\nend\n", "data\n".repeat(6500)),
        )
        .unwrap();
        let first = source(dir.path(), "large", false, (1, usize::MAX)).unwrap();
        assert_eq!(first["nextLine"], 6401);
        let last = source(dir.path(), "large", false, (6501, 6501)).unwrap();
        assert_eq!(last["text"], "boundary\n");
        assert_eq!(last["nextLine"], 6502);
        assert!(lines(&json!({"startLine":2,"endLine":1})).is_err());
        assert!(source(dir.path(), "../large", false, (1, 2)).is_err());
    }

    #[test]
    fn only_active_testing_can_submit_browser_steps() {
        let run = super::super::tests::run(String::new());
        let mut profile = Profile::default();
        let call = json!({"tool":"run_playwright","arguments":{"entry":"index.html","steps":[{"action":"expect_visible","selector":"button","value":""}]}});
        let mut old = call.clone();
        old["tool"] = json!("plan_browser_check");
        for role in [
            Role::Intake,
            Role::Coding,
            Role::Testing,
            Role::Review,
            Role::Delivery,
        ] {
            let mut t = Tools::new(&run, role, &profile, Path::new(""));
            assert!(t.begin(&old).is_err());
            assert!(t.unavailable(&old));
            assert_eq!(t.begin(&call).is_ok(), role == Role::Testing);
            assert!(Tools::discussion(&run, role, &profile)
                .begin(&call)
                .is_err());
        }
        profile.disabled.push("run_playwright".into());
        assert!(Tools::new(&run, Role::Testing, &profile, Path::new(""))
            .begin(&call)
            .is_err());
    }

    #[tokio::test]
    async fn coding_read_is_one_parseable_result_at_both_budget_thresholds() {
        let run = super::super::tests::run(String::new());
        let root = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join("job.rs"), "fn private_body() {}").unwrap();
        let mut tools = Tools::new(&run, Role::Coding, &Profile::default(), root.path());
        let ledger = super::super::usage::Ledger::default();
        let mut tracker = ledger.track(Role::Coding, Some(1));
        tools.budget =
            super::super::budget::Budget::new(Role::Coding, ledger.track(Role::Coding, Some(1)));
        tracker.start("thread", "visit", None, Some(0));
        tracker.update(121_000);
        tools.calls = 74;
        let p = json!({"tool":"read_file","arguments":{"path":"job.rs","also":[{"path":"missing.rs"}]}});
        let (response, event) = tools.call(&p).await.unwrap();
        // Code-mode concatenates each text item before calling JSON.parse.
        let payload = response["contentItems"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["text"].as_str().unwrap())
            .collect::<Vec<_>>()
            .join("\n");
        let body: Value = serde_json::from_str(&payload).unwrap();
        assert_eq!(body["results"][0]["text"], "fn private_body() {}");
        assert_eq!(body["results"][1]["error"], UNAVAILABLE);
        assert_eq!(body["notices"].as_array().unwrap().len(), 2);
        assert!(!event.to_string().contains("private_body"));
        let (next, _) = tools.call(&p).await.unwrap();
        assert!(!next.to_string().contains("notices"));
    }

    #[tokio::test]
    async fn oversized_read_is_correctable_without_partial_execution_or_a_restart() {
        let r = super::super::tests::run(String::new());
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("hello"), "hello\n").unwrap();
        let mut intake = Tools::new(&r, Role::Intake, &Profile::default(), dir.path());
        let mut bad =
            json!({"tool":"read_file","arguments":{"path":"hello","also":[{"path":"hello"}]}});
        assert!(intake
            .correction_for(&bad)
            .unwrap()
            .contains("one relative path"));
        bad["arguments"] = json!({"path":"hello"});
        assert!(intake.call(&bad).await.is_ok());
        let mut t = Tools::new(&r, Role::Coding, &Profile::default(), dir.path());
        let mut p = json!({"tool":"read_file","arguments":{"path":"hello","also":vec![json!({"path":"hello"});7]}});
        let reason = t.correction_for(&p).unwrap();
        assert!(reason.contains("five"));
        let error = t.rejection(&p, reason);
        assert_eq!(error["success"], false);
        let parsed: Value =
            serde_json::from_str(error["contentItems"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(parsed["error"], reason);
        assert!(t.begin(&p).is_err());
        assert_eq!(t.calls, 1);
        p["arguments"] = json!({"path":"hello","startLine":3,"endLine":1});
        assert!(t.correction_for(&p).unwrap().contains("startLine"));
        p["arguments"] = json!({"path":"hello"});
        assert!(t.correction_for(&p).is_none());
        let result = t.call(&p).await.unwrap().0;
        assert!(result["contentItems"][0]["text"]
            .as_str()
            .unwrap()
            .contains("hello"));
        assert!(t
            .correction_for(&json!({"tool":"unknown","arguments":{}}))
            .is_none());
        p["namespace"] = json!("other");
        assert!(t.correction_for(&p).is_none() && t.begin(&p).is_err());
        p["namespace"] = Value::Null;
        t.calls = MAX_CALLS - 1;
        let reply = t.call(&p).await.unwrap().0;
        let body: Value =
            serde_json::from_str(reply["contentItems"][0]["text"].as_str().unwrap()).unwrap();
        assert!(body["notices"][0].as_str().unwrap().contains("Remaining"));
        for _ in 0..MAX_REJECTIONS {
            assert!(t.correction_for(&p).unwrap().contains("exhausted"));
        }
        assert!(t.correction_for(&p).is_none() && t.begin(&p).is_err());
    }

    #[test]
    fn invalid_browser_steps_can_be_corrected_without_opening_a_new_turn() {
        let r = super::super::tests::run(String::new());
        let mut t = Tools::new(&r, Role::Testing, &Profile::default(), Path::new(""));
        let mut call = json!({"tool":"run_playwright","arguments":{"entry":"index.html","steps":[{"action":"click","selector":"button","value":""}]}});
        assert!(t.correction_for(&call).unwrap().contains("assertion"));
        assert!(t.replay_args.is_none());
        assert_eq!(t.calls, 1);
        call["arguments"]["steps"][0]["action"] = json!("expect_visible");
        assert!(t.correction_for(&call).is_none());
        assert!(t.begin(&call).is_ok());
        assert!(super::super::browser::replayable(&call["arguments"]));
        call["arguments"]["steps"][0] =
            json!({"action":"expect_text","selector":"div","value":"password=private"});
        assert!(!super::super::browser::replayable(&call["arguments"]));
        call["arguments"]["steps"][0] =
            json!({"action":"expect_value","selector":"input","value":"private"});
        assert!(!super::super::browser::replayable(&call["arguments"]));
    }
}

#[tokio::test]
async fn editor_redacts_source_and_does_not_survive_testing_handoff() {
    let root = tempfile::tempdir().unwrap();
    let run = super::tests::run(String::new());
    let mut tools = Tools::new(&run, Role::Coding, &Profile::default(), root.path());
    let p = json!({"tool":"edit_file","arguments":{"path":"app.rs","before":"","after":"fn private_body() {}"}});
    assert!(tools.begin(&p).is_err());
    tools.definitions.push(super::edit::definition());
    assert!(!tools
        .begin(&p)
        .unwrap()
        .to_string()
        .contains("private_body"));
    let (response, event) = tools.call(&p).await.unwrap();
    assert_eq!(response["success"], true);
    assert!(!event.to_string().contains("private_body"));
    assert!(!response.to_string().contains("private_body"));
    for role in [Role::Testing, Role::Review, Role::Delivery, Role::Intake] {
        tools.change_phase(Tools::new(&run, role, &Profile::default(), root.path()));
        assert!(tools.unavailable(&p));
        assert!(tools.call(&p).await.is_err());
    }
}
