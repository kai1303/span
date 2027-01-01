// Only Span launches the trusted driver. The candidate supplies static browser assets,
// never a server command, Node module, Playwright program or recording destination.
use rustix::process::{kill_process_group, Pid, Signal};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{os::unix::fs::PermissionsExt, path::Path, process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, time::timeout};

pub(super) const TIMEOUT: &str = "Browser check exceeded 60 seconds. Inspect the offline preview.";
pub(super) const INVALID: &str =
    "Use a snapshot HTML path and 1–40 browser steps ending in an assertion.";
const UNAVAILABLE: &str = "Playwright could not record this preview. Check the HTML entry, browser and FFmpeg installation.";
const ACTIONS: [&str; 8] = [
    "click",
    "fill",
    "press",
    "expect_text",
    "expect_value",
    "expect_visible",
    "expect_enabled",
    "expect_disabled",
];
type Result<T> = std::result::Result<T, &'static str>;

pub(super) fn definition() -> Value {
    json!({"type":"function","name":"run_playwright","deferLoading":false,
        "description":"End with an expect_* assertion, never with a click. Record one complete offline browser test against the candidate. Use a relative HTML file and CSS selectors. Use expect_enabled or expect_disabled for button state. For these actions, click and expect_visible set value to an empty string. expect_text matches visible text including output. expect_value checks input, textarea or select values. Only retry when retryAllowed is true. Use synthetic values only.",
        "inputSchema":{"type":"object","additionalProperties":false,"required":["entry","steps"],
            "properties":{"entry":{"type":"string"},"spanExample":{"type":"boolean","description":"Only for Span index.html. Use built-in synthetic Factory sessions instead of the empty offline workspace."},"viewport":{"type":"string","enum":["desktop","mobile"]},"steps":{"type":"array","minItems":1,"maxItems":40,
                "items":{"type":"object","additionalProperties":false,"required":["action","selector","value"],
                    "properties":{"action":{"type":"string","enum":ACTIONS},"selector":{"type":"string"},"value":{"type":"string"}}}}}}})
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Plan {
    entry: String,
    #[serde(default, rename = "spanExample")]
    span_example: bool,
    viewport: Option<String>,
    steps: Vec<Step>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Step {
    action: String,
    selector: String,
    value: String,
}

pub(super) fn validate(args: &Value) -> Result<()> {
    let plan: Plan = serde_json::from_value(args.clone()).map_err(|_| INVALID)?;
    if !matches!(plan.viewport.as_deref(), None | Some("desktop" | "mobile"))
        || (plan.span_example && plan.entry != "index.html")
        || !plan.entry.ends_with(".html")
        || plan.entry.len() > 512
        || plan
            .entry
            .split('/')
            .any(|p| p.is_empty() || p.starts_with('.') || p.contains(['\\', ':', '?', '#', '%']))
        || !(1..=40).contains(&plan.steps.len())
        || !plan.steps.last().unwrap().action.starts_with("expect_")
        || plan.steps.iter().any(|step| {
            !ACTIONS.contains(&step.action.as_str())
                || step.selector.trim().is_empty()
                || step.selector.len() > 300
                || step.value.len() > 500
                || (matches!(step.action.as_str(), "expect_enabled" | "expect_disabled")
                    && !step.value.is_empty())
                || (matches!(step.action.as_str(), "press" | "expect_text")
                    && step.value.trim().is_empty())
        })
    {
        return Err(INVALID);
    }
    Ok(())
}

// Only retry a validated, read-only example flow. Do not retain typed values,
// credentials, arbitrary extra properties or raw tool messages.
#[derive(Clone, Debug, serde::Serialize, Deserialize)]
pub(super) struct Replay {
    pub tree: String,
    pub generation: u64,
    pub args: Value,
}
pub(super) fn replayable(args: &Value) -> bool {
    if validate(args).is_err() {
        return false;
    }
    let encoded = args.to_string();
    encoded.len() <= 16384
        && super::transcript::clean(&encoded) == encoded
        && args["steps"].as_array().is_some_and(|steps| {
            steps.iter().all(|s| {
                matches!(
                    s["action"].as_str(),
                    Some(
                        "click"
                            | "expect_visible"
                            | "expect_enabled"
                            | "expect_disabled"
                            | "expect_text"
                    )
                ) && (s["action"] == "expect_text" || s["value"] == "")
            })
        })
}

// A malformed matcher is distinct from a valid assertion that found a defect.
// Keep the submitted plan only in this Testing session, never in the transcript.
pub(super) struct Correction {
    plan: Value,
    index: usize,
    allowed: &'static [&'static str],
}

impl Correction {
    pub(super) fn offer(plan: &Value, result: &mut Value) -> Option<Self> {
        if result["failure"] != "invalid_assertion" || result["passed"] != false {
            return None;
        }
        let index = usize::try_from(result["failedStep"].as_u64()?)
            .ok()?
            .checked_sub(1)?;
        let step = &plan["steps"][index];
        if step["action"] != "expect_value" {
            return None;
        }
        let expected = step["value"].as_str()?.trim();
        let allowed: &'static [&'static str] = match result["target"].as_str()? {
            "button" if expected.eq_ignore_ascii_case("disabled") => &["expect_disabled"],
            "button" if expected.eq_ignore_ascii_case("enabled") => &["expect_enabled"],
            "button" if matches!(expected, "" | "true" | "false") => {
                &["expect_disabled", "expect_enabled"]
            }
            "output" | "button" if !expected.is_empty() => &["expect_text"],
            _ => return None,
        };
        result["retryAllowed"] = json!(true);
        result["allowedActions"] = json!(allowed);
        result["hint"] = json!("Replay the full flow once. Change only the failed matcher. Keep the selector and expected text unchanged. For enabled or disabled state use an empty value.");
        Some(Self {
            plan: plan.clone(),
            index,
            allowed,
        })
    }

    pub(super) fn accepts(mut self, next: &Value) -> bool {
        let action = next["steps"][self.index]["action"]
            .as_str()
            .unwrap_or_default();
        if !self.allowed.contains(&action) {
            return false;
        }
        let step = &mut self.plan["steps"][self.index];
        step["action"] = json!(action);
        if action != "expect_text" {
            step["value"] = json!("");
        }
        self.plan == *next
    }
}

struct Group(Pid);
impl Drop for Group {
    fn drop(&mut self) {
        let _ = kill_process_group(self.0, Signal::KILL);
    }
}

// Retain only recordings attached to the transcript. Dropping a cancelled
// or partially failed matrix removes every unreported video.
pub(super) struct Capture {
    dir: tempfile::TempDir,
    pub result: Value,
}
impl Capture {
    pub fn keep(self) -> Value {
        let _ = self.dir.keep();
        self.result
    }
}

pub(super) async fn record(
    root: &Path,
    args: &Value,
    theme: Option<&str>,
    span: bool,
) -> Result<Capture> {
    validate(args)?;
    if args["spanExample"] == true && !span {
        return Err(INVALID);
    }
    let dir = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .prefix("span-recording-")
        .tempdir()
        .map_err(|_| UNAVAILABLE)?;
    let script = if super::remote::on_worker() {
        std::env::current_exe()
            .map_err(|_| UNAVAILABLE)?
            .with_file_name("server")
            .join("factory-playwright.mjs")
    } else {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../server/factory-playwright.mjs")
    };
    let mut child = Command::new("node")
        .arg(script)
        .current_dir(dir.path())
        .env_clear()
        .env("PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")
        .env("HOME", std::env::var_os("HOME").ok_or(UNAVAILABLE)?)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| UNAVAILABLE)?;
    let _group = Group(Pid::from_raw(child.id().ok_or(UNAVAILABLE)? as i32).ok_or(UNAVAILABLE)?);
    let input = json!({"root":root,"plan":args,"theme":theme,"span":span}).to_string();
    let output = timeout(Duration::from_secs(60), async {
        child
            .stdin
            .take()
            .ok_or(UNAVAILABLE)?
            .write_all(input.as_bytes())
            .await
            .map_err(|_| UNAVAILABLE)?;
        child.wait_with_output().await.map_err(|_| UNAVAILABLE)
    })
    .await
    .map_err(|_| TIMEOUT)??;
    let video = dir.path().join("test.webm");
    if !output.status.success()
        || !video
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() > 512)
    {
        return Err(UNAVAILABLE);
    }
    let mut result: Value = serde_json::from_slice(&output.stdout).map_err(|_| UNAVAILABLE)?;
    if !result["passed"].is_boolean() {
        return Err(UNAVAILABLE);
    }
    if !valid_recording(&video) {
        return Err(UNAVAILABLE);
    }
    if let Some(theme) = theme {
        result["theme"] = json!(theme);
    }
    result["recording"] = json!(video);
    result["viewport"] = json!(args["viewport"].as_str().unwrap_or("desktop"));
    Ok(Capture { dir, result })
}

impl super::View {
    // Resolve an opaque turn reference inside this workspace. A client can never
    // supply a file path or retrieve a recording belonging to another run.
    pub(crate) async fn recording(&self, id: &str, started: i64, index: usize) -> Option<Vec<u8>> {
        let run = self
            .board
            .runs
            .iter()
            .find(|r| r.id == id && r.stage != super::Stage::Discarded)?;
        let turn = run
            .turns
            .iter()
            .find(|t| t.started == started && t.role == super::agents::Role::Testing)?;
        let tool = &turn.activity.get(index)?["tool"];
        if tool["name"] != "run_playwright" || tool["status"] != "completed" {
            return None;
        }
        let result: Value = serde_json::from_str(tool["result"].as_str()?).ok()?;
        let path = std::path::PathBuf::from(result["recording"].as_str()?);
        tokio::task::spawn_blocking(move || read_recording(&path))
            .await
            .ok()?
    }
}

fn valid_recording(path: &Path) -> bool {
    use std::io::Read;
    let Some(dir) = path.parent() else {
        return false;
    };
    let mut header = [0; 4];
    path.file_name().is_some_and(|name| name == "test.webm")
        && dir
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.starts_with("span-recording-"))
        && dir.parent().and_then(|p| p.canonicalize().ok())
            == std::env::temp_dir().canonicalize().ok()
        && dir.symlink_metadata().is_ok_and(|m| m.is_dir())
        && path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && (513..=32 * 1024 * 1024).contains(&m.len()))
        && std::fs::File::open(path)
            .and_then(|mut f| f.read_exact(&mut header))
            .is_ok()
        && header == [0x1a, 0x45, 0xdf, 0xa3]
}

// Verify retained proof, not just the model's verdict or a string in the check log.
pub(super) fn recorded(turn: &super::transcript::Turn) -> bool {
    let mut matrix = std::collections::BTreeSet::new();
    for event in &turn.activity {
        let tool = &event["tool"];
        if tool["name"] != "run_playwright" || tool["status"] != "completed" {
            continue;
        }
        let Ok(result) = serde_json::from_str::<Value>(tool["result"].as_str().unwrap_or(""))
        else {
            return false;
        };
        if result["failure"] == "invalid_assertion" && result["retryAllowed"] == true {
            continue;
        }
        if result["passed"] != true
            || tool["outcome"] != "success"
            || result["completed"] != result["total"]
            || !matches!(result["total"].as_u64(), Some(1..=40))
            || !matches!(result["viewport"].as_str(), Some("desktop" | "mobile"))
            || !matches!(result["theme"].as_str(), Some("light" | "dark"))
            || !result["recording"]
                .as_str()
                .is_some_and(|p| valid_recording(Path::new(p)))
        {
            return false;
        }
        matrix.insert(format!("{}:{}", result["viewport"], result["theme"]));
    }
    matrix.len() == 4
}

// Give Review the same workspace-scoped references as the chat player. Never
// let a model supply a local path, or imply it has watched the video.
pub(super) fn review_recordings(id: &str, turn: &super::transcript::Turn) -> Vec<Value> {
    turn.activity.iter().enumerate().filter_map(|(index,event)| {
        let tool = &event["tool"];
        if tool["name"] != "run_playwright" || tool["status"] != "completed" || tool["outcome"] != "success" { return None; }
        let result: Value = serde_json::from_str(tool["result"].as_str()?).ok()?;
        if result["passed"] != true || result["completed"] != result["total"]
            || !matches!(result["total"].as_u64(),Some(1..=40))
            || !valid_recording(Path::new(result["recording"].as_str()?)) {return None;}
        Some(json!({"ref":format!("runs/{id}/recordings/{}/{index}",turn.started),
            "viewport":result["viewport"],"theme":result["theme"],"stepsPassed":result["completed"]}))
    }).collect()
}

pub(super) fn read_recording(path: &Path) -> Option<Vec<u8>> {
    use std::io::Read;
    if !valid_recording(path) {
        return None;
    }
    let mut bytes = Vec::new();
    const LIMIT: u64 = 32 * 1024 * 1024;
    std::fs::File::open(path)
        .ok()?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() as u64 <= LIMIT && bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3])).then_some(bytes)
}

// Require recorded evidence for changes to visible templates and styles.
// Only inspect diff headers, never classify by the words in the conversation.
pub(super) fn required(patch: &str) -> bool {
    patch
        .lines()
        .filter_map(|line| {
            line.strip_prefix("+++ b/")
                .or_else(|| line.strip_prefix("--- a/"))
        })
        .any(|file| {
            matches!(
                file.trim().rsplit('.').next(),
                Some("html" | "htm" | "css" | "scss" | "tsx" | "jsx" | "vue" | "svelte")
            )
        })
}

pub(super) fn allows(status: &str, answer: &Value) -> bool {
    status == "passed"
        || answer["verdict"] == "blocked"
        || (status == "failed" && answer["verdict"] == "repair")
}

#[test]
fn only_candidate_headers_trigger_ui_recording() {
    assert!(required("+++ b/src/form.tsx\n+<div/>"));
    assert!(required("--- a/site.css\n+++ /dev/null"));
    assert!(!required("+++ b/seats.mjs\n+// index.html"));
    assert!(validate(&json!({"entry":"index.html","viewport":"mobile","steps":[{"selector":"#count","action":"expect_visible","value":""}]})).is_ok());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limited_to_html_and_bounded_steps_with_final_proof() {
        let mut plan = json!({"entry":"index.html","steps":[{"action":"expect_text","selector":"output","value":"Done"}]});
        assert!(validate(&plan).is_ok());
        for path in [
            "../test.html",
            "https://other.test/index.html",
            "/index.html",
            "dir/.env/index.html",
            "test.js",
        ] {
            plan["entry"] = json!(path);
            assert!(validate(&plan).is_err());
        }
        plan["entry"] = json!("demo/index.html");
        for action in ["evaluate", "click", "expect_unknown"] {
            plan["steps"][0]["action"] = json!(action);
            assert!(validate(&plan).is_err());
        }
    }
    #[test]
    fn correction_preserves_the_full_flow_and_expected_state() {
        let plan = json!({"entry":"index.html","steps":[
            {"action":"click","selector":"#release","value":""},
            {"action":"expect_value","selector":"#release","value":"disabled"},
            {"action":"expect_text","selector":"output","value":"0 seats"}
        ]});
        let offer =
            || {
                Correction::offer(&plan, &mut json!({
            "passed":false,"failure":"invalid_assertion","failedStep":2,"target":"button"
        })).unwrap()
            };
        let mut fixed = plan.clone();
        fixed["steps"][1]["action"] = json!("expect_disabled");
        fixed["steps"][1]["value"] = json!("");
        assert!(offer().accepts(&fixed));
        for (index, key, value) in [
            (0, "selector", "#reserve"),
            (1, "action", "expect_enabled"),
            (1, "action", "expect_visible"),
            (1, "selector", "button"),
            (2, "value", "seats"),
        ] {
            let mut changed = fixed.clone();
            changed["steps"][index][key] = json!(value);
            assert!(!offer().accepts(&changed));
        }
        fixed["steps"].as_array_mut().unwrap().pop();
        assert!(!offer().accepts(&fixed));
        for failure in ["assertion", "preview"] {
            assert!(Correction::offer(
                &plan,
                &mut json!({"passed":false,"failure":failure,"failedStep":2,"target":"button"})
            )
            .is_none());
        }
    }

    #[test]
    fn corrected_output_must_keep_the_expected_text() {
        let mut plan = json!({"entry":"index.html","steps":[{"action":"expect_value","selector":"output","value":"2 seats"}]});
        let mut result =
            json!({"passed":false,"failure":"invalid_assertion","failedStep":1,"target":"output"});
        let correction = Correction::offer(&plan, &mut result).unwrap();
        assert_eq!(result["allowedActions"], json!(["expect_text"]));
        plan["steps"][0]["action"] = json!("expect_text");
        plan["steps"][0]["value"] = json!("seats");
        assert!(!correction.accepts(&plan));
    }

    #[test]
    fn failed_or_unavailable_browser_cannot_be_promoted() {
        for state in ["failed", "blocked"] {
            assert!(!allows(state, &json!({"verdict":"pass"})));
            assert!(allows(state, &json!({"verdict":"blocked"})));
        }
        assert!(allows("failed", &json!({"verdict":"repair"})));
        assert!(!allows("blocked", &json!({"verdict":"repair"})));
    }
}
