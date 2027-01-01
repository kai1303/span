// Independent, ephemeral review. Only the checked handoff crosses the
// provider boundary. Never resume the implementation thread or open its repo.
use super::{agents::Role, prompts, repair, worker::Updates, Run};
use crate::agent_cli::Cli;
use serde_json::{json, Value};
use tokio::time::{timeout, Duration};

const FAILED: &str = "Claude Code could not complete Review. Check claude auth login and model access on the machine running Review, then retry Review.";
const INVALID: &str = "Claude Code returned an invalid verdict. Retry Review.";

pub(super) async fn report(
    run: &mut Run,
    changes: &Updates,
    mut task: Value,
) -> Result<String, &'static str> {
    let profile = run.profiles.get(&Role::Review).ok_or(FAILED)?;
    if !profile.claude() || !profile.valid_selection() {
        return Err(FAILED);
    }
    let model = profile.model.clone();
    let (mut instructions, contract) =
        prompts::stage(Role::Review, run.spec_kit.is_some(), profile);
    let mut schema = contract.ok_or(INVALID)?;
    if !run.protected_paths.is_empty() {
        repair::protected_contract(&mut instructions, &mut schema);
    }
    task["scope"] = repair::scope(run);
    task["outputSchema"] = schema;
    let mut tracker = run.tracker(Role::Review);
    tracker.selection(&format!("claude-{model}"), false);
    // Usage correlation only. This is deliberately not a resumable thread.
    let invocation = uuid::Uuid::new_v4().to_string();
    tracker.start(&format!("claude-{invocation}"), &invocation, None, Some(0));
    run.event(&format!(
        "Claude Code ({model}) is independently reviewing the checked patch and test results"
    ));
    changes.send_replace(Some(run.clone()));
    let (answer, usage) = timeout(
        Duration::from_secs(600),
        Cli::review(&model, instructions, &task),
    )
    .await
    .map_err(|_| "Claude Code timed out. Retry Review.")?
    .map_err(|_| FAILED)?;
    if let Some((total, details)) = counts(&usage) {
        tracker.update(total);
        tracker.details(&details);
        if let Some(turn) = run.turns.last_mut() {
            turn.thread_tokens = Some(total);
        }
    }
    tracker.complete();
    // Unlike Codex structured output the CLI response is free text. Enforce
    // required fields here before the common repair and approval checks.
    validate(&answer, &task["outputSchema"])?;
    Ok(answer)
}

fn validate(answer: &str, schema: &Value) -> Result<(), &'static str> {
    let verdict: Value = serde_json::from_str(answer).map_err(|_| INVALID)?;
    let fields = verdict.as_object().ok_or(INVALID)?;
    let allowed = schema["properties"].as_object().ok_or(INVALID)?;
    if fields.keys().any(|name| !allowed.contains_key(name))
        || !allowed["verdict"]["enum"]
            .as_array()
            .ok_or(INVALID)?
            .contains(&verdict["verdict"])
    {
        return Err(INVALID);
    }
    for key in schema["required"].as_array().ok_or(INVALID)? {
        let name = key.as_str().ok_or(INVALID)?;
        let valid = match allowed[name]["type"].as_str() {
            Some("array") => verdict[name].is_array(),
            Some("string") => verdict[name].is_string(),
            _ => !verdict[name].is_null(),
        };
        if !valid {
            return Err(INVALID);
        }
    }
    Ok(())
}

fn counts(v: &Value) -> Option<(u64, Value)> {
    // Claude reports fresh, cache-write and cache-read input separately.
    let cached = v["cache_read_input_tokens"].as_u64()?;
    let input = v["input_tokens"]
        .as_u64()?
        .checked_add(v["cache_creation_input_tokens"].as_u64()?)?
        .checked_add(cached)?;
    let output = v["output_tokens"].as_u64()?;
    Some((
        input.checked_add(output)?,
        json!({
            "inputTokens":input, "cachedInputTokens":cached, "outputTokens":output
        }),
    ))
}

#[test]
fn counts_cache_once_and_never_estimates_missing_usage() {
    let mut usage = json!({"input_tokens":3,"cache_creation_input_tokens":7,"cache_read_input_tokens":10,"output_tokens":4});
    let (total, breakdown) = counts(&usage).unwrap();
    assert_eq!(total, 24);
    assert_eq!(breakdown["inputTokens"], 20);
    assert_eq!(breakdown["cachedInputTokens"], 10);
    usage["input_tokens"] = json!(u64::MAX);
    assert!(counts(&usage).is_none());
    assert!(counts(&json!({"output_tokens":4})).is_none());
}

#[test]
fn claude_cannot_override_the_factory_repair_policy_or_request_tools() {
    let profiles = super::agents::submission_profiles(&Default::default());
    let mut p = profiles[&Role::Review].clone();
    p.disabled.push("request_changes".into());
    let (text, schema) = prompts::stage(Role::Review, true, &p);
    let schema = schema.unwrap();
    assert!(!text.contains("read_file") && !text.contains("request_human_input"));
    let mut verdict =
        json!({"verdict":"blocked","report":"Need evidence","lesson":"","assessments":[]});
    assert!(validate(&verdict.to_string(), &schema).is_ok());
    verdict["verdict"] = json!("repair");
    assert!(validate(&verdict.to_string(), &schema).is_err());
    verdict["verdict"] = json!("pass");
    verdict["publish"] = json!(true);
    assert!(validate(&verdict.to_string(), &schema).is_err());
    assert!(validate("partial output", &schema).is_err());
}
