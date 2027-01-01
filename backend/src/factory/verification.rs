// Only repository signals select checks. No command, script text or runner
// result is accepted from a turn, a client or a project configuration file.
use super::{agents::Role, browser, transcript::Turn, Check, Run};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::Path,
    sync::LazyLock,
};

pub(super) const STALE: &str =
    "Missing or stale Autonomous evidence. Rerun Testing and Review before approval.";
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Id {
    Git,
    Integrity,
    Node,
    Npm,
    Design,
    Typecheck,
    Build,
    Cargo,
    Backend,
    Browser,
    Latency,
}

use Id::*;

const ORDER: [Id; 11] = [
    Git, Integrity, Node, Npm, Design, Typecheck, Build, Cargo, Backend, Browser, Latency,
];

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub(super) struct Item {
    pub id: Id,
    pub applicable: bool,
    pub required: bool,
    pub reason: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct Verification {
    base: String,
    pub plan: Vec<Item>,
    pub generation: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Row {
    pub id: Id,
    pub tree: String,
    pub generation: u64,
    pub status: String,
    pub elapsed_ms: u64,
    #[serde(skip)]
    pub started: Option<std::time::Instant>,
    pub detail: String,
    pub retries: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reused_from: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub execution: Option<super::scheduling::Execution>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct Evidence {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment: Option<String>,
    pub tree: String,
    pub generation: u64,
    pub plan: Vec<Item>,
    pub results: Vec<Row>,
}

impl Evidence {
    fn valid_reuse(&self, i: usize, origin: &Self) -> bool {
        let row = &self.results[i];
        let old = &origin.results[i];
        row.reused_from==Some(origin.generation) && origin.generation<self.generation
        && self.environment==origin.environment
        // A pre-v34 checkpoint can have one legacy link. Never extend it.
        && (self.environment.is_some() || self.generation-origin.generation==1)
        && row.execution.is_none() && row.elapsed_ms==0 && row.retries==0
        && row.status=="passed" && old.status=="passed" && old.reused_from.is_none()
        && old.reusable_for_recording() && old.execution.is_some() && old.detail==row.detail
    }
}

impl Row {
    fn reusable_for_recording(&self) -> bool {
        match self.id {
            Node | Npm | Design | Backend | Cargo => true,
            // A standalone typecheck has no preview to rebuild. A typecheck
            // covered by Build needs fresh proof from the new preview build.
            Typecheck => self
                .execution
                .as_ref()
                .is_some_and(|x| x.covered_by.is_none()),
            _ => false,
        }
    }
}

const SCAN: &str =
    "Cannot inventory this snapshot. Use regular files and a valid root package.json.";
const UNSAFE: &str =
    "Remove tracked secrets, links, caches or local dependencies before running Autonomous.";
const WEAKENED: &str = "Verification inputs changed. Restore pinned scripts, configuration, lockfiles and suites or review separately.";
pub(super) const DESIGN: [&str; 2] = [
    "tests/architecture.test.mjs",
    "tests/gallery-coverage.test.mjs",
];

#[derive(Default)]
pub(super) struct Signals {
    files: BTreeSet<String>,
    package: Value,
    inline: BTreeMap<[u8; 32], usize>,
    integration: BTreeSet<String>,
    pub required_integration: Option<BTreeSet<String>>,
}

// Pin individual test items, not their enclosing production modules. Skip
// comments and literals when matching attributes and balancing body braces.
fn rust_tests(
    file: &str,
    source: &str,
    tests: &mut BTreeMap<[u8; 32], usize>,
    names: &mut BTreeSet<String>,
) {
    static TOKEN: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
            r##"(?s)//[^\n]*|/\*.*?\*/|r#+"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'|(?:#\s*\[[^\]]*\]\s*)+|[{}]"##,
        )
        .unwrap()
    });
    static TEST: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?:\[|::)\s*test\s*(?:\]|\()").unwrap());
    let mut start = None;
    let mut depth = 0;
    let mut pos = 0;
    while let Some(token) = TOKEN.find_at(source, pos) {
        pos = token.end();
        match token.as_str() {
            raw if raw.starts_with('r') => {
                let end = format!("\"{}", &raw[1..raw.len() - 1]);
                let Some(n) = source[pos..].find(&end) else {
                    break;
                };
                pos += n + end.len();
            }
            attr if start.is_none() && attr.starts_with('#') && TEST.is_match(attr) => {
                start = Some(token.start());
            }
            "{" if start.is_some() => depth += 1,
            "}" if depth > 0 => {
                depth -= 1;
                if depth == 0 {
                    let item = &source[start.take().unwrap()..pos];
                    static NAME: LazyLock<Regex> =
                        LazyLock::new(|| Regex::new(r"\bfn\s+(integration_\w+)\s*\(").unwrap());
                    if let Some(c) = NAME.captures(item.split('{').next().unwrap_or("")) {
                        names.insert(c[1].into());
                    }
                    let hash = Sha256::new()
                        .chain_update(file)
                        .chain_update([0])
                        .chain_update(item)
                        .finalize();
                    *tests.entry(hash.into()).or_default() += 1;
                }
            }
            _ => (),
        }
    }
}

fn inventory(root: &Path, path: &Path, files: &mut BTreeSet<String>) -> Result<()> {
    for entry in fs::read_dir(path).map_err(|_| SCAN)? {
        let entry = entry.map_err(|_| SCAN)?;
        let path = entry.path();
        let name = entry.file_name().into_string().map_err(|_| SCAN)?;
        let lower = name.to_ascii_lowercase();
        let kind = entry.file_type().map_err(|_| SCAN)?;
        if matches!(
            lower.as_str(),
            ".git"
                | ".npmrc"
                | ".netrc"
                | ".ssh"
                | ".aws"
                | "node_modules"
                | "id_rsa"
                | "id_ed25519"
                | "credentials.toml"
        ) || lower.starts_with(".env") && !lower.ends_with(".example")
            || lower.ends_with(".pem")
            || lower.ends_with(".key")
            || !kind.is_dir() && !kind.is_file()
        {
            return Err(UNSAFE);
        }
        if kind.is_dir() {
            inventory(root, &path, files)?;
        } else {
            let file = path
                .strip_prefix(root)
                .map_err(|_| SCAN)?
                .to_str()
                .ok_or(SCAN)?;
            if files.len() >= 100_000 {
                return Err(SCAN);
            }
            files.insert(file.into());
        }
    }
    Ok(())
}

fn node_test(file: &str) -> bool {
    let name = file.rsplit('/').next().unwrap_or("");
    matches!(
        name.rsplit('.').next(),
        Some("js" | "mjs" | "cjs" | "ts" | "mts" | "cts")
    ) && (name.contains(".test.")
        || name.contains(".spec.")
        || name.starts_with("test.")
        || name.starts_with("test-")
        || name.contains("-test.")
        || file.split('/').any(|p| p == "test"))
}

// Freeze existing suites, not just their paths. New test files can extend
// coverage without replacing assertions in the pinned repository.
pub(super) fn suite(file: &str) -> bool {
    let name = file.rsplit('/').next().unwrap_or("");
    node_test(file)
        || file
            .split('/')
            .any(|p| matches!(p, "test" | "tests" | "__tests__"))
        || name.contains(".test.")
        || name.contains(".spec.")
        || matches!(name, "test.rs" | "tests.rs")
        || name.ends_with("_tests.rs")
}

fn ui(file: &str, html: bool) -> bool {
    let ext = file.rsplit('.').next().unwrap_or("");
    matches!(
        ext,
        "html" | "htm" | "css" | "scss" | "sass" | "less" | "tsx" | "jsx" | "vue" | "svelte"
    ) || html
        && !node_test(file)
        && !file.starts_with("server/")
        && !file.starts_with("tests/")
        && matches!(ext, "js" | "ts" | "mjs" | "svg")
}

impl Signals {
    pub(super) fn paths(&self) -> impl Iterator<Item = &str> {
        self.files.iter().map(String::as_str)
    }

    pub fn read(root: &Path) -> Result<Self> {
        let mut signals = Self::default();
        inventory(root, root, &mut signals.files)?;
        if signals.has("Cargo.toml") || signals.has("backend/Cargo.toml") {
            let mut budget = 64_u64 * 1024 * 1024;
            for file in signals.files.iter().filter(|p| p.ends_with(".rs")) {
                let path = root.join(file);
                let size = path.metadata().map_err(|_| SCAN)?.len();
                budget = budget
                    .checked_sub(size)
                    .ok_or("Rust sources exceed 64 MiB.")?;
                let source = fs::read_to_string(path).map_err(|_| SCAN)?;
                let mut names = BTreeSet::new();
                rust_tests(file, &source, &mut signals.inline, &mut names);
                if file.starts_with("backend/") {
                    signals.integration.extend(names);
                }
            }
        }
        if signals.files.contains("package.json") {
            let path = root.join("package.json");
            if path.metadata().map_err(|_| SCAN)?.len() > 1024 * 1024 {
                return Err(SCAN);
            }
            signals.package =
                serde_json::from_slice(&fs::read(path).map_err(|_| SCAN)?).map_err(|_| SCAN)?;
            let scripts = &signals.package["scripts"];
            if !signals.package.is_object()
                || !scripts.is_null() && !scripts.is_object()
                || scripts
                    .as_object()
                    .is_some_and(|s| s.values().any(|v| !v.is_string()))
            {
                return Err(SCAN);
            }
        }
        Ok(signals)
    }

    pub fn script(&self, key: &str) -> bool {
        self.package["scripts"][key].is_string()
    }

    // Only recognize literal commands. A custom script, hook or shell
    // expression cannot stand in for a separate required check.
    pub fn npm_runs_design(&self) -> bool {
        self.package["scripts"]["test"] == "node --test tests/*.test.mjs"
            && !self.script("pretest")
            && !self.script("posttest")
    }
    pub fn build_checks_types(&self) -> bool {
        !self.script("typecheck")
            && !self.script("prebuild")
            && !self.script("postbuild")
            && matches!(
                self.package["scripts"]["build"].as_str(),
                Some(
                    "tsc --noEmit && vite build"
                        | "tsc --noEmit && vite build && npm run build:assessment"
                )
            )
    }

    pub fn node_files(&self) -> impl Iterator<Item = &str> {
        self.files
            .iter()
            .filter(|p| node_test(p))
            .map(String::as_str)
    }

    pub fn has(&self, file: &str) -> bool {
        self.files.contains(file)
    }

    fn vite(&self) -> bool {
        self.files.iter().any(|p| p.starts_with("vite.config."))
    }

    pub fn dependencies(&self) -> bool {
        ["dependencies", "devDependencies", "optionalDependencies"]
            .iter()
            .any(|&key| self.package[key].as_object().is_some_and(|v| !v.is_empty()))
    }

    // Inspect literal targets only. Never expand or execute shell syntax here.
    fn script_target(&self, file: &str) -> bool {
        let keys = [
            "pretest",
            "test",
            "posttest",
            "prebuild",
            "build",
            "postbuild",
            "pretypecheck",
            "typecheck",
            "posttypecheck",
        ];
        keys.into_iter().any(|key| {
            self.package["scripts"][key].as_str().is_some_and(|script| {
                script.split(['\'', '"']).any(|part| {
                    part.trim_start_matches("./") == file
                        || part
                            .split(|c: char| c.is_whitespace() || ";&|=".contains(c))
                            .any(|arg| arg.trim_start_matches("./") == file)
                })
            })
        })
    }

    // Shared with Intake. Conditional package script/dependency checks still
    // require the actual candidate and run in guard.
    pub(super) fn frozen(&self, f: &str) -> bool {
        let name = f.rsplit('/').next().unwrap_or("");
        name == ".gitattributes"
            || name == ".npmrc"
            || f.contains(".cargo/")
            || self.files.contains(f)
                && (matches!(
                    name,
                    "Cargo.lock"
                        | "Cargo.toml"
                        | "package-lock.json"
                        | "npm-shrinkwrap.json"
                        | "tsconfig.json"
                ) || suite(f)
                    || self.script_target(f)
                    || name.contains(".config."))
    }

    pub fn guard(&self, next: &Self, changed: &[String]) -> Result<()> {
        if self
            .inline
            .iter()
            .any(|(hash, count)| next.inline.get(hash).is_none_or(|n| n < count))
        {
            return Err(WEAKENED);
        }
        let scripts = &self.package["scripts"];
        let modified = scripts.as_object().is_some_and(|scripts| {
            scripts
                .iter()
                .any(|(name, value)| &next.package["scripts"][name] != value)
        });
        let overrides = ["test", "typecheck", "build"].iter().any(|&name| {
            self.script(name)
                && ["pre", "post"].iter().any(|prefix| {
                    let key = format!("{prefix}{name}");
                    scripts[&key] != next.package["scripts"][&key]
                })
        }) || self.has("tsconfig.json")
            && !self.script("typecheck")
            && next.script("typecheck")
            || self.vite() && !self.script("build") && next.script("build");
        let dependencies = ["dependencies", "devDependencies", "optionalDependencies"]
            .iter()
            .any(|&key| self.package[key] != next.package[key]);
        let unsafe_change = changed.iter().any(|f| {
            self.frozen(f)
                || (f.rsplit('/').next() == Some("package.json")
                    && self.files.contains(f)
                    && !next.files.contains(f))
        });
        if modified || overrides || dependencies || unsafe_change {
            return Err(WEAKENED);
        }
        Ok(())
    }

    pub fn require_integration(&mut self, base: &Self, changed: &[String], plan: &[Item]) {
        let required = |id| plan.iter().any(|i| i.id == id && i.required);
        if required(Backend)
            && required(Browser)
            && changed
                .iter()
                .any(|p| p.starts_with("backend/src/http/") && p.ends_with(".rs") && !suite(p))
        {
            self.required_integration = Some(
                self.integration
                    .difference(&base.integration)
                    .cloned()
                    .collect(),
            );
        }
    }

    pub fn plan(&self, changed: &[String], baseline: &[Item]) -> Vec<Item> {
        let has = |file: &str| self.files.contains(file);
        let html = self.files.iter().any(|p| p.ends_with(".html"));
        ORDER
            .into_iter()
            .enumerate()
            .map(|(i, id)| {
                if let Some(item) = baseline.get(i).filter(|item| item.required) {
                    return item.clone();
                }
                let (applicable, reason) = match id {
                    Git => (true, "Git whitespace and conflict markers"),
                    Integrity => (true, "Pinned scripts, suites and configuration"),
                    Node => (
                        !self.script("test") && self.files.iter().any(|p| node_test(p)),
                        "Node test discovery without npm test",
                    ),
                    Npm => (self.script("test"), "Root npm test script"),
                    Design => (
                        DESIGN.iter().any(|p| has(p)),
                        "Design system architecture and gallery tests",
                    ),
                    Typecheck => (
                        self.script("typecheck") || has("tsconfig.json"),
                        "Typecheck script or root TypeScript configuration",
                    ),
                    Build => (
                        self.script("build") || self.vite(),
                        "Production build script or Vite configuration",
                    ),
                    Cargo => (has("Cargo.toml"), "Root Cargo.toml"),
                    Backend => (has("backend/Cargo.toml"), "Backend Cargo.toml"),
                    Browser => (
                        changed.iter().any(|p| ui(&p.to_ascii_lowercase(), html)),
                        "UI change: offline desktop/mobile, light/dark recordings",
                    ),
                    Latency => (
                        changed.iter().any(|p| {
                            p.starts_with("backend/src/") || p.starts_with("server/")
                                || p.starts_with("api/") || p.ends_with(".rs")
                        }),
                        "REST latency unverified: isolated QA must measure real storage, distributions and misses (strictly below 200 ms)",
                    ),
                };
                Item {
                    id,
                    applicable,
                    required: applicable && id != Latency,
                    reason: reason.into(),
                }
            })
            .collect()
    }
}

#[test]
fn a_remaining_pass_cannot_mask_a_removed_baseline_assertion() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("math.test.mjs");
    let passing = "import test from 'node:test'; test('one', () => {});";
    fs::write(
        &file,
        format!("{passing}\ntest('two', t => t.assert.fail());"),
    )
    .unwrap();
    let base = Signals::read(dir.path()).unwrap();
    fs::write(&file, passing).unwrap();
    let candidate = Signals::read(dir.path()).unwrap();
    assert_eq!(candidate.node_files().count(), 1);
    assert_eq!(
        base.guard(&candidate, &["math.test.mjs".into()]),
        Err(WEAKENED)
    );
}

impl Run {
    pub(super) fn pin(&mut self, signals: &Signals) -> Result<()> {
        let plan = signals.plan(&[], &[]);
        match &self.verification {
            Some(v) if v.base != self.base || v.plan != plan => return Err(STALE),
            Some(_) => (),
            None => {
                self.verification = Some(Verification {
                    base: self.base.clone(),
                    plan,
                    generation: 0,
                })
            }
        }
        Ok(())
    }

    // The previous Testing visit must have reached the recording step on
    // this exact tree. Never carry over recordings, previews or failed checks.
    fn recording_source(&self, generation: u64, plan: &[Item]) -> Option<&Evidence> {
        let v = self.verification.as_ref()?;
        // Follow consecutive failed recordings back to an actual execution.
        // Every copied row points directly to that visit, never another copy.
        let mut generation = generation;
        let mut copies: Vec<&Evidence> = Vec::new();
        for visit in self
            .turns
            .iter()
            .rev()
            .filter(|t| t.role == Role::Testing && !t.test_plan && !t.discussion)
        {
            let Some(e) = &visit.evidence else { continue };
            if e.generation > generation && copies.is_empty() {
                continue;
            }
            if !(generation > 0
                && visit.elapsed_ms.is_some()
                && visit.attempt == self.repairs.len()
                && !self.base.is_empty()
                && v.base == self.base
                && !self.tree.is_empty()
                && e.tree == self.tree
                && e.generation == generation
                && e.plan == plan
                && plan.len() == ORDER.len()
                && e.results.len() == ORDER.len()
                && ORDER.iter().enumerate().all(|(i, &id)| {
                    let r = &e.results[i];
                    let item = &plan[i];
                    r.id == id
                        && item.id == id
                        && r.generation == generation
                        && r.tree == e.tree
                        && !r.detail.trim().is_empty()
                        && if id == Browser {
                            item.required
                                && matches!(r.status.as_str(), "failed" | "timeout" | "blocked")
                        } else if item.required {
                            r.status == "passed"
                                && (matches!(id, Git | Integrity)
                                    || r.execution.is_some()
                                    || r.reused_from.is_some())
                        } else {
                            r.status == "skipped"
                        }
                }))
            {
                return None;
            }
            if e.results.iter().all(|r| r.reused_from.is_none()) {
                return copies
                    .iter()
                    .all(|saved| {
                        saved
                            .results
                            .iter()
                            .enumerate()
                            .all(|(i, r)| r.reused_from.is_none() || saved.valid_reuse(i, e))
                    })
                    .then_some(e);
            }
            copies.push(e);
            generation = generation.checked_sub(1)?;
        }
        None
    }

    pub(super) fn recording_retry_plan(&self) -> Option<&serde_json::Value> {
        let turn = self.turns.last()?;
        let saved = self.recording_plan.as_ref()?;
        let previous = self.turns.iter().rev().find_map(|t| t.evidence.as_ref())?;
        if !turn.user_message
            || turn.role != Role::Testing
            || !turn.input.trim().eq_ignore_ascii_case("Retry recording")
            || self.check != super::Check::Auto
            || self.tree != saved.tree
            || self.verification.as_ref()?.generation != saved.generation
            || self
                .profiles
                .get(&Role::Testing)
                .is_some_and(|p| !p.enabled("run_playwright"))
            || !super::browser::replayable(&saved.args)
        {
            return None;
        }
        self.recording_source(saved.generation, &previous.plan)?;
        Some(&saved.args)
    }

    pub(super) fn retry_recording(&mut self, signals: &Signals) -> Vec<Id> {
        let Some(turn) = self.turns.last() else {
            return vec![];
        };
        if !turn.user_message
            || turn.role != Role::Testing
            || !turn.input.lines().next().is_some_and(|line| {
                matches!(
                    line.trim()
                        .trim_end_matches(['.', ':'])
                        .to_ascii_lowercase()
                        .as_str(),
                    "retry recording"
                        | "retry recording only"
                        | "rerun recording"
                        | "retry browser recording"
                )
            })
        {
            return vec![];
        }
        let Some(e) = turn.evidence.as_ref() else {
            return vec![];
        };
        let Some(source) = self.recording_source(e.generation.saturating_sub(1), &e.plan) else {
            return vec![];
        };
        if e.environment.is_none() || source.environment != e.environment {
            return vec![];
        }
        if let Some(names) = &signals.required_integration {
            if !source.results.iter().any(|r| {
                r.id == Backend
                    && r.detail
                        .lines()
                        .next()
                        .and_then(|line| line.strip_prefix("Integration passed: "))
                        .is_some_and(|list| list.split(", ").any(|n| names.contains(n)))
            }) {
                return vec![];
            }
        }
        let results = source.results.clone();
        let mut reused = Vec::new();
        let current = self.turns.last_mut().unwrap().evidence.as_mut().unwrap();
        for (row, old) in current.results.iter_mut().zip(results) {
            if row.status == "pending" && old.reusable_for_recording() {
                row.reused_from = Some(old.generation);
                row.status = old.status;
                row.detail = old.detail;
                reused.push(row.id);
            }
        }
        reused
    }

    pub(super) fn begin_checks(&mut self, plan: Vec<Item>) -> Result<()> {
        let v = self.verification.as_mut().ok_or(STALE)?;
        v.generation = v.generation.checked_add(1).ok_or(STALE)?;
        self.turns.last_mut().ok_or(STALE)?.evidence = Some(Evidence {
            environment: None,
            tree: self.tree.clone(),
            generation: v.generation,
            results: plan
                .iter()
                .map(|item| Row {
                    id: item.id,
                    tree: self.tree.clone(),
                    generation: v.generation,
                    status: if item.required { "pending" } else { "skipped" }.into(),
                    elapsed_ms: 0,
                    started: None,
                    detail: if item.applicable {
                        &item.reason
                    } else {
                        "Not applicable"
                    }
                    .into(),
                    retries: 0,
                    reused_from: None,
                    execution: None,
                })
                .collect(),
            plan,
        });
        Ok(())
    }

    // Called only after the current runner and Testing verdict both pass.
    // Task text can require evidence, but can never select or execute a command.
    pub(super) fn verify_tasks(&self, tasks: &BTreeMap<String, String>) -> Result<()> {
        let turn = self
            .turns
            .last()
            .filter(|t| t.role == Role::Testing && !t.test_plan)
            .ok_or("Missing Testing report for the approved verification tasks.")?;
        let passed: Vec<Id> = match self.check {
            Check::Node | Check::Npm => {
                let id = if self.check == Check::Node { Node } else { Npm };
                if !super::checks::passed_tests(&self.checks, id) {
                    return Err("Testing needs a passing test count. Check the runner output for missing or skipped tests.");
                }
                vec![id]
            }
            Check::Patch => vec![],
            Check::Auto => {
                let evidence = turn.evidence.as_ref().ok_or(STALE)?;
                if evidence.tree != self.tree
                    || evidence.generation != self.verification.as_ref().ok_or(STALE)?.generation
                {
                    return Err(STALE);
                }
                evidence
                    .results
                    .iter()
                    .filter(|r| {
                        r.status == "passed"
                            && r.tree == evidence.tree
                            && r.generation == evidence.generation
                    })
                    .map(|r| r.id)
                    .collect()
            }
        };
        let passed = |id| passed.contains(&id);
        let recorded = browser::recorded(turn);
        for task in tasks.values() {
            let text = task.to_ascii_lowercase();
            let checks = [
                (text.contains("node --test"), passed(Node)),
                (text.contains("npm test"), passed(Npm)),
                (
                    text.contains("cargo test"),
                    passed(Cargo) || passed(Backend),
                ),
                (
                    text.contains("playwright")
                        || text.contains("browser recording")
                        || text.contains("screen recording")
                        || text.contains("browser flow")
                        || text.contains("browser check")
                        || text.contains("browser test"),
                    recorded,
                ),
                (text.contains("npm run build"), passed(Build)),
                (text.contains("npm run typecheck"), passed(Typecheck)),
            ];
            if checks.iter().any(|&(required, ok)| required && !ok)
                || (!checks.iter().any(|&(required, _)| required)
                    && ![Node, Npm, Cargo, Backend, Design].into_iter().any(passed))
            {
                return Err("Testing lacks a passing result for an approved verification task. Check the selected runner and Testing report.");
            }
        }
        Ok(())
    }

    pub(super) fn stamp(&mut self) {
        if let Some(t) = self.turns.last_mut() {
            t.checked = true;
            t.checked_tree = Some(self.tree.clone());
        }
        if let (Some(v), Some(t)) = (&self.verification, self.turns.last_mut()) {
            t.passed_generation = Some(v.generation);
        }
    }

    pub(super) fn verified(&self) -> bool {
        if self.check != Check::Auto {
            return true;
        }
        self.turns
            .iter()
            .rev()
            .find(|t| !t.discussion && !t.test_plan)
            .is_some_and(|review| {
                review.role == Role::Review
                    && review.checked
                    && review
                        .checked_tree
                        .as_ref()
                        .is_none_or(|tree| tree == &self.tree)
                    && review.attempt == self.repairs.len()
                    && review.passed_generation.is_some()
                    && review.passed_generation == self.verification.as_ref().map(|v| v.generation)
                    && review.elapsed_ms.is_some()
                    && !review.output.trim().is_empty()
                    && self.tested_candidate().is_some()
            })
    }

    pub(super) fn valid_generation(&self, test: &Turn) -> bool {
        let (Some(v), Some(e)) = (&self.verification, &test.evidence) else {
            return false;
        };
        let source = if e.results.iter().any(|r| r.reused_from.is_some()) {
            self.recording_source(v.generation.saturating_sub(1), &e.plan)
        } else {
            None
        };
        test.passed_generation == Some(v.generation)
            && !self.base.is_empty()
            && v.base == self.base
            && v.generation > 0
            && v.generation == e.generation
            && !self.tree.is_empty()
            && e.tree == self.tree
            && v.plan.len() == ORDER.len()
            && e.plan.len() == ORDER.len()
            && e.results.len() == ORDER.len()
            && ORDER.iter().enumerate().all(|(i, &id)| {
                let item = &e.plan[i];
                let row = &e.results[i];
                v.plan[i].id == id
                    && item.id == id
                    && row.id == id
                    && row
                        .execution
                        .as_ref()
                        .and_then(|x| x.covered_by)
                        .is_none_or(|source| {
                            super::scheduling::valid_source(id, source)
                                && item.required
                                && e.results.iter().any(|r| {
                                    r.id == source
                                        && r.status == "passed"
                                        && r.execution
                                            .as_ref()
                                            .is_some_and(|x| x.covered_by.is_none())
                                })
                        })
                    && (row.reused_from.is_none()
                        || source.is_some_and(|src| e.valid_reuse(i, src)))
                    && row.tree == self.tree
                    && row.generation == v.generation
                    && (!v.plan[i].required || item.required)
                    && (!matches!(id, Git | Integrity) || item.required)
                    && (id != Browser || !browser::required(&self.patch) || item.required)
                    && item.required == (item.applicable && id != Latency)
                    && !row.detail.trim().is_empty()
                    && if item.required {
                        row.status == "passed" && (id != Browser || browser::recorded(test))
                    } else {
                        row.status == "skipped"
                    }
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::{repair, tests::run, worker, Stage};
    use serde_json::json;

    #[test]
    fn pin_direct_build_and_typecheck_targets() {
        let mut base = Signals::default();
        base.package = json!({"scripts": {
            "build": "node scripts/build.mjs",
            "typecheck": "node './scripts/check.mjs'"
        }});
        for path in ["scripts/build.mjs", "scripts/check.mjs"] {
            base.files.insert(path.into());
            assert_eq!(base.guard(&base, &[path.into()]), Err(WEAKENED));
        }
    }

    #[test]
    fn one_pass_cannot_replace_pinned_npm_targets_or_inline_rust_tests() {
        for (path, manifest, config, kept, removed, check) in [
            (
                "scripts/verify.mjs",
                "package.json",
                r#"{"scripts":{"test":"node --test './scripts/verify.mjs'"}}"#,
                "import test from 'node:test'; test('one', () => {});",
                "test('two', t => t.assert.fail());",
                Npm,
            ),
            (
                "src/lib.rs",
                "Cargo.toml",
                "[package]\nname='demo'\nversion='0.1.0'",
                "pub fn value() -> u8 { 1 }\n#[test] fn one() {}",
                "#[test] fn two() { if true { let _ = \"}\"; } assert_eq!(value(), 2); }",
                Cargo,
            ),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path();
            let file = root.join(path);
            fs::create_dir(file.parent().unwrap()).unwrap();
            fs::write(root.join(manifest), config).unwrap();
            let original = format!("{kept}\n{removed}");
            fs::write(&file, &original).unwrap();
            let base = Signals::read(root).unwrap();
            let changed = [path.to_owned()];
            if check == Cargo {
                fs::write(&file, original.replace("{ 1 }", "{ 2 }")).unwrap();
                assert!(base.guard(&Signals::read(root).unwrap(), &changed).is_ok());
                fs::write(&file, original.replace("value(), 2", "value(), 1")).unwrap();
                assert_eq!(
                    base.guard(&Signals::read(root).unwrap(), &changed),
                    Err(WEAKENED)
                );
            }
            fs::write(&file, kept).unwrap();
            let next = Signals::read(root).unwrap();
            let error = base.guard(&next, &changed).unwrap_err();
            assert_eq!(error, WEAKENED);

            // Even a passing suite and both agent stamps cannot override Integrity.
            let mut row = run("fixture".into());
            row.check = Check::Auto;
            row.base = "base".into();
            row.tree = "candidate".into();
            row.patch = format!("+++ b/{path}");
            row.checks = "1 passed".into();
            row.pin(&base).unwrap();
            let plan = next.plan(&changed, &row.verification.as_ref().unwrap().plan);
            assert!(plan.iter().any(|item| item.id == check && item.required));
            row.begin(Role::Testing, "test");
            row.begin_checks(plan).unwrap();
            let evidence = row.turns[0].evidence.as_mut().unwrap();
            for result in &mut evidence.results {
                if result.status == "pending" {
                    result.status = "passed".into();
                }
            }
            row.finish_turn("1 passed");
            row.stamp();
            row.begin(Role::Review, "review");
            row.finish_turn("Passed");
            row.stamp();
            assert!(row.can_approve());
            let evidence = row.turns[0].evidence.as_mut().unwrap();
            let guard = evidence
                .results
                .iter_mut()
                .find(|r| r.id == Integrity)
                .unwrap();
            guard.status = "blocked".into();
            guard.detail = error.into();
            assert!(!row.can_approve());
            assert!(worker::delivery_input(&row).is_err());
        }
    }

    #[test]
    fn pin_from_source_and_augment_without_replacing_baseline_requirements() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("package.json");
        fs::write(
            &file,
            r#"{"scripts":{"test":"node --test","build":"vite build"}}"#,
        )
        .unwrap();
        fs::create_dir(root.path().join("tests")).unwrap();
        for name in DESIGN {
            fs::write(root.path().join(name), "").unwrap();
        }
        fs::write(root.path().join("tsconfig.json"), "{}").unwrap();
        let base = Signals::read(root.path()).unwrap();
        let pinned = base.plan(&[], &[]);
        assert_eq!(pinned, Signals::read(root.path()).unwrap().plan(&[], &[]));
        let required = |plan: &[Item]| {
            plan.iter()
                .filter(|i| i.required)
                .map(|i| i.id)
                .collect::<Vec<_>>()
        };
        assert_eq!(
            required(&pinned),
            [Git, Integrity, Npm, Design, Typecheck, Build]
        );
        fs::write(&file, r#"{"scripts":{"test":"echo pass"}}"#).unwrap();
        let changed = vec!["package.json".into()];
        assert!(base
            .guard(&Signals::read(root.path()).unwrap(), &changed)
            .is_err());
        fs::remove_file(file).unwrap();
        fs::write(root.path().join("Cargo.toml"), "").unwrap();
        fs::create_dir(root.path().join("backend")).unwrap();
        fs::write(root.path().join("backend/Cargo.toml"), "").unwrap();
        let next = Signals::read(root.path()).unwrap();
        assert!(base.guard(&next, &changed).is_err());
        let plan = next.plan(&["app.tsx".into(), "backend/src/api.rs".into()], &pinned);
        for id in required(&pinned)
            .into_iter()
            .chain([Cargo, Backend, Browser])
        {
            assert!(required(&plan).contains(&id));
        }
        let latency = plan.last().unwrap();
        assert!(latency.applicable && !latency.required && latency.reason.contains("200 ms"));
    }

    fn candidate() -> Run {
        let mut row = run("fixture".into());
        row.check = Check::Auto;
        row.base = "base".into();
        row.patch = "+++ b/task.js".into();
        row.tree = "candidate".into();
        row.checks = "Reported pass".into();
        row.pin(&Signals::default()).unwrap();
        row
    }

    #[tokio::test]
    async fn only_exact_recording_retry_replays_private_steps_without_a_model() {
        use super::super::{browser, dispatch, knowledge_trace, remote_wire, Board};
        let mut row = candidate();
        let plan = Signals::default().plan(&["form.tsx".into()], &[]);
        row.begin(Role::Testing, "check");
        row.begin_checks(plan).unwrap();
        for result in &mut row.turns[0].evidence.as_mut().unwrap().results {
            if result.status == "pending" {
                result.status = if result.id == Browser {
                    "blocked"
                } else {
                    "passed"
                }
                .into();
                result.execution = Some(Default::default());
            }
        }
        row.finish_turn("Recording blocked");
        row.recording_plan = Some(browser::Replay {
            generation: 1,
            tree: row.tree.clone(),
            args: serde_json::json!({"entry":"index.html","steps":[{"action":"expect_visible","selector":".private-steps","value":""}]}),
        });
        let mut board = Board::default();
        board.runs.push(row);
        assert!(!serde_json::to_string(&board)
            .unwrap()
            .contains("private-steps"));
        let stored = serde_json::to_vec(&knowledge_trace::storage(&board)).unwrap();
        let mut row = serde_json::from_slice::<knowledge_trace::Stored>(&stored)
            .unwrap()
            .restore()
            .runs
            .remove(0);
        row.begin(Role::Testing, "Retry recording");
        row.turns[1].user_message = true;
        row.turns[1].discussion = true;
        let mut row = remote_wire::State::capture(row).restore();
        assert!(row.recording_retry_plan().is_some());
        for i in 0..5 {
            let mut different = row.clone();
            match i {
                0 => different.tree = "changed".into(),
                1 => different.turns[1].input.push_str("\nUse different steps"),
                2 => different.recording_plan.as_mut().unwrap().generation = 0,
                3 => different.recording_plan.as_mut().unwrap().args = serde_json::json!({}),
                _ => different.base = "different".into(),
            }
            assert!(different.recording_retry_plan().is_none());
        }
        let (tx, _) = tokio::sync::watch::channel(None);
        assert!(dispatch::discuss(
            &mut row,
            &tx,
            &serde_json::json!({"phase":"retest","question":"Retry recording"})
        )
        .await
        .unwrap());
        assert!(!row.turns.last().unwrap().discussion);
        assert!(row.recording_retry_plan().is_some());
        assert!(!row.can_approve());
    }

    #[test]
    fn recording_reuses_only_commands_on_the_last_identical_complete_candidate() {
        let mut row = candidate();
        let mut signals = Signals::default();
        signals.files.insert("backend/Cargo.toml".into());
        signals.files.insert("tsconfig.json".into());
        signals.package = json!({"scripts":{"test":"node --test","build":"vite build"}});
        let plan = signals.plan(&["form.tsx".into()], &[]);
        row.begin(Role::Testing, "first");
        row.begin_checks(plan.clone()).unwrap();
        let results = &mut row.turns[0].evidence.as_mut().unwrap().results;
        for r in results.iter_mut().filter(|r| r.status == "pending") {
            r.status = if r.id == Browser { "failed" } else { "passed" }.into();
            r.execution = Some(Default::default());
        }
        row.finish_turn("Recording failed");
        row.begin(Role::Testing, "Retry recording");
        row.turns[1].user_message = true;
        row.begin_checks(plan.clone()).unwrap();
        for t in &mut row.turns {
            t.evidence.as_mut().unwrap().environment = Some("mini".into());
        }
        let mut good = row.clone();
        assert_eq!(good.retry_recording(&signals), [Npm, Typecheck, Backend]);
        let next = &good.turns[1].evidence.as_ref().unwrap().results;
        assert!(next
            .iter()
            .filter(|r| matches!(r.id, Git | Integrity | Build | Browser))
            .all(|r| r.status == "pending"));
        assert!(next
            .iter()
            .filter(|r| matches!(r.id, Npm | Typecheck | Backend))
            .all(|r| r.reused_from == Some(1) && r.elapsed_ms == 0 && r.execution.is_none()));
        assert!(!good.can_approve());
        for r in good.turns[1]
            .evidence
            .as_mut()
            .unwrap()
            .results
            .iter_mut()
            .filter(|r| r.status == "pending")
        {
            r.status = if r.id == Browser { "timeout" } else { "passed" }.into();
            r.execution = Some(Default::default());
        }
        good.finish_turn("Browser timed out");
        let mut good: Run = serde_json::from_value(json!(good)).unwrap();
        good.begin(Role::Testing, "Retry recording");
        good.turns[2].user_message = true;
        good.begin_checks(plan.clone()).unwrap();
        assert!(good.retry_recording(&signals).is_empty());
        good.turns[2].evidence.as_mut().unwrap().environment = Some("other".into());
        assert!(good.retry_recording(&signals).is_empty());
        good.turns[2].evidence.as_mut().unwrap().environment = Some("mini".into());
        for change in 0..5 {
            let mut bad = good.clone();
            let previous = bad.turns[1].evidence.as_mut().unwrap();
            let npm = previous.results.iter_mut().find(|r| r.id == Npm).unwrap();
            match change {
                0 => npm.detail.push_str("tampered"),
                1 => npm.reused_from = Some(2),
                2 => previous.environment = None,
                3 => previous.generation = 0,
                _ => previous.results[0].status = "failed".into(),
            }
            assert!(bad.retry_recording(&signals).is_empty());
        }
        assert_eq!(good.retry_recording(&signals), [Npm, Typecheck, Backend]);
        let third = good.turns[2].evidence.as_ref().unwrap();
        let origin = good.recording_source(2, &plan).unwrap();
        assert_eq!(origin.generation, 1);
        for (i, r) in third.results.iter().enumerate() {
            if r.reused_from.is_some() {
                assert!(third.valid_reuse(i, origin));
            }
            if matches!(r.id, Browser | Build | Integrity | Git) {
                assert_eq!(r.status, "pending");
            }
        }
        let mut covered = row.clone();
        let old = covered.turns[0]
            .evidence
            .as_mut()
            .unwrap()
            .results
            .iter_mut()
            .find(|r| r.id == Typecheck)
            .unwrap();
        old.execution.as_mut().unwrap().covered_by = Some(Build);
        assert!(!covered.retry_recording(&signals).contains(&Typecheck));
        let mut full = row.clone();
        full.turns[1].input = "/retest".into();
        assert!(full.retry_recording(&signals).is_empty());
        for change in 0..9 {
            let mut stale = row.clone();
            let prior = stale.turns[0].evidence.as_mut().unwrap();
            match change {
                0 => stale.tree = "edited".into(),
                1 => stale.base = "new".into(),
                2 => prior.results[3].status = "failed".into(),
                3 => prior.generation = 0,
                4 => prior.plan[3].reason = "changed".into(),
                5 => prior.results[9].status = "passed".into(),
                6 => stale.turns[1].input = "Rerun all checks".into(),
                7 => stale.turns[0].attempt = 1,
                _ => prior.results[3].tree = "other".into(),
            }
            assert!(stale.retry_recording(&signals).is_empty(), "{change}");
        }
    }

    #[test]
    fn http_and_ui_need_a_new_integration_case() {
        let dir = tempfile::tempdir().unwrap();
        let backend = dir.path().join("backend");
        fs::create_dir_all(backend.join("src/http")).unwrap();
        fs::write(backend.join("Cargo.toml"), "").unwrap();
        let file = backend.join("src/http/route.rs");
        fs::write(&file, "#[test] fn integration_old() {}").unwrap();
        let base = Signals::read(dir.path()).unwrap();
        let paths = ["backend/src/http/route.rs".into(), "screen.tsx".into()];
        let plan = base.plan(&paths, &[]);
        let mut next = Signals::read(dir.path()).unwrap();
        next.require_integration(&base, &paths[1..], &plan);
        assert!(next.required_integration.is_none());
        next.require_integration(&base, &paths, &plan);
        assert!(next.required_integration.unwrap().is_empty());
        fs::write(
            file,
            "#[test] fn integration_old() {}\n#[tokio::test] async fn integration_route() {}",
        )
        .unwrap();
        let mut next = Signals::read(dir.path()).unwrap();
        next.require_integration(&base, &paths, &plan);
        assert_eq!(
            next.required_integration.unwrap(),
            BTreeSet::from(["integration_route".into()])
        );
    }

    #[test]
    fn only_a_current_blocked_build_can_be_corrected_without_a_verdict() {
        let mut row = candidate();
        row.stage = Stage::Failed;
        row.stopped_at = Some(Stage::Checking);
        let mut signals = Signals::default();
        signals.files.insert("backend/Cargo.toml".into());
        row.begin(Role::Testing, "verify");
        row.begin_checks(signals.plan(&[], &[])).unwrap();
        row.turns[0].evidence.as_mut().unwrap().results[8].status = "timeout".into();
        row.finish_turn("timeout");
        assert!(row.blocked_candidate());
        assert!(!row.can_approve());
        row.tree = "replacement".into();
        assert!(!row.blocked_candidate());
    }

    fn complete(row: &mut Run) {
        row.begin(Role::Testing, "test");
        row.begin_checks(Signals::default().plan(&[], &[])).unwrap();
        let test = row.turns.last_mut().unwrap().evidence.as_mut().unwrap();
        for result in &mut test.results {
            if result.status == "pending" {
                result.status = "passed".into();
            }
        }
        row.finish_turn("Testing complete");
        row.stamp();
        row.begin(Role::Review, "review");
        row.finish_turn("Review complete");
        row.stamp();
    }

    #[test]
    fn only_current_generation_with_complete_testing_and_review_can_ship() {
        let mut row = candidate();
        assert!(!row.can_approve());
        complete(&mut row);
        assert!(row.can_approve());
        let saved = serde_json::to_value(&row).unwrap();
        assert_eq!(saved["check"], "auto");
        for key in ["tree", "generation", "status", "detail"] {
            let mut changed = saved.clone();
            let result = &mut changed["turns"][0]["evidence"]["results"][0];
            result[key] = if key == "generation" {
                json!(2)
            } else {
                json!("")
            };
            let stale: Run = serde_json::from_value(changed).unwrap();
            assert!(!stale.can_approve());
            assert!(worker::delivery_input(&stale).is_err());
        }
        let mut missing = row.clone();
        missing.turns[0].evidence.as_mut().unwrap().results.pop();
        assert!(!missing.can_approve());
        let mut ui = row.clone();
        ui.patch = "+++ b/app.tsx".into();
        assert!(!ui.can_approve());
        let original = row.turns[0].evidence.clone();
        complete(&mut row);
        assert!(row.can_approve());
        row.turns[2].evidence = original;
        assert!(!row.can_approve());
        row = serde_json::from_value(saved).unwrap();
        row.tree = "replacement".into();
        assert!(!row.can_approve());
        repair::next(&mut row, "repair".into()).unwrap();
        row.stage = Stage::Review;
        row.checks = "Reported pass".into();
        assert!(!row.can_approve());
        complete(&mut row);
        assert!(row.can_approve());
        assert!(worker::delivery_input(&row).is_ok());
    }

    #[test]
    fn review_receives_verified_rows_once_and_keeps_unverified_gaps() {
        let mut row = candidate();
        complete(&mut row);
        let evidence = row.turns[0].evidence.as_mut().unwrap();
        evidence.results[0].detail = "private runner output".repeat(150);
        evidence.plan.last_mut().unwrap().applicable = true;
        let original = serde_json::to_string(evidence).unwrap().len();
        let mut task = json!({});
        row.attach_testing(&mut task).unwrap();
        let packed = &task["testingEvidence"]["verification"];
        assert!(packed.to_string().len() * 4 < original);
        assert_eq!(packed["generation"], 1);
        assert_eq!(packed["checks"][0]["status"], "passed");
        assert_eq!(packed["checks"][2]["id"], "latency");
        assert!(packed["checks"][2]["reason"]
            .as_str()
            .unwrap()
            .contains("200 ms"));
        assert!(!task.to_string().contains("private runner output"));
        assert!(task["checks"].as_str().unwrap().contains("2 checks passed"));
    }

    #[test]
    fn retry_preserves_generation_but_requires_a_new_review_verdict() {
        let mut row = candidate();
        complete(&mut row);
        row.stage = Stage::Failed;
        row.stopped_at = Some(Stage::Verifying);
        row.turns[1].checked = false;
        row.turns[1].passed_generation = None;
        let tree = row.tree.clone();
        let mut changed = row.clone();
        changed.verification.as_mut().unwrap().generation += 1;
        assert!(!changed.retry_review(&tree, 0));
        assert!(row.retry_review(&tree, 0));
        assert!(!row.verified());
        row.finish_turn("Rechecked the patch");
        row.stamp();
        assert!(row.verified());
        row.turns[0].checked = false;
        assert!(!row.verified());
    }

    #[test]
    fn historical_records_need_no_verification_fields() {
        let mut row = run("fixture".into());
        row.begin(Role::Testing, "legacy");
        let mut data = serde_json::to_value(&row).unwrap();
        assert!(data.get("verification").is_none());
        assert!(data["turns"][0].get("evidence").is_none());
        for check in ["patch", "node", "npm"] {
            data["check"] = json!(check);
            let row: Run = serde_json::from_value(data.clone()).unwrap();
            assert!(row.verified());
        }
    }

    #[test]
    fn missing_recordings_and_interruption_never_pass() {
        for (error, status) in [
            (super::super::checks::CANCEL, "cancelled"),
            ("Run exceeded 30 minutes.", "timeout"),
        ] {
            let mut row = candidate();
            row.begin(Role::Testing, "test");
            row.begin_checks(Signals::default().plan(&["x.css".into()], &[]))
                .unwrap();
            let evidence = row.turns[0].evidence.as_mut().unwrap();
            evidence.results[0].status = "running".into();
            row.interrupt_checks(error);
            let evidence = row.turns[0].evidence.as_ref().unwrap();
            assert_eq!(evidence.results[0].status, status);
            assert_eq!(evidence.results[1].status, "skipped");
            assert!(row
                .recording_result(std::time::Instant::now(), Some("passed"))
                .is_err());
            assert!(!row.can_approve());
        }
    }
}

#[tokio::test]
#[ignore = "requires local Playwright and FFmpeg"]
async fn testing_replays_four_recordings_without_a_second_planning_turn() {
    use super::{dispatch, tests::run};
    let mut row = run("fixture".into());
    row.check = Check::Auto;
    row.base = "base".into();
    row.tree = "candidate".into();
    row.patch = "+++ b/index.html".into();
    let signals = Signals::default();
    row.pin(&signals).unwrap();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("index.html"),
        "<html><body><button onclick=\"this.innerText='Done'\">Start</button></body></html>",
    )
    .unwrap();
    row.begin(Role::Testing, "verify");
    row.begin_checks(signals.plan(&["index.html".into()], &[]))
        .unwrap();
    assert!(row.browser_required());
    let (updates, _) = tokio::sync::watch::channel(None);
    dispatch::record_browser(
        &mut row,
        &updates,
        dir.path(),
        None,
        serde_json::json!({"entry":"index.html","steps":[
            {"action":"click","selector":"button","value":""},
            {"action":"expect_text","selector":"button","value":"Done"}
        ]}),
    )
    .await
    .unwrap();
    let test = row.turns.last().unwrap();
    assert!(test.thread_id.is_none());
    assert!(browser::recorded(test));
    assert_eq!(
        test.activity
            .iter()
            .filter(|e| e["tool"]["name"] == "run_playwright")
            .count(),
        4
    );
    let mut variants = vec![];
    for event in &test.activity {
        let data: serde_json::Value =
            serde_json::from_str(event["tool"]["result"].as_str().unwrap()).unwrap();
        variants.push(format!(
            "{}-{}",
            data["viewport"].as_str().unwrap(),
            data["theme"].as_str().unwrap()
        ));
        let file = std::path::Path::new(data["recording"].as_str().unwrap());
        std::fs::remove_file(file).unwrap();
        let _ = std::fs::remove_dir(file.parent().unwrap());
    }
    assert_eq!(
        variants,
        [
            "desktop-dark",
            "desktop-light",
            "mobile-dark",
            "mobile-light"
        ]
    );
    assert!(!browser::recorded(test));
}

#[tokio::test]
#[ignore = "requires the local Node sandbox, Playwright and FFmpeg"]
async fn retry_records_fresh_video_and_reuses_one_real_suite_across_reload() {
    use super::{
        autonomous, dispatch,
        git::Checkout,
        tests::{fixture, run},
    };
    let (_repo, path) = fixture();
    let copy = Checkout::prepare(&path).unwrap();
    let base = Signals::read(&copy.root).unwrap();
    let mut row = run(path);
    row.check = Check::Auto;
    row.base = copy.base.clone();
    row.pin(&base).unwrap();
    fs::write(
        copy.root.join("index.html"),
        "<html><body><button onclick=\"this.innerText='Done'\">Start</button></body></html>",
    )
    .unwrap();
    fs::write(
        copy.root.join("retry.test.mjs"),
        "import test from 'node:test'\ntest('fresh suite', () => {})\n",
    )
    .unwrap();
    (row.patch, row.tree) = copy.inspect().unwrap();
    let (changes, _) = tokio::sync::watch::channel(None);
    let (_tx, cancel) = tokio::sync::watch::channel(false);
    row.begin(Role::Testing, "Verify");
    let (copy, _, failed) = autonomous::run(
        &mut row,
        copy,
        &base,
        &changes,
        &cancel,
        &Default::default(),
        None,
    )
    .await
    .unwrap();
    assert!(!failed);
    row.recording_result(std::time::Instant::now(), Some("failed"))
        .unwrap();
    row.finish_turn("Recording failed");
    let mut row: Run = serde_json::from_value(serde_json::to_value(&row).unwrap()).unwrap();
    row.begin(Role::Testing, "Retry recording");
    row.turns.last_mut().unwrap().user_message = true;
    let (copy, _, failed) = autonomous::run(
        &mut row,
        copy,
        &base,
        &changes,
        &cancel,
        &Default::default(),
        None,
    )
    .await
    .unwrap();
    assert!(!failed);
    assert!(row.checks.contains("reused from generation 1"));
    let snapshot = copy.snapshot().unwrap();
    dispatch::record_browser(
        &mut row,
        &changes,
        snapshot.path(),
        None,
        serde_json::json!({"entry":"index.html","steps":[
            {"action":"click","selector":"button","value":""},
            {"action":"expect_text","selector":"button","value":"Done"}
        ]}),
    )
    .await
    .unwrap();
    row.finish_turn("Fresh recording");
    row.stamp();
    assert!(row.valid_generation(&row.turns[1]));
    row.turns[0].evidence.as_mut().unwrap().results[2].status = "failed".into();
    assert!(!row.valid_generation(&row.turns[1]));
    for event in &row.turns[1].activity {
        if event["tool"]["name"] == "run_playwright" {
            let data: Value =
                serde_json::from_str(event["tool"]["result"].as_str().unwrap()).unwrap();
            let file = Path::new(data["recording"].as_str().unwrap());
            fs::remove_file(file).unwrap();
            let _ = fs::remove_dir(file.parent().unwrap());
        }
    }
}
