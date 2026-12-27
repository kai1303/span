use crate::model::{Outcome, Problem};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::BTreeMap, fs, io::Write, path::Path};

pub type Files = BTreeMap<String, String>;
pub const LIMIT: usize = 32000;
pub const INVALID:&str="Use up to 20 UTF-8 text files, each up to 32 KB, with distinct relative paths. Hidden files and links are unsupported.";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    path: String,
    content: String,
}

pub fn valid(path: &str) -> bool {
    path.len() <= 240
        && path.split('/').count() <= 6
        && path.split('/').all(|p| {
            !p.is_empty()
                && !p.starts_with('.')
                && p.trim() == p
                && !p.contains(['\\', ':', '#', '?'])
                && !p.chars().any(char::is_control)
        })
}

pub fn inputs(value: Value) -> Outcome<Files> {
    let rows: Vec<Input> = serde_json::from_value(value).map_err(|_| Problem::invalid(INVALID))?;
    let mut files = Files::new();
    for Input { path, content } in rows {
        if !valid(&path)
            || content.len() > LIMIT
            || content.contains('\0')
            || files.len() >= 20
            || files.insert(path, content).is_some()
        {
            return Err(Problem::invalid(INVALID));
        }
    }
    Ok(files)
}

// Only used on new, private directories, before any process can access them.
pub fn write(root: &Path, files: &Files) -> std::io::Result<()> {
    for (name, content) in files {
        let path = root.join(name);
        fs::create_dir_all(path.parent().unwrap())?;
        fs::File::create_new(path)?.write_all(content.as_bytes())?;
    }
    Ok(())
}

pub fn diff(path: &str, old: Option<&str>, new: Option<&str>) -> String {
    let before = old.map_or("/dev/null".into(), |_| format!("a/{path}"));
    let after = new.map_or("/dev/null".into(), |_| format!("b/{path}"));
    let diff = similar::TextDiff::configure()
        .timeout(std::time::Duration::from_millis(30))
        .diff_lines(old.unwrap_or_default(), new.unwrap_or_default());
    let patch = diff.unified_diff().header(&before, &after).to_string();
    if patch.is_empty() {
        format!("--- {before}\n+++ {after}\n")
    } else {
        patch
    }
}

pub fn results(before: &Files, after: &Files) -> Value {
    let files: Vec<_> = after
        .iter()
        .map(|(path, content)| json!({ "path":path, "content":content }))
        .collect();
    let names = before
        .keys()
        .chain(after.keys().filter(|p| !before.contains_key(*p)));
    let changes: Vec<_> = names
        .filter_map(|path| {
            let (old, new) = (before.get(path), after.get(path));
            if old == new {
                return None;
            }
            let patch = diff(path, old.map(String::as_str), new.map(String::as_str));
            let kind = if old.is_none() {
                "added"
            } else if new.is_none() {
                "deleted"
            } else {
                "modified"
            };
            Some(json!({"path":path,"patch":patch,"kind":kind}))
        })
        .collect();
    json!({"files":files,"changes":changes})
}
