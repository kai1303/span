// Integration and graph views share the same revision and trusted checkout list.
// Keep source paths out of the graph, including paths embedded in Git remotes.
use super::{agents::Role, lesson_usage, signals, Run, Stage, View};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::Path;

pub(super) fn github_origin(remote: &str) -> Option<String> {
    let remote = remote.to_ascii_lowercase();
    let slug = [
        "https://github.com/",
        "git@github.com:",
        "ssh://git@github.com/",
    ]
    .iter()
    .find_map(|prefix| remote.strip_prefix(prefix))?;
    let slug = slug.strip_suffix('/').unwrap_or(slug);
    let slug = slug.strip_suffix(".git").unwrap_or(slug);
    let (owner, repo) = slug.split_once('/')?;
    let valid = |b: u8| b.is_ascii_alphanumeric() || b == b'-';
    if !(1..=39).contains(&owner.len())
        || owner.starts_with('-')
        || owner.ends_with('-')
        || !owner.bytes().all(valid)
        || !(1..=100).contains(&repo.len())
        || matches!(repo, "." | "..")
        || !repo.bytes().all(|b| valid(b) || matches!(b, b'.' | b'_'))
    {
        return None;
    }
    Some(slug.to_owned())
}

impl super::Board {
    pub(super) fn has_checkout(&self, slug: &str) -> bool {
        self.origins
            .iter()
            .any(|(path, origin)| origin == slug && Path::new(path).try_exists().unwrap_or(true))
    }

    pub(super) fn register_checkout(&mut self, run: &super::Run) {
        // Before successful verification the run holds a github: selector, never a path.
        if let Some(slug) = &run.github {
            if Path::new(&run.path).is_absolute()
                && self.repositories.len() < super::REPOSITORY_LIMIT
                && !self.repositories.contains(&run.path)
            {
                if let Some(profile) = self
                    .factory_profiles
                    .repositories
                    .remove(&format!("github:{slug}"))
                {
                    self.factory_profiles
                        .repositories
                        .entry(run.path.clone())
                        .or_insert(profile);
                }
                self.repositories.push(run.path.clone());
                self.origins.insert(run.path.clone(), slug.clone());
            }
        }
    }
}

fn checkout_id(path: &str) -> String {
    format!("{:x}", Sha256::digest(path.as_bytes()))[..24].to_owned()
}

impl View {
    pub(crate) fn checkout(&self, id: &str) -> Option<(String, Option<String>)> {
        let path = self
            .board
            .repositories
            .iter()
            .find(|p| checkout_id(p) == id)?;
        Some((path.clone(), self.board.origins.get(path).cloned()))
    }

    pub fn offer(&mut self, sources: Vec<crate::sync::github::Source>) {
        self.available = sources
            .into_iter()
            .map(|s| s.slug)
            .filter(|slug| !self.board.has_checkout(slug))
            .collect();
    }

    pub fn graph(mut self, items: &[Value]) -> Value {
        let visible = crate::domain::activity::reportable_tasks(items);
        self.board
            .runs
            .retain(|r| visible.contains(r.task.as_str()));
        let canceled: std::collections::BTreeSet<_> = items
            .iter()
            .filter(|r| r["status"] == "Canceled")
            .filter_map(|r| r["id"].as_str())
            .collect();
        let allowed = |id: &str| visible.contains(id) && !canceled.contains(id);
        self.board.lessons.retain(|s| allowed(&s.data.ticket));
        lesson_usage::collect(&mut self.board.lessons, &self.board.runs, items);
        self.repository_view(
            true,
            lesson_usage::project(&self.board.lessons, items, allowed),
        )
    }

    pub fn repositories(&self, graph: bool) -> Value {
        self.repository_view(graph, BTreeMap::new())
    }

    fn repository_view(&self, graph: bool, mut usage: BTreeMap<String, Value>) -> Value {
        let board = &self.board;
        let mut emitted = std::collections::BTreeSet::new();
        let list: Vec<_> = board
            .repositories
            .iter()
            .map(|path| {
                let github = board.origins.get(path);
                let name = Path::new(path)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Repository");
                let mut row = json!({
                    "id":checkout_id(path),
                    "name":name,"github":github
                });
                if graph {
                    let sessions: Vec<_> = board
                        .runs
                        .iter()
                        .filter(|r| {
                            &r.path == path
                                && r.github.as_ref() == github
                                && r.stage != Stage::Discarded
                        })
                        .map(graph_session)
                        .collect();
                    row["sessions"] = json!(sessions);
                    let lessons: Vec<_> = board
                        .lessons_for(path, github)
                        .filter(|l| emitted.insert(l.session.as_str()))
                        .map(|l| {
                            let mut lesson = json!(l);
                            if let Some(Value::Object(details)) = usage.remove(&l.session) {
                                lesson.as_object_mut().unwrap().extend(details);
                            }
                            lesson
                        })
                        .collect();
                    if !lessons.is_empty() {
                        row["lessons"] = json!(lessons);
                    }
                } else {
                    row["path"] = json!(path);
                }
                row
            })
            .collect();
        json!({"version":self.version,"repositories":list})
    }
}

// Project only structured evidence from the current candidate. A log, a test plan
// or a completed chat turn alone cannot establish a passing verdict.
fn graph_session(run: &Run) -> Value {
    let kit = run.spec_kit.as_ref();
    let plan = run
        .turns
        .iter()
        .find(|t| t.role == Role::Testing && t.test_plan && t.elapsed_ms.is_some())
        .map_or("", |t| t.output.as_str());
    let mut requirements = kit.map(|d| d.requirements(plan)).unwrap_or_default();
    let passed = signals::passed(run);
    for requirement in &mut requirements {
        if requirement["id"]
            .as_str()
            .is_some_and(|id| passed.contains(id))
        {
            requirement["passingTest"] = json!(true);
        }
    }
    let mut session = json!({
        "id":run.id, "task":run.task, "stage":run.stage,
        "approved":kit.and_then(|d| d.approved),
        "designVersion":kit.map(|d|d.design_version()),
        "requirements":requirements, "created":run.created,
        "repairReasons":run.repairs.iter().map(|r| signals::repair_reason(r.from,&r.feedback)).collect::<Vec<_>>(),
        "repairs":run.repairs.iter().map(|r| r.from).collect::<Vec<_>>(),
    });
    if run.patch.is_empty() {
        return session;
    }
    session["architecture"] = json!(signals::architecture(&run.patch));
    session["files"] = json!(run
        .patch
        .lines()
        .filter(|l| l.starts_with("diff --git "))
        .count());
    let cleared = matches!(
        run.stage,
        Stage::Review | Stage::Approving | Stage::Approved
    );
    let mut visits = run
        .turns
        .iter()
        .rev()
        .filter(|t| t.attempt == run.repairs.len() && !t.test_plan && !t.discussion);
    // A continuation can re-enter Testing on the same attempt after an earlier review.
    let latest = visits
        .find(|t| matches!(t.role, Role::Testing | Role::Review))
        .map(|t| t.role);
    if latest.is_some() || !run.checks.is_empty() {
        session["check"] = json!(run.check);
        session["checksPassed"] =
            json!(!run.checks.is_empty() && (cleared || latest == Some(Role::Review)));
    }
    if latest == Some(Role::Review) || kit.is_some_and(|k| !k.review.is_empty()) {
        session["review"] = json!(if cleared {
            "passed"
        } else if run.stage == Stage::Verifying {
            "running"
        } else {
            "incomplete"
        });
    }
    if run.stage == Stage::Approved && run.branch == format!("span/{}", run.id) {
        session["branch"] = json!(run.branch);
        if let Some(commit) = &run.commit {
            session["commit"] = json!(commit);
            session["deliveredAt"] = json!(run.delivered_at);
        }
    }
    session
}
