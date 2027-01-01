// Review judges the connection. Span validates the citation, the exact
// passing result and local approval independently. No check log enters Knowledge.
use super::{agents::Role, knowledge_trace::fingerprint, lessons::observation, Check, Run, Stage};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Effect {
    Helped,
    DidNotHelp,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Assessment {
    pub result: Effect,
    test_line: usize,
    reason: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub corrects_lesson: bool,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Outcome {
    pub stage: Stage,
    check: Check,
    repairs: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assessment: Option<Assessment>,
}

impl Outcome {
    pub fn new(run: &Run, source: &str) -> Self {
        let assessment = if run.stage == Stage::Approved
            && run.delivered_at.is_some()
            && run.commit.is_some()
            && run.error.is_empty()
            && run.check != Check::Patch
        {
            run.assessments.get(source).cloned()
        } else {
            None
        };
        Self {
            stage: run.stage,
            check: run.check,
            repairs: run.repairs.len(),
            assessment,
        }
    }
}

// Match on the original fingerprint, never the ordinal from another briefing.
// Assess only reported actions available before delivery.
fn cited_lessons(run: &Run) -> BTreeMap<String, (String, Vec<String>)> {
    let cited = run.cited_sources();
    let mut sources = BTreeMap::new();
    for solution in run
        .knowledge
        .iter()
        .flat_map(|k| k["priorLocalSolutions"].as_array().into_iter().flatten())
    {
        if !solution["lesson"].is_object() || solution["ticket"] == run.task {
            continue;
        }
        let mut source = solution.clone();
        let Some(reference) = source
            .as_object_mut()
            .and_then(|o| o.remove("ref"))
            .and_then(|r| r.as_str().map(str::to_owned))
        else {
            continue;
        };
        let hash = fingerprint(&run.id, &source);
        let Some(reports) = cited.get(hash.as_str()) else {
            continue;
        };
        let actions: Vec<_> = reports
            .iter()
            .filter(|(turn, _)| turn.role != Role::Delivery)
            .filter_map(|(_, text)| observation(text))
            .take(8)
            .collect();
        if !actions.is_empty() {
            sources.insert(reference, (hash, actions));
        }
    }
    sources
}

// Lines are one-based in the stored check output, including the command summary.
// Accept named TAP and checkmark passes only. Never infer a pass from exit status.
fn passing_tests(run: &Run) -> BTreeMap<usize, &str> {
    let mut lines = run.checks.lines().enumerate();
    let header = match run.check {
        Check::Patch | Check::Auto => return BTreeMap::new(),
        Check::Node => "Git patch check and node --test passed.",
        Check::Npm => "Git patch check and npm test passed.",
    };
    if lines.next().map(|(_, s)| s) != Some(header) {
        return BTreeMap::new();
    }
    lines
        .filter_map(|(i, line)| {
            let text = line.trim();
            if text.contains('#')
                || text.len() > 240
                || text.to_ascii_lowercase().contains("skipped")
            {
                return None;
            }
            let name = text
                .strip_prefix("✔ ")
                .or_else(|| text.strip_prefix("✓ "))
                .or_else(|| {
                    let (number, name) = text.strip_prefix("ok ")?.split_once(" - ")?;
                    number.parse::<usize>().ok()?;
                    Some(name)
                })?;
            (!name.trim().is_empty()).then_some((i + 1, text))
        })
        .take(64)
        .collect()
}

pub(super) fn input(run: &Run) -> Value {
    let lessons: Vec<_> = cited_lessons(run)
        .into_iter()
        .map(|(source, (_, actions))| json!({"source":source,"actions":actions}))
        .collect();
    let tests: Vec<_> = if lessons.is_empty() {
        vec![]
    } else {
        passing_tests(run)
            .into_iter()
            .map(|(line, text)| json!({"line":line,"text":text}))
            .collect()
    };
    json!({"lessons":lessons,"passingTests":tests})
}

pub(super) fn schema() -> Value {
    json!({"type":"array","maxItems":4,"items":{"type":"object","additionalProperties":false,
        "required":["source","result","testLine","reason","correctsLesson"],
        "properties":{"source":{"type":"string"},"result":{"type":"string","enum":["helped","didNotHelp","unclear"]},
        "correctsLesson":{"type":"boolean"},"testLine":{"type":"integer","minimum":0},"reason":{"type":"string"}}}})
}

// Invalid or conflicting attribution is inconclusive and cannot block delivery.
pub(super) fn validate(run: &Run, raw: &Value) -> BTreeMap<String, Assessment> {
    let mut results = BTreeMap::new();
    let Some(rows) = raw.as_array().filter(|rows| rows.len() <= 4) else {
        return results;
    };
    let tests = passing_tests(run);
    if tests.is_empty() {
        return results;
    }
    let one_correction = rows
        .iter()
        .filter(|row| row["correctsLesson"] == true)
        .count()
        == 1;
    for (reference, (hash, _)) in cited_lessons(run) {
        let mut matches = rows.iter().filter(|r| r["source"] == reference);
        let Some(row) = matches.next() else { continue };
        if matches.next().is_some() {
            continue;
        }
        let Ok(mut assessment) = serde_json::from_value::<Assessment>(row.clone()) else {
            continue;
        };
        if !tests.contains_key(&assessment.test_line) {
            continue;
        }
        let Some(reason) = observation(&assessment.reason) else {
            continue;
        };
        assessment.corrects_lesson &= one_correction && assessment.result == Effect::DidNotHelp;
        assessment.reason = reason;
        results.insert(hash, assessment);
    }
    results
}
