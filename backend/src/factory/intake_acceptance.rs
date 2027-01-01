//! Materialize the agreed acceptance examples in the documents Coding and
//! Testing will receive. These are planned checks, never execution evidence.
use super::{
    intake_map, native, spec_kit,
    verification::{self, Signals},
    Check,
};
use serde::Deserialize;
use serde_json::{json, Value};

const INVALID: &str =
    "Incomplete acceptance examples. Review the proposed test cases before Coding.";
type Result<T> = std::result::Result<T, &'static str>;

pub(super) fn schema(contract: &mut Value) {
    contract["properties"]["policyCases"] = json!({
        "type":"array","maxItems":8,
        "items":{
            "type":"object","additionalProperties":false,
            "required":["taskId","scenario","defaultResult","alternative","alternativeResult"],
            "properties":{
                "taskId":{"type":"string"},
                "scenario":{"type":"string"},
                "defaultResult":{"type":"string"},
                "alternative":{"type":"string"},
                "alternativeResult":{"type":"string"}
            }
        }
    });
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Case {
    task_id: String,
    scenario: String,
    default_result: String,
    alternative: String,
    alternative_result: String,
}

fn text(s: &str) -> Result<&str> {
    let value = s.trim().trim_end_matches('.').trim_end();
    if value.is_empty() || value.len() > 1024 || value.contains(char::is_control) {
        return Err(INVALID);
    }
    Ok(value)
}

// Persist explicit references so the approval card, Coding and Review see
// the same links. Never infer coverage across a gap in the specification.
pub(super) fn expand_ranges(tasks: &str, spec: &str) -> Result<String> {
    static RANGE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"\bFR-([0-9]{3})[ \t]*[-–—][ \t]*FR-([0-9]{3})\b").unwrap()
    });
    let declared: std::collections::HashSet<_> = spec_kit::REQUIREMENT
        .find_iter(spec)
        .map(|m| m.as_str())
        .collect();
    let mut expanded = String::new();
    let mut offset = 0;
    for pair in RANGE.captures_iter(tasks) {
        let range = pair.get(0).unwrap();
        let start = pair[1].parse::<u16>().map_err(|_| INVALID)?;
        let end = pair[2].parse::<u16>().map_err(|_| INVALID)?;
        if end <= start {
            return Err(INVALID);
        }
        expanded.push_str(&tasks[offset..range.start()]);
        for n in start..=end {
            let id = format!("FR-{n:03}");
            if !declared.contains(id.as_str()) || expanded.len() > 12 * 1024 {
                return Err(INVALID);
            }
            if n != start {
                expanded.push_str(", ");
            }
            expanded.push_str(&id);
        }
        offset = range.end();
    }
    expanded.push_str(&tasks[offset..]);
    if expanded.len() > 12 * 1024 {
        return Err(INVALID);
    }
    Ok(expanded)
}

fn placeholder(value: &str) -> bool {
    matches!(
        value
            .trim()
            .split([':', '.'])
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase()
            .as_str(),
        "n/a" | "not applicable"
    )
}

const RECORD: &str = "Capture four screen recordings with synthetic data (desktop and mobile, each in light and dark).";

pub(super) fn apply(
    answer: &mut Value,
    signals: Option<&Signals>,
    check: Check,
    blocked: bool,
) -> Result<()> {
    let fields = answer.as_object_mut().ok_or(INVALID)?;
    let cases = fields.remove("policyCases").ok_or(INVALID)?;
    let browser = fields.remove("browserScenario").ok_or(INVALID)?;
    if blocked {
        return Ok(());
    }
    let cases: Vec<Case> = serde_json::from_value(cases).map_err(|_| INVALID)?;
    let scenario = browser.as_str().ok_or(INVALID)?.trim();
    let tasks = answer["tasks"].as_str().ok_or(INVALID)?;
    if cases.len() > 8 || tasks.len() > 12 * 1024 {
        return Err(INVALID);
    }
    let testing = native::verification_tasks(tasks);
    let mut lines: Vec<String> = tasks.lines().map(str::to_owned).collect();
    let mut examples = Vec::new();
    for case in &cases {
        // A provider may emit a redundant baseline row alongside the
        // comparison. Only omit it if a complete case covers that scenario.
        if placeholder(&case.default_result) {
            if cases.iter().any(|other| {
                case.task_id == other.task_id
                    && case.scenario == other.scenario
                    && !placeholder(&other.default_result)
            }) {
                continue;
            }
            return Err(INVALID);
        }
        let id = case.task_id.as_str();
        let line = lines
            .iter_mut()
            .find(|line| spec_kit::task_lines(line).any(|task| &task[6..10] == id))
            .ok_or(INVALID)?;
        let default = text(&case.default_result)?;
        let alternative = text(&case.alternative_result)?;
        if testing.contains_key(id)
            || line[10..].trim_start().starts_with("[Testing]")
            || placeholder(alternative)
            || default.eq_ignore_ascii_case(alternative)
        {
            return Err(INVALID);
        }
        let example = format!(
            "{}. Default — {default}. {} — {alternative}.",
            text(&case.scenario)?,
            text(&case.alternative)?
        );
        line.push_str(&format!(" Check both outcomes. {example}"));
        examples.push(format!("- {id} · {example}"));
    }

    // The baseline check list is computed before a patch exists. Apply the
    // runner's own path classification to the proposed production edits.
    let mut paths = Vec::new();
    let mut last = 0;
    for task in spec_kit::task_lines(tasks) {
        last = last.max(task[7..10].parse::<u16>().map_err(|_| INVALID)?);
        if !testing.contains_key(&task[6..10]) {
            paths.extend(
                intake_map::words(&task[10..])
                    .filter(|p| p.contains('.') && !verification::suite(p))
                    .map(str::to_owned),
            );
        }
    }
    let ui = signals.is_some_and(|s| {
        s.plan(&paths, &[])
            .iter()
            .any(|item| item.id == verification::Id::Browser && item.required)
    });
    if check != Check::Patch && (ui || !scenario.is_empty()) {
        let expected = if scenario.is_empty() {
            "the user-visible acceptance criteria"
        } else {
            text(scenario)?
        };
        examples.push(format!(
            "- Browser · {expected}. Record desktop and mobile in both light and dark."
        ));
        let existing = testing.iter().find(|(_, description)| {
            let value = description.to_ascii_lowercase();
            value.contains("playwright") || value.contains("recording")
        });
        if let Some((id, _)) = existing {
            let line = lines
                .iter_mut()
                .find(|line| line.starts_with(&format!("- [ ] {id} ")))
                .ok_or(INVALID)?;
            let description = line.to_ascii_lowercase();
            if !description.contains("playwright") {
                line.push_str(" Use offline Playwright.");
            }
            if !["recording", "desktop", "mobile", "light", "dark"]
                .iter()
                .all(|s| description.contains(s))
            {
                line.push_str(&format!(" {RECORD}"));
            }
        } else {
            if last == 0 || last >= 999 {
                return Err(INVALID);
            }
            lines.push(format!(
                "- [ ] T{:03} [Testing] Run the offline Playwright scenario from the acceptance examples. {RECORD}",
                last + 1
            ));
        }
    }
    if !examples.is_empty() {
        // A legacy breakdown cannot rewrite an agreed plan.
        let key = if answer.get("plan").is_some() {
            "plan"
        } else {
            "analysis"
        };
        let previous = answer[key].as_str().ok_or(INVALID)?;
        if previous.trim().is_empty() {
            return Err(INVALID);
        }
        answer[key] = json!(format!(
            "{previous}\n\n## Acceptance examples\n\n{}",
            examples.join("\n")
        ));
        answer["tasks"] = json!(lines.join("\n"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::intake::Mode;

    fn package() -> Value {
        json!({
            "research":"Editor.tsx",
            "spec":"FR-001 Choose retry behavior",
            "plan":"Persist the chosen mode",
            "tasks":"- [ ] T001 Update Editor.tsx for FR-001\n- [ ] T002 Add synthetic tests in tests/retries.test.mjs for FR-001\n- [ ] T003 [Testing] Run npm test",
            "analysis":"Covers FR-001",
            "policyCases":[{
                "taskId":"T002",
                "scenario":"Two failed attempts in the same conversation plus redelivery",
                "defaultResult":"2 executions",
                "alternative":"First failure only",
                "alternativeResult":"1 execution"
            }],
            "browserScenario":"Select a policy and verify that the saved selection survives reload",
            "questions":[],
            "explanation":"Review the retry behavior."
        })
    }

    #[test]
    fn ranges_link_each_declared_requirement_without_masking_missing_coverage() {
        let spec = "FR-001 set policy\nFR-002 deduplicate\nFR-003 retry";
        for sep in ["–", " - ", "—"] {
            let range = format!("- [ ] T001 Test FR-001{sep}FR-003");
            let expanded = expand_ranges(&range, spec).unwrap();
            assert_eq!(expanded, "- [ ] T001 Test FR-001, FR-002, FR-003");
            assert!(expand_ranges(&range, "FR-001 and FR-003").is_err());
        }
        assert!(expand_ranges("FR-003–FR-001", spec).is_err());
        let mut answer = package();
        answer["spec"] = json!(spec);
        let mut kit = spec_kit::Dossier::new(json!({"title":"Retry policy"}), "").unwrap();
        kit.design_agreed = true;
        for (references, valid) in [("FR-001, FR-003", false), ("FR-001–FR-003", true)] {
            answer["tasks"] = json!(format!(
                "- [ ] T002 Add synthetic tests in tests/retry.test.mjs for {references}"
            ));
            let output = Mode::Package
                .finish(answer.clone(), &Value::Null, None, Check::Node)
                .unwrap();
            assert_eq!(kit.record_intake(&output).is_ok(), valid);
        }
    }

    #[test]
    fn legacy_breakdown_keeps_the_agreed_plan_and_appends_examples_to_analysis() {
        let mut answer = package();
        let mut prior = json!({});
        for field in ["spec", "plan", "research"] {
            prior[field] = answer.as_object_mut().unwrap().remove(field).unwrap();
        }
        let output = Mode::Breakdown
            .finish(answer, &prior, None, Check::Npm)
            .unwrap();
        let result: Value = serde_json::from_str(&output).unwrap();
        assert!(result.get("plan").is_none());
        assert!(result["analysis"]
            .as_str()
            .unwrap()
            .contains("First failure only"));
        assert!(result["tasks"]
            .as_str()
            .unwrap()
            .contains("four screen recordings"));
    }

    #[test]
    fn policy_and_recordings_survive_the_approval_handoff() {
        let signals = Signals::default();
        let output = Mode::Package
            .finish(package(), &Value::Null, Some(&signals), Check::Auto)
            .unwrap();
        let mut kit = spec_kit::Dossier::new(json!({"title":"Retry policy"}), "").unwrap();
        kit.design_agreed = true;
        kit.record_intake(&output).unwrap();
        assert!(kit.handoff(Check::Auto).is_err());
        let mut kit: spec_kit::Dossier =
            serde_json::from_value(serde_json::to_value(kit).unwrap()).unwrap();
        kit.approved = Some(1);
        let handoff = kit.handoff(Check::Auto).unwrap();
        let docs = &handoff["specKit"]["approved"]["documents"];
        let plan = docs["plan"].as_str().unwrap();
        let tasks = docs["tasks"].as_str().unwrap();
        let author = tasks.lines().nth(1).unwrap();
        for expected in [
            "Two failed attempts",
            "redelivery",
            "2 executions",
            "First failure only",
            "1 execution",
        ] {
            assert!(plan.contains(expected) && author.contains(expected));
        }
        assert!(plan.contains("survives reload"));
        let testing = native::verification_tasks(tasks);
        assert_eq!(testing.len(), 2);
        assert!(testing.contains_key("T003"));
        for expected in [
            "Playwright",
            "four screen recordings",
            "desktop",
            "mobile",
            "light",
            "dark",
        ] {
            assert!(testing["T004"].contains(expected));
        }
    }

    #[test]
    fn ui_paths_schedule_recordings_before_any_patch_and_reuse_existing_tasks() {
        let signals = Signals::default();
        assert!(!signals
            .plan(&[], &[])
            .iter()
            .any(|item| item.id == verification::Id::Browser && item.required));
        for existing in ["", "\n- [ ] T004 [Testing] Run Playwright for the editor"] {
            let mut answer = package();
            answer["browserScenario"] = json!("");
            answer["tasks"] = json!(format!("{}{existing}", answer["tasks"].as_str().unwrap()));
            apply(&mut answer, Some(&signals), Check::Auto, false).unwrap();
            let tasks = answer["tasks"].as_str().unwrap();
            assert_eq!(spec_kit::task_lines(tasks).count(), 4);
            assert_eq!(tasks.matches("four screen recordings").count(), 1);
            assert!(native::verification_tasks(tasks)["T004"].contains("desktop and mobile"));
        }
    }

    #[test]
    fn backend_patch_only_and_blocked_plans_never_gain_browser_tasks() {
        for (check, blocked) in [
            (Check::Auto, false),
            (Check::Patch, false),
            (Check::Auto, true),
        ] {
            let mut answer = package();
            if check == Check::Auto && !blocked {
                answer["browserScenario"] = json!("");
                answer["tasks"] = json!(answer["tasks"]
                    .as_str()
                    .unwrap()
                    .replace("Editor.tsx", "server/queue.rs"));
            }
            apply(&mut answer, Some(&Signals::default()), check, blocked).unwrap();
            assert!(!answer["tasks"].as_str().unwrap().contains("Playwright"));
        }
    }

    #[test]
    fn redundant_baseline_is_omitted_only_when_the_comparison_is_present() {
        let mut answer = package();
        let mut baseline = answer["policyCases"][0].clone();
        baseline["defaultResult"] = json!("N/A: already the default.");
        let mut incomplete = answer.clone();
        incomplete["policyCases"] = json!([baseline]);
        assert!(apply(&mut incomplete, None, Check::Npm, false).is_err());
        answer["policyCases"]
            .as_array_mut()
            .unwrap()
            .insert(0, baseline);
        apply(&mut answer, None, Check::Npm, false).unwrap();
        let tasks = answer["tasks"].as_str().unwrap();
        assert!(!tasks.contains("N/A"));
        assert_eq!(tasks.matches("First failure only").count(), 1);
        assert!(!tasks.contains(".."));
    }

    #[test]
    fn malformed_or_unbound_examples_cannot_publish_a_checklist() {
        for (key, value) in [
            ("taskId", "T009"),
            ("taskId", "T003"),
            ("alternativeResult", "2 executions"),
            ("scenario", ""),
            ("scenario", "valid\n- [ ] T009 extra"),
        ] {
            let mut answer = package();
            answer["policyCases"][0][key] = json!(value);
            assert!(apply(&mut answer, None, Check::Node, false).is_err());
        }
    }
}
