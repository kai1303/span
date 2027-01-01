// Summarize observed patch declarations and check output without publishing source,
// filenames, parameters, exception text or arbitrary test names.
use super::{Check, Run, Stage};
use regex::Regex;
use serde_json::{json, Value};
use std::{collections::BTreeSet, sync::LazyLock};

static DECLARATION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"^(?:export (?:default )?|pub |public )?(?:async )?(?:function|class|struct|interface|fn|def|func|enum|trait) +([A-Za-z][A-Za-z0-9_]{1,55})\b"
).unwrap()
});
static ROUTE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r#"^(?:app|router|server|@app|@router)\.(get|post|put|patch|delete)\(\s*["'](/[a-zA-Z0-9_/:{}.-]{0,80})["']"#,
).unwrap()
});
static COMPONENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:export )?const +([A-Z][A-Za-z0-9_]{1,55})\s*=\s*(?:async )?\([^)]*\)\s*=>")
        .unwrap()
});

pub(super) fn architecture(patch: &str) -> Vec<Value> {
    let mut names = std::collections::BTreeMap::new();
    let mut source = false;
    for line in patch.lines() {
        if line.starts_with("diff --git ") {
            source = matches!(
                line.rsplit('.').next(),
                Some(
                    "rs" | "ts"
                        | "js"
                        | "tsx"
                        | "jsx"
                        | "mjs"
                        | "py"
                        | "go"
                        | "java"
                        | "kt"
                        | "swift"
                )
            ) && !line.contains(".test.")
                && !line.contains(".spec.");
            continue;
        }
        if !source || !line.starts_with(['+', '-']) || line.len() > 500 {
            continue;
        }
        let code = line[1..].trim_start();
        let (kind, name) = if let Some(cap) = ROUTE.captures(code) {
            if cap[2].contains("..") || cap[2].split('/').any(|s| s.len() > 28) {
                continue;
            }
            ("api", format!("{} {}", cap[1].to_uppercase(), &cap[2]))
        } else if let Some(cap) = DECLARATION
            .captures(code)
            .or_else(|| COMPONENT.captures(code))
        {
            ("component", cap[1].to_owned())
        } else {
            continue;
        };
        if !names.contains_key(&(kind, name.clone())) && names.len() >= 24 {
            continue;
        }
        let flags = names.entry((kind, name)).or_insert(0u8);
        *flags |= if line.starts_with('+') { 1 } else { 2 };
    }
    names
        .into_iter()
        .map(|((kind, name), flags)| {
            json!({
                "kind":kind,"name":name,"change":match flags {1=>"added",2=>"removed",_=>"edited"}
            })
        })
        .collect()
}

// Only successful named test results on the current candidate count. A plan,
// assertion message, skipped case, or a Git whitespace check is not a test.
static PASS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:ok [0-9]+ - |✔ |✓ )\[(FR-[0-9]{3})\] \S").unwrap());

pub(super) fn passed(run: &Run) -> BTreeSet<&str> {
    if matches!(run.check, Check::Patch | Check::Auto)
        || !matches!(
            run.stage,
            Stage::Review | Stage::Approving | Stage::Approved
        )
    {
        return BTreeSet::new();
    }
    passed_labels(&run.checks)
}

pub(super) fn passed_labels(log: &str) -> BTreeSet<&str> {
    log.lines()
        .skip(1)
        .filter_map(|line| {
            let line = line.trim();
            if line.contains('#') {
                return None;
            }
            PASS.captures(line)?.get(1).map(|m| m.as_str())
        })
        .collect()
}

// Categories describe the recorded feedback, never a confirmed root cause.
pub(super) fn repair_reason(from: Stage, feedback: &str) -> &'static str {
    let text = feedback.to_ascii_lowercase();
    for (category, hints) in [
        (
            "Assertion failure",
            &["assertionerror", "err_assertion", "assertion failed"][..],
        ),
        (
            "Missing coverage",
            &["missing test", "untested", "no test", "coverage gap"],
        ),
        (
            "Input validation",
            &["invalid input", "validation", "malformed", "empty input"],
        ),
        (
            "Error handling",
            &["error handling", "unhandled", "exception", "panic"],
        ),
        (
            "Compatibility",
            &["regression", "breaking change", "backward compat"],
        ),
        ("Concurrency", &["race condition", "deadlock", "concurrent"]),
        (
            "Requirement gap",
            &["missing requirement", "does not meet", "not implemented"],
        ),
    ] {
        if hints.iter().any(|s| text.contains(s)) {
            return category;
        }
    }
    if from == Stage::Checking {
        "Testing finding"
    } else {
        "Review finding"
    }
}
