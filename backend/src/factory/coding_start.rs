//! A small, disposable starting point for the first approved implementation
//! task. Source and rules come from the worktree, never from an old tool reply.
use super::{
    intake_discovery::source_parts,
    intake_map::{anchor, words},
    native, spec_kit,
    tools::open_text,
    transcript::clean,
};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::Read,
    path::Path,
};

pub(super) fn first_task(tasks: &str) -> Option<&str> {
    let verification = native::verification_tasks(tasks);
    spec_kit::task_lines(tasks).find(|line| !verification.contains_key(&line[6..10]))
}

// Include the exact local neighborhood of a named declaration. If none
// matches, show the module entry point rather than searching the whole tree.
pub(super) fn excerpt(path: &str, source: &str, task: &str) -> Option<Value> {
    source_parts(path)?;
    let names = words(task).collect::<BTreeSet<_>>();
    let focus = source
        .lines()
        .position(|s| anchor(s).is_some_and(|n| names.contains(n)))
        .unwrap_or(0);
    // For small modules include both boundaries instead of forcing a read
    // just for the final lines. Keep the existing cap for larger files.
    let complete = source.len() <= 3600 && source.lines().take(73).count() <= 72;
    let start = if complete { 0 } else { focus.saturating_sub(5) };
    let mut lines = Vec::new();
    let mut remaining = if complete { 3600usize } else { 2400usize };
    for line in source
        .lines()
        .skip(start)
        .take(if complete { 72 } else { 40 })
    {
        let Some(left) = remaining.checked_sub(line.len() + 1) else {
            break;
        };
        remaining = left;
        lines.push(line);
    }
    if lines.len() <= focus - start {
        return None;
    }
    if lines.iter().any(|s| s.len() > 2400) {
        return None;
    }
    let text = clean(&lines.join("\n"));
    if text.contains("[sensitive line omitted]") || text.trim().is_empty() {
        return None;
    }
    Some(json!({"startLine":start+1,"endLine":start+lines.len(),"text":text}))
}

// First-task declarations and referenced names are hints, not an inferred
// call graph. Only inspect files that already qualified for the Intake map.
#[derive(Default)]
pub(super) struct Links {
    declarations: BTreeSet<String>,
    referenced: BTreeSet<String>,
    sent: usize,
    bytes: usize,
}
impl Links {
    pub fn remember(&mut self, excerpt: &Value) {
        let Some(text) = excerpt["text"].as_str() else {
            return;
        };
        for line in text.lines() {
            if let Some(name) = anchor(line) {
                self.declarations.insert(name.to_string());
            }
            self.referenced.extend(identifiers(line).map(str::to_owned));
        }
    }
    pub fn attach(&mut self, source: &str, entry: &mut Value) {
        if self.referenced.is_empty() || self.sent >= 6 {
            return;
        }
        let mut hits = Vec::new();
        for (i, line) in source.lines().enumerate() {
            let line = line.trim();
            if line.len() > 200
                || line.starts_with("//")
                || line.starts_with('#')
                || line.starts_with('*')
            {
                continue;
            }
            let kind = if anchor(line).is_some_and(|name| self.referenced.contains(name)) {
                "declaration"
            } else if identifiers(line).any(|word| self.declarations.contains(word)) {
                "reference"
            } else {
                continue;
            };
            if clean(line) != line {
                continue;
            }
            let item = json!({"line":i+1,"kind":kind,"text":line});
            let size = item.to_string().len() + 1;
            if self.bytes + size > 1500 {
                continue;
            }
            self.bytes += size;
            self.sent += 1;
            hits.push(item);
            if hits.len() >= 2 || self.sent >= 6 {
                break;
            }
        }
        if !hits.is_empty() {
            entry["relatedLines"] = Value::Array(hits);
        }
    }
}
fn identifiers(line: &str) -> impl Iterator<Item = &str> {
    line.split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .filter(|s| {
            (4..=48).contains(&s.len())
                && !matches!(
                    *s,
                    "self"
                        | "super"
                        | "impl"
                        | "Some"
                        | "None"
                        | "Result"
                        | "String"
                        | "Option"
                        | "async"
                        | "from"
                        | "into"
                        | "default"
                        | "return"
                        | "function"
                        | "class"
                        | "type"
                        | "const"
                        | "struct"
                        | "export"
                        | "false"
                        | "true"
                        | "void"
                        | "null"
                        | "import"
                        | "crate"
                        | "where"
                        | "usize"
                        | "bool"
                )
        })
}

// Check only directories on the first task's path, including new files.
// Never follow symlinks or mistake a truncated rule for a full one.
pub(super) fn context(root: &Path, task: &str) -> Value {
    let mut folders = BTreeSet::from([Path::new("")]);
    for path in words(task).filter(|p| source_parts(p).is_some()).take(4) {
        if let Some(parent) = Path::new(path).parent() {
            folders.extend(parent.ancestors());
        }
    }
    let mut files = vec![".specify/memory/constitution.md".to_owned()];
    for dir in folders.into_iter().take(12) {
        for name in ["AGENTS.md", "RULES.md"] {
            files.push(dir.join(name).to_string_lossy().into_owned());
        }
    }
    let mut rules = BTreeMap::new();
    let mut remaining = 6000usize;
    for path in files {
        let Ok(file) = open_text(root, &path) else {
            continue;
        };
        let mut text = String::new();
        let limit = remaining.min(2400);
        let complete = file
            .take(limit as u64 + 1)
            .read_to_string(&mut text)
            .is_ok()
            && text.len() <= limit
            && !text.contains('\0')
            && !clean(&text).contains("[sensitive line omitted]");
        if complete {
            remaining -= text.len();
        }
        rules.insert(path, complete.then_some(text));
    }
    json!({"taskId":&task[6..10],"rules":rules})
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn first_implementation_task_precedes_later_work_and_excludes_verification() {
        let tasks="- [ ] T001 [Testing] Run npm test\n- [ ] T002 Register src/jobs.rs\n- [ ] T003 Update UI";
        assert_eq!(first_task(tasks), Some("- [ ] T002 Register src/jobs.rs"));
        assert!(first_task("- [ ] T001 [Testing] Run cargo test").is_none());
        assert!(first_task("- [X] T001 Already complete").is_none());
    }

    #[test]
    fn new_targets_get_complete_applicable_rules_and_explicit_fallbacks() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("src/jobs")).unwrap();
        fs::create_dir_all(root.join(".specify/memory")).unwrap();
        fs::write(root.join("AGENTS.md"), "Use fixtures").unwrap();
        fs::write(root.join("src/RULES.md"), "界".repeat(1000)).unwrap();
        fs::write(root.join("src/jobs/RULES.md"), "token=sample").unwrap();
        fs::write(root.join(".specify/memory/constitution.md"), "Offline").unwrap();
        fs::write(root.join("not-a-rule"), "unused").unwrap();
        std::os::unix::fs::symlink(root.join("not-a-rule"), root.join("src/jobs/AGENTS.md"))
            .unwrap();
        let c = context(root, "- [ ] T003 Create src/jobs/new.rs");
        assert_eq!(c["taskId"], "T003");
        assert_eq!(
            c["rules"],
            json!({"AGENTS.md":"Use fixtures","src/RULES.md":null,"src/jobs/RULES.md":null,".specify/memory/constitution.md":"Offline"})
        );
    }

    #[test]
    fn excerpts_are_bounded_and_skip_sensitive_or_unsupported_content() {
        let task = "- [ ] T001 Update execute in job.rs";
        let body = format!(
            "{}pub fn execute() {{}}\n{}",
            "fn init() {}\n".repeat(90),
            "// filler\n".repeat(80)
        );
        let snippet = excerpt("job.rs", &body, task).unwrap();
        assert_eq!(snippet["startLine"], 86);
        assert_eq!(snippet["endLine"], 125);
        assert!(snippet["text"].as_str().unwrap().contains("fn execute"));
        for bad in [
            "secret=hidden",
            "password=example",
            "-----BEGIN PRIVATE KEY-----",
            &"x".repeat(2500),
        ] {
            assert!(excerpt("job.rs", bad, task).is_none());
        }
        for path in ["dist/job.ts", "private.key", ".hidden.rs", "../job.rs"] {
            assert!(excerpt(path, &body, task).is_none());
        }
    }
}
