//! First-turn navigation for the pinned checkout. No second walk, model call
//! or durable source cache. Follow-ups already have the conversation.
use super::{
    agents::Role, intake_map::anchor, tools::open_text, transcript::clean, verification::Signals,
    Run, Stage,
};
use serde_json::{json, Value};
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet},
    io::Read,
    path::Path,
};

pub(super) fn scope(run: &Run, prompt: &Value) -> Option<String> {
    let kit = &prompt["specKit"];
    if run.stage != Stage::Planning || kit["phase"] != "triage" || !kit["previous"].is_null() {
        return None;
    }
    let profile = run.profiles.get(&Role::Intake).cloned().unwrap_or_default();
    if !profile.enabled("source") || profile.claude() {
        return None;
    }
    Some(
        [&prompt["title"], &kit["intake"], &prompt["description"]]
            .into_iter()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join(" "),
    )
}

fn terms(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| s.len() >= 4)
        .map(|s| s.to_ascii_lowercase().trim_end_matches('s').to_owned())
        .filter(|s| {
            s.len() >= 4
                && !matches!(
                    s.as_str(),
                    "with"
                        | "from"
                        | "this"
                        | "that"
                        | "only"
                        | "each"
                        | "test"
                        | "file"
                        | "should"
                        | "when"
                        | "have"
                        | "using"
                        | "include"
                        | "code"
                        | "existing"
                        | "example"
                )
        })
}

// Repeated domain words outweigh incidental names in long descriptions.
fn weights(scope: &str) -> BTreeMap<String, usize> {
    let mut query = BTreeMap::new();
    for word in terms(scope).take(256) {
        *query.entry(word).or_default() += 1;
    }
    query
}

pub(super) fn source_parts(path: &str) -> Option<(&str, &str)> {
    if path.len() > 180
        || !path
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"/._-".contains(&c))
        || path.split('/').any(|s| {
            s.starts_with('.')
                || matches!(
                    s,
                    "vendor" | "dist" | "target" | "build" | "generated" | "node_modules"
                )
        })
    {
        return None;
    }
    let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
    let (stem, ext) = name.rsplit_once('.')?;
    if !matches!(
        ext,
        "rs" | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "mjs"
            | "py"
            | "go"
            | "swift"
            | "java"
            | "kt"
            | "rb"
            | "vue"
            | "svelte"
            | "cs"
            | "cpp"
    ) {
        return None;
    }
    Some((dir, stem))
}

fn rank(path: &str, query: &BTreeMap<String, usize>) -> Option<usize> {
    let (dir, stem) = source_parts(path)?;
    let weight = |s: &String| query.get(s).copied().unwrap_or(0);
    let exact = stem.to_ascii_lowercase();
    if let Some(n) = query.get(exact.trim_end_matches('s')) {
        return Some(6 * n);
    }
    let parent = dir
        .rsplit('/')
        .next()
        .and_then(|s| terms(s).map(|w| weight(&w)).max())
        .unwrap_or(0);
    if parent > 0 && matches!(stem, "mod" | "index" | "lib" | "model") {
        return Some(6 * parent);
    }
    let mut split = String::new();
    for c in stem.chars() {
        if c.is_ascii_uppercase() {
            split.push(' ');
        }
        split.push(c);
    }
    let best = terms(&split).map(|w| weight(&w)).max().unwrap_or(0);
    let score = best * 4 + parent;
    (score > 0).then_some(score)
}

fn excerpt(root: &Path, path: &str, limit: usize) -> Option<String> {
    let mut buf = Vec::new();
    open_text(root, path)
        .ok()?
        .take(limit as u64)
        .read_to_end(&mut buf)
        .ok()?;
    if buf.contains(&0) {
        return None;
    }
    Some(String::from_utf8_lossy(&buf).into_owned())
}

pub(super) fn build(root: &Path, base: &Signals, scope: &str) -> Option<Value> {
    let query = weights(scope);
    let mut candidates = base
        .paths()
        .filter_map(|p| Some((Reverse(rank(p, &query)?), p.len(), p)))
        .collect::<Vec<_>>();
    if candidates.is_empty() {
        return None;
    }
    candidates.sort_unstable();
    let mut directories = BTreeMap::new();
    let mut files = BTreeMap::new();
    let mut rules = BTreeSet::new();
    let mut attempts = 0;
    for (_, _, path) in candidates {
        let dir = Path::new(path).parent()?;
        let count = directories.entry(dir).or_insert(0);
        if attempts == 20 || files.len() == 14 {
            break;
        }
        if *count == 4 {
            continue;
        }
        attempts += 1;
        let Some(text) = excerpt(root, path, 32 * 1024) else {
            continue;
        };
        *count += 1;
        let names = text
            .lines()
            .enumerate()
            .filter_map(|(i, line)| Some(format!("{}@{}", anchor(line)?, i + 1)))
            .take(6)
            .collect::<Vec<_>>();
        files.insert(path, names);
        for folder in dir.ancestors() {
            for name in ["AGENTS.md", "RULES.md"] {
                let file = folder.join(name);
                if let Some(p) = file.to_str().filter(|p| base.has(p)) {
                    rules.insert(p.to_owned());
                }
            }
        }
    }
    if files.is_empty() {
        return None;
    }
    let constitution = ".specify/memory/constitution.md";
    if base.has(constitution) {
        rules.insert(constitution.into());
    }
    let mut rules = rules.into_iter().collect::<Vec<_>>();
    rules.sort_by_key(|s| s.matches('/').count());
    // Never silently lose an applicable rule. Fall back to native discovery.
    if rules.len() > 16 {
        return None;
    }
    let mut remaining = 7200;
    let mut guidance = BTreeMap::new();
    for path in rules {
        let content = excerpt(root, &path, 1801)
            .filter(|s| s.len() <= 1800)
            .map(|s| clean(&s))
            .filter(|s| s.len() <= remaining);
        if let Some(s) = &content {
            remaining -= s.len();
        }
        guidance.insert(path, content);
    }
    Some(json!({"rules":guidance,"hasConstitution":base.has(constitution),"paths":files}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::tests::run;
    use std::fs;

    #[test]
    fn only_the_opening_spec_kit_request_with_source_enabled_gets_a_map() {
        let mut r = run("demo".into());
        r.stage = Stage::Planning;
        let mut prompt = json!({"title":"Reports","description":"export","specKit":{"phase":"triage","intake":"CSV downloads","previous":null}});
        assert_eq!(
            scope(&r, &prompt).as_deref(),
            Some("Reports CSV downloads export")
        );
        prompt["specKit"]["designAgreed"] = json!(true);
        assert!(scope(&r, &prompt).is_some());
        prompt["specKit"]["previous"] = json!({"documents":{}});
        assert!(scope(&r, &prompt).is_none());
        prompt["specKit"]["previous"] = Value::Null;
        r.profiles
            .entry(Role::Intake)
            .or_default()
            .disabled
            .push("source".into());
        assert!(scope(&r, &prompt).is_none());
        assert!(scope(&r, &json!({})).is_none());
    }

    #[test]
    fn discovery_uses_verified_inventory_and_never_forwards_source_bodies() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for folder in ["src", "tests", ".private", "vendor", ".specify/memory"] {
            fs::create_dir_all(root.join(folder)).unwrap();
        }
        for name in [
            "src/ReportEditor.tsx",
            "tests/reports.test.mjs",
            "reports.rs",
            ".private/reports.rs",
            "vendor/reports.js",
            "other.py",
        ] {
            fs::write(
                root.join(name),
                "// confidential\nexport function renderReport() { return 123; }",
            )
            .unwrap();
        }
        fs::write(root.join("reports.py"), [0, 1, 2]).unwrap();
        fs::write(root.join("AGENTS.md"), "Read rules\nsecret=hidden").unwrap();
        fs::write(root.join("src/RULES.md"), "x".repeat(1801)).unwrap();
        fs::write(
            root.join(".specify/memory/constitution.md"),
            "Preserve history",
        )
        .unwrap();
        let base = Signals::read(root).unwrap();
        fs::write(root.join("reports.go"), "new").unwrap();
        let map = build(root, &base, "Edit reports").unwrap();
        assert_eq!(
            map["paths"],
            json!({"src/ReportEditor.tsx":["renderReport@2"],"tests/reports.test.mjs":["renderReport@2"],"reports.rs":["renderReport@2"]})
        );
        assert_eq!(
            map["rules"]["AGENTS.md"],
            "Read rules\n[sensitive line omitted]"
        );
        assert_eq!(map["rules"].get("src/RULES.md"), Some(&Value::Null));
        assert_eq!(map["hasConstitution"], true);
        assert_eq!(
            map["rules"][".specify/memory/constitution.md"],
            "Preserve history"
        );
        assert!(build(root, &base, "unrelated").is_none());
    }

    #[test]
    fn related_files_are_diverse_bounded_and_deterministic() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for n in 0..6 {
            fs::create_dir(root.join(n.to_string())).unwrap();
            for i in 0..8 {
                fs::write(
                    root.join(format!("{n}/orders-{i}.rs")),
                    "fn show() {}\n".repeat(30),
                )
                .unwrap();
            }
        }
        let base = Signals::read(root).unwrap();
        let map = build(root, &base, "orders").unwrap();
        let paths = map["paths"].as_object().unwrap();
        assert_eq!(paths.len(), 14);
        assert_eq!(paths.keys().filter(|p| p.starts_with("0/")).count(), 4);
        assert!(paths.values().all(|v| v.as_array().unwrap().len() == 6));
        assert_eq!(map, build(root, &base, "orders").unwrap());
    }

    #[test]
    fn domain_entry_points_rank_above_incidental_matches() {
        let query = weights("report exports from orders with retry schedule");
        let weak = rank("tests/report-retry-schedule.test.mjs", &query).unwrap();
        assert!(rank("backend/orders/mod.rs", &query).unwrap() > weak);
        assert!(rank("src/report.ts", &query).unwrap() > weak);
        let topic = weights(
            "Build order alerts for orders. Show the order editor and activity in workspace.",
        );
        assert!(rank("src/OrderEditor.tsx", &topic) > rank("src/activity.ts", &topic));
        assert!(rank("src/report.ts", &query) > rank("src/reportEditor.ts", &query));
    }

    #[test]
    fn discovery_falls_back_instead_of_silently_dropping_applicable_rules() {
        let dir = tempfile::tempdir().unwrap();
        let mut root = dir.path().to_owned();
        for _ in 0..17 {
            root.push("nested");
            fs::create_dir(&root).unwrap();
            fs::write(root.join("RULES.md"), "nested").unwrap();
        }
        fs::write(root.join("orders.rs"), "fn orders() {}").unwrap();
        let base = Signals::read(dir.path()).unwrap();
        assert!(build(dir.path(), &base, "orders").is_none());
    }
}
