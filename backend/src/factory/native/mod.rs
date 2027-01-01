//! Stage pinned GitHub Spec Kit skills only in disposable copies. The checkout owns the private
//! parent, so a failed or interrupted run discards both the inputs and backups.
use std::{
    collections::BTreeMap,
    fs, io,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    sync::LazyLock,
};

const SETUP: &str = "Cannot stage native Spec Kit. Check the reserved paths in the repository.";
const INCOMPLETE: &str =
    "Spec Kit did not complete the approved tasks.md checklist. Review the coding summary.";
const FEATURE: &str = "specs/001-span";
const SKILL: &str = ".agents/skills/speckit-implement/SKILL.md";
const CHECK: &str = ".specify/scripts/bash/check-prerequisites.sh";
type Result<T> = std::result::Result<T, &'static str>;

pub(super) struct Implementation {
    pub skill: PathBuf,
    backup: PathBuf,
    tasks: String,
}

fn directory(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_dir())
}

fn optional_move(from: &Path, to: &Path) -> io::Result<()> {
    match fs::rename(from, to) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn prepare(root: &Path) -> Result<PathBuf> {
    let backup = root.parent().ok_or(SETUP)?.join("original-spec-kit");
    let feature = root.join(FEATURE);
    // Never merge repository-supplied hooks or scripts into the trusted skill.
    fs::create_dir(&backup).map_err(|_| SETUP)?;
    for name in [".agents", ".specify"] {
        optional_move(&root.join(name), &backup.join(name)).map_err(|_| SETUP)?;
    }
    fs::create_dir_all(root.join(".agents/skills")).map_err(|_| SETUP)?;
    fs::create_dir_all(root.join(".specify")).map_err(|_| SETUP)?;
    let memory = backup.join(".specify/memory");
    if directory(&backup.join(".specify")) && directory(&memory) {
        let rules = memory.join("constitution.md");
        if rules.symlink_metadata().is_ok_and(|m| m.is_file()) {
            fs::create_dir(root.join(".specify/memory")).map_err(|_| SETUP)?;
            fs::copy(rules, root.join(".specify/memory/constitution.md")).map_err(|_| SETUP)?;
        }
    }
    // Select the approved spec independently of the Coding worktree branch.
    fs::write(
        root.join(".specify/feature.json"),
        serde_json::json!({"feature_directory":FEATURE}).to_string(),
    )
    .map_err(|_| SETUP)?;
    let specs = root.join("specs");
    if !directory(&specs) {
        fs::create_dir(&specs).map_err(|_| SETUP)?;
    }
    fs::create_dir(&feature).map_err(|_| SETUP)?;
    Ok(backup)
}

// The host, never the read-only Intake model, selects the skill and supplies
// the current feature inputs. No repository code runs during planning.
pub(super) fn prepare_intake(root: &Path) -> Result<()> {
    prepare(root)?;
    Ok(())
}

pub(super) fn stage_intake(
    root: &Path,
    name: &str,
    body: &str,
    docs: &serde_json::Value,
) -> Result<PathBuf> {
    let folder = root.join(".agents/skills").join(name);
    fs::create_dir(&folder).map_err(|_| SETUP)?;
    let path = folder.join("SKILL.md");
    fs::write(&path, body).map_err(|_| SETUP)?;
    for key in ["spec", "research", "plan", "tasks"] {
        if let Some(text) = docs[key].as_str().filter(|v| !v.is_empty()) {
            fs::write(root.join(FEATURE).join(format!("{key}.md")), text).map_err(|_| SETUP)?;
        }
    }
    Ok(path)
}

impl Implementation {
    pub fn stage(root: &Path, documents: &serde_json::Value) -> Result<Self> {
        let backup = prepare(root)?;
        let skill = root.join(SKILL);
        let scripts = root.join(".specify/scripts/bash");
        let feature = root.join(FEATURE);
        fs::create_dir_all(skill.parent().unwrap()).map_err(|_| SETUP)?;
        fs::create_dir_all(&scripts).map_err(|_| SETUP)?;
        fs::write(&skill, include_str!("implement.md")).map_err(|_| SETUP)?;
        fs::write(scripts.join("common.sh"), include_str!("common.sh.in")).map_err(|_| SETUP)?;
        fs::write(root.join(CHECK), include_str!("check-prerequisites.sh.in"))
            .map_err(|_| SETUP)?;
        fs::set_permissions(root.join(CHECK), fs::Permissions::from_mode(0o700))
            .map_err(|_| SETUP)?;
        for name in ["research", "spec", "plan", "tasks", "analysis"] {
            fs::write(
                feature.join(format!("{name}.md")),
                documents[name].as_str().ok_or(SETUP)?,
            )
            .map_err(|_| SETUP)?;
        }
        Ok(Self {
            skill,
            backup,
            tasks: documents["tasks"].as_str().ok_or(SETUP)?.into(),
        })
    }

    pub fn ready(&self, root: &Path) -> Result<usize> {
        // The sandbox may have replaced a file or directory. Check every component
        // before reading task state and move the generated trees out before git add.
        let feature = root.join(FEATURE);
        if !directory(root) || !directory(&root.join("specs")) || !directory(&feature) {
            return Err(INCOMPLETE);
        }
        let file = feature.join("tasks.md");
        let meta = file.symlink_metadata().map_err(|_| INCOMPLETE)?;
        if !meta.is_file() || meta.len() > 64 * 1024 {
            return Err(INCOMPLETE);
        }
        let output = fs::read_to_string(file).map_err(|_| INCOMPLETE)?;
        completed(&self.tasks, &output)
    }
    pub fn finish(self, root: &Path) -> Result<usize> {
        let count = self.ready(root)?;
        let feature = root.join(FEATURE);
        fs::rename(feature, self.backup.join("completed")).map_err(|_| SETUP)?;
        for name in [".agents", ".specify"] {
            optional_move(
                &root.join(name),
                &self.backup.join(format!("generated{name}")),
            )
            .map_err(|_| SETUP)?;
            optional_move(&self.backup.join(name), &root.join(name)).map_err(|_| SETUP)?;
        }
        Ok(count)
    }
}

static TASK: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"(?m)^- \[([ xX])\] (T[0-9]{3}) +(.+)$").unwrap());

// Older approved lists predate the owner tag. A browser-only plan or recording
// belongs to Testing. Mixed implementation tasks must still complete in Coding.
fn testing_only(description: &str) -> bool {
    static LEGACY: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?i)^(?:\[(?:P|US\d+)\] +)*(?:run|execute|verify)\b.*\b(?:node --test|npm test|cargo test|run_playwright|playwright|test suite)\b").unwrap()
    });
    static EDIT: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?i)\b(?:add|author|change|create|delete|edit|extend|fix|implement|modify|refactor|remove|replace|update|write)\b").unwrap()
    });
    static BROWSER: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?i)^(?:\[(?:P|US\d+)\] +)*(?:plan|record|capture|prepare)\b.*\b(?:browser (?:flow|check|test|recording)s?|screen recording|playwright|run_playwright)\b").unwrap()
    });
    (description.starts_with("[Testing] ")
        || LEGACY.is_match(description)
        || BROWSER.is_match(description))
        && !EDIT.is_match(description)
}

#[test]
fn defer_browser_planning_and_recording_but_keep_mixed_edits_in_coding() {
    assert!(testing_only("[US1] Plan a browser flow for search"));
    assert!(testing_only("Capture a screen recording"));
    assert!(testing_only(
        "[Testing] Plan and record the Playwright check"
    ));
    assert!(!testing_only("Plan a browser test and implement search"));
    assert!(!testing_only("Prepare a browser extension"));
}

pub(super) fn verification_tasks(approved: &str) -> BTreeMap<String, String> {
    TASK.captures_iter(approved)
        .filter(|row| testing_only(row[3].trim()))
        .map(|row| (row[2].to_owned(), row[3].trim().to_owned()))
        .collect()
}

fn completed(before: &str, after: &str) -> Result<usize> {
    let mut expected = BTreeMap::new();
    for row in TASK.captures_iter(before) {
        if expected
            .insert(row[2].to_owned(), row[3].trim().to_owned())
            .is_some()
        {
            return Err(INCOMPLETE);
        }
    }
    let count = expected.len();
    for row in TASK.captures_iter(after) {
        let approved = expected.remove(&row[2]).ok_or(INCOMPLETE)?;
        if approved != row[3].trim() || (&row[1] == " " && !testing_only(&approved)) {
            return Err(INCOMPLETE);
        }
    }
    if count == 0 || !expected.is_empty() {
        return Err(INCOMPLETE);
    }
    Ok(count)
}
