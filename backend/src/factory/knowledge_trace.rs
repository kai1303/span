// A read is tied to one worker job. Only its source fingerprints, turn indexes
// and explicit agent reports survive. Never replay a changed or hidden source.
use super::{knowledge, lesson_policy, lessons, transcript, Board, Run, Stage, View};
use crate::{model::Outcome, store::Role, store::Store, sync::ai::Service};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

type Actions = BTreeMap<String, Vec<String>>;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct Read {
    at: i64,
    revision: Option<u64>,
    sources: Vec<String>,
    turns: BTreeMap<usize, Actions>,
}

// Only validated suggestions cross the human approval pause. They remain private
// until the existing delivery and source checks permit a repository lesson.
#[derive(Serialize, Deserialize)]
struct Reviewed {
    tree: String,
    observation: Option<String>,
    assessments: BTreeMap<String, super::lesson_outcome::Assessment>,
}

// Keep the private audit out of normal board responses, SSE, agent tools and graph exports.
#[derive(Default, Deserialize)]
pub(super) struct Stored {
    #[serde(default)]
    remote_jobs: BTreeMap<String, super::remote::Lease>,
    #[serde(default)]
    metric_history: Vec<super::metrics::Snapshot>,
    #[serde(flatten)]
    board: Board,
    #[serde(default)]
    traces: BTreeMap<String, Vec<Read>>,
    #[serde(default)]
    recording_plans: BTreeMap<String, super::browser::Replay>,
    #[serde(default)]
    reviewed: BTreeMap<String, Reviewed>,
    #[serde(default)]
    lessons: Vec<super::lessons::Saved>,
}
impl Stored {
    pub(super) fn restore(mut self) -> Board {
        for run in &mut self.board.runs {
            run.remote_job = self.remote_jobs.remove(&run.id);
            if let Some(saved) = self.reviewed.remove(&run.id).filter(|r| r.tree == run.tree) {
                run.observation = saved.observation;
                run.assessments = saved.assessments;
            }
            run.reads = self.traces.remove(&run.id).unwrap_or_default();
            run.recording_plan = self.recording_plans.remove(&run.id);
        }
        self.board.metric_history = self.metric_history;
        self.board.lessons = self.lessons;
        self.board
    }
}

#[derive(Serialize)]
pub(super) struct Storage<'a> {
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    remote_jobs: BTreeMap<&'a str, &'a super::remote::Lease>,
    metric_history: &'a [super::metrics::Snapshot],
    #[serde(flatten)]
    board: &'a Board,
    lessons: &'a [super::lessons::Saved],
    traces: BTreeMap<&'a str, &'a [Read]>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    recording_plans: BTreeMap<&'a str, &'a super::browser::Replay>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    reviewed: BTreeMap<&'a str, Reviewed>,
}
pub(super) fn storage(board: &Board) -> Storage<'_> {
    let traces = board
        .runs
        .iter()
        .filter(|r| !r.reads.is_empty())
        .map(|r| (r.id.as_str(), r.reads.as_slice()))
        .collect();
    let reviewed = board
        .runs
        .iter()
        .filter(|r| {
            matches!(r.stage, Stage::Review | Stage::Approving)
                && !r.tree.is_empty()
                && (r.observation.is_some() || !r.assessments.is_empty())
        })
        .map(|r| {
            (
                r.id.as_str(),
                Reviewed {
                    tree: r.tree.clone(),
                    observation: r.observation.clone(),
                    assessments: r.assessments.clone(),
                },
            )
        })
        .collect();
    Storage {
        remote_jobs: board
            .runs
            .iter()
            .filter_map(|r| Some((r.id.as_str(), r.remote_job.as_ref()?)))
            .collect(),
        metric_history: &board.metric_history,
        recording_plans: board
            .runs
            .iter()
            .filter_map(|r| r.recording_plan.as_ref().map(|p| (r.id.as_str(), p)))
            .collect(),
        reviewed,
        board,
        traces,
        lessons: &board.lessons,
    }
}

const GROUPS: [&str; 4] = ["records", "links", "priorLocalSolutions", "repairPatterns"];

pub(super) fn fingerprint(run: &str, source: &Value) -> String {
    format!("{:x}", Sha256::digest(format!("{run}\n{source}")))
}

pub(super) fn capture(run: &mut Run, mut data: Option<Value>) {
    let mut sources = vec![];
    if let Some(value) = &mut data {
        for group in GROUPS {
            for item in value[group].as_array_mut().into_iter().flatten() {
                sources.push(fingerprint(&run.id, item));
                item["ref"] = json!(format!("K{}.{}", run.reads.len() + 1, sources.len()));
            }
        }
        if value.to_string().len() > 16 * 1024 {
            sources.clear();
            data = None;
        }
    }
    run.reads.push(Read {
        at: chrono::Utc::now().timestamp_millis(),
        revision: data.as_ref().and_then(|d| d["revision"].as_u64()),
        sources,
        turns: BTreeMap::new(),
    });
    run.knowledge = data;
}

impl Run {
    pub(super) fn received(&mut self, index: usize) {
        if let Some(read) = self.reads.last_mut().filter(|r| r.revision.is_some()) {
            read.turns.entry(index).or_default();
        }
    }
    pub(super) fn reported(&mut self, index: usize, reports: Actions) {
        if let Some(uses) = self.reads.last_mut().and_then(|r| r.turns.get_mut(&index)) {
            // One Intake turn can span several read-only skill sessions.
            for (source, actions) in reports {
                let saved = uses.entry(source).or_default();
                for action in actions {
                    if saved.len() < 8 && !saved.contains(&action) {
                        saved.push(action);
                    }
                }
            }
        }
    }

    // References are local to a briefing. An empty recipient record is never a use.
    pub(super) fn cited_sources(&self) -> BTreeMap<&str, Vec<(&transcript::Turn, &str)>> {
        let mut cited = BTreeMap::<_, Vec<_>>::new();
        for (i, read) in self.reads.iter().enumerate() {
            for (index, reports) in &read.turns {
                let Some(turn) = self.turns.get(*index) else {
                    continue;
                };
                for (j, hash) in read.sources.iter().enumerate() {
                    if let Some(actions) = reports.get(&format!("K{}.{}", i + 1, j + 1)) {
                        for action in actions {
                            cited
                                .entry(hash.as_str())
                                .or_default()
                                .push((turn, action.as_str()));
                        }
                    }
                }
            }
        }
        cited
    }

    fn details(&self, current: Option<Value>, board: &Board, items: &[Value]) -> Value {
        let outcomes = super::lesson_usage::for_run(&board.lessons, self);
        let mut visible = BTreeMap::new();
        if let Some(data) = current {
            for group in GROUPS {
                for item in data[group].as_array().into_iter().flatten() {
                    visible.insert(fingerprint(&self.id, item), item.clone());
                }
            }
        }
        // Historical citations remain inspectable when a lesson is withdrawn.
        // Rebuild only matching sources, never add them back to a worker prompt.
        let mut decisions = BTreeMap::new();
        let mut saved_lesson = board.saved_lesson(self, items).map(|l| json!(l));
        if !outcomes.is_empty() || saved_lesson.is_some() {
            let allowed = crate::domain::activity::reportable_tasks(items);
            let tasks: BTreeMap<_, _> = items
                .iter()
                .filter(|r| r["status"] != "Canceled")
                .filter_map(|r| Some((r["id"].as_str()?, r)))
                .filter(|(id, _)| allowed.contains(id))
                .collect();
            let mut reviews = lesson_policy::saved_reviews(&board.lessons, &tasks);
            let repo = lessons::repository(&self.path, self.github.as_ref());
            for saved in board
                .lessons
                .iter()
                .filter(|s| s.repository == repo && !s.uses.is_empty())
            {
                let Some(task) = tasks.get(saved.data.ticket.as_str()) else {
                    continue;
                };
                let source = knowledge::lesson_source(&saved.data, task);
                let hash = fingerprint(&self.id, &source);
                if saved.data.session != self.id && !outcomes.contains_key(hash.as_str()) {
                    continue;
                }
                let Some(review) = reviews.remove(&saved.data.session).filter(|r| r.changed())
                else {
                    continue;
                };
                if saved.data.session == self.id {
                    if let Some(lesson) = &mut saved_lesson {
                        lesson
                            .as_object_mut()
                            .unwrap()
                            .extend(json!(review).as_object().unwrap().clone());
                    }
                } else if tasks.contains_key(self.task.as_str()) {
                    decisions.insert(hash.clone(), review);
                    visible.insert(hash, source);
                }
            }
        }
        let mut reads = Vec::with_capacity(self.reads.len());
        for (i, read) in self.reads.iter().enumerate() {
            let mut sources = vec![];
            for (j, hash) in read.sources.iter().enumerate() {
                let Some(item) = visible.get(hash) else {
                    continue;
                };
                let key = format!("K{}.{}", i + 1, j + 1);
                let mut uses = vec![];
                for (turn, reports) in &read.turns {
                    if let Some(actions) = reports.get(&key) {
                        for action in actions {
                            uses.push(json!({"turn":turn,"action":action}));
                        }
                    }
                }
                let mut entry = json!({"source":item,"uses":uses});
                if let Some(decision) = decisions.get(hash) {
                    entry["source"]
                        .as_object_mut()
                        .unwrap()
                        .extend(json!(decision).as_object().unwrap().clone());
                }
                if !uses.is_empty() {
                    if let Some(result) = outcomes.get(hash.as_str()) {
                        entry["outcome"] = json!(result);
                    }
                }
                sources.push(entry);
            }
            reads.push(json!({
                "at":read.at,"revision":read.revision,
                "turns":read.turns.keys().collect::<Vec<_>>(),
                "unavailable":read.sources.len()-sources.len(),"sources":sources
            }));
        }
        let mut details = json!({"reads":reads});
        if let Some(lesson) = saved_lesson {
            details["savedLesson"] = lesson;
        }
        details
    }
}

impl View {
    pub async fn knowledge_details(
        &self,
        id: &str,
        items: &[Value],
        store: &Store,
        ai: &Service,
    ) -> Outcome<Value> {
        let run = self
            .board
            .runs
            .iter()
            .find(|r| r.id == id && r.stage != Stage::Discarded)
            .ok_or_else(super::missing)?;
        let details = |current| run.details(current, &self.board, items);
        if run.reads.iter().all(|r| r.sources.is_empty()) {
            return Ok(details(None));
        }
        let claims = ai.approved(store).await?;
        let data = knowledge::briefing(
            run,
            items,
            claims.as_array().map(Vec::as_slice).unwrap_or_default(),
            store.role == Role::Contributor,
            knowledge::history(run, &self.board),
        );
        Ok(details(data))
    }
}

#[derive(Default)]
pub(super) struct Reports {
    refs: Vec<String>,
    pub actions: Actions,
}
impl Reports {
    pub(super) fn new(run: &Run) -> Self {
        let refs = run
            .knowledge
            .iter()
            .flat_map(|data| {
                GROUPS
                    .iter()
                    .flat_map(|group| data[group].as_array().into_iter().flatten())
            })
            .filter_map(|v| v["ref"].as_str().map(str::to_owned))
            .collect();
        Self {
            refs,
            ..Default::default()
        }
    }
    pub(super) fn record(&mut self, args: &Value) -> Result<Value, &'static str> {
        let source = args["source"].as_str().unwrap_or("");
        let action = args["action"].as_str().unwrap_or("").trim();
        if !self.refs.iter().any(|s| s == source) {
            return Err("Choose a source ref from the current knowledge briefing.");
        }
        if args.as_object().is_none_or(|a| a.len() != 2)
            || action.is_empty()
            || action.len() > 480
            || action.contains(['\r', '\n'])
            || transcript::clean(action) != action
        {
            return Err("Give one short, non-sensitive action for this source.");
        }
        let actions = self.actions.entry(source.to_owned()).or_default();
        if !actions.iter().any(|s| s == action) {
            if actions.len() >= 8 {
                return Err("This turn already reported eight actions for this source.");
            }
            actions.push(action.to_owned());
        }
        Ok(json!({"recorded":true}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::{
        agents::{Profile, Role},
        tests::run,
        tools::Tools,
    };

    #[tokio::test]
    async fn scoped_reports_survive_reload_without_replaying_new_or_private_content() {
        let mut run = run("/example".into());
        let old = json!({"revision":5, "records":[{"id":"a","title":"Mask input"}],
            "links":[{"claim":"l","from":"A","relation":"needs","to":"B"}],
            "priorLocalSolutions":[{"session":"s","ticket":"t","title":"Sample change"}],
            "repairPatterns":[{"finding":"Compatibility","count":3}]});
        capture(&mut run, Some(old.clone()));
        run.begin(Role::Coding, "Implement");
        run.begin(Role::Testing, "Test");
        run.received(0);
        run.received(1);
        let mut tools = Tools::new(
            &run,
            Role::Testing,
            &Profile::default(),
            std::path::Path::new("."),
        );
        let report = |source: &str, action: &str| json!({"tool":"record_knowledge_use","arguments":{"source":source,"action":action}});
        for bad in [
            report("K2.1", "Wrong read"),
            report("K1.5", "Unknown"),
            report("K1.1", "token=secret"),
            report("K1.1", ""),
        ] {
            assert_eq!(tools.call(&bad).await.unwrap().0["success"], false);
        }
        let (result, event) = tools
            .call(&report("K1.1", "T001 checked log redaction"))
            .await
            .unwrap();
        assert_eq!(result["success"], true);
        assert!(!event.to_string().contains("redaction"));
        assert!(tools.decision.is_none());
        for _ in 0..2 {
            tools
                .call(&report("K1.1", "T002 verified redaction of errors"))
                .await
                .unwrap();
        }
        run.reported(1, tools.reports.actions.clone());
        tools.read_only(None);
        assert!(tools.begin(&report("K1.1", "Follow-up")).is_err());
        capture(&mut run, None);
        let board = Board {
            runs: vec![run],
            ..Default::default()
        };
        let public = serde_json::to_string(&board).unwrap();
        assert!(!public.contains("redaction"));
        assert!(serde_json::from_str::<Stored>(&public)
            .unwrap()
            .restore()
            .runs[0]
            .reads
            .is_empty());
        let private = serde_json::to_string(&storage(&board)).unwrap();
        assert!(!private.contains("Mask input"));
        let loaded = serde_json::from_str::<Stored>(&private).unwrap().restore();
        let job = &loaded.runs[0];
        let details = job.details(Some(old.clone()), &loaded, &[]);
        let read = &details["reads"][0];
        assert_eq!(read["turns"], json!([0, 1]));
        assert_eq!(read["sources"].as_array().unwrap().len(), 4);
        assert_eq!(read["sources"][0]["uses"][0]["turn"], 1);
        assert!(read.to_string().contains("redaction"));
        assert_eq!(read["sources"][0]["uses"].as_array().unwrap().len(), 2);
        assert!(details["reads"][1]["revision"].is_null());
        let mut changed = old;
        changed["records"][0]["title"] = json!("New content");
        let current = job.details(Some(changed), &loaded, &[]);
        assert_eq!(current["reads"][0]["unavailable"], 1);
        assert!(!current.to_string().contains("redaction"));
        assert!(!current.to_string().contains("New content"));
        assert_eq!(
            job.details(None, &loaded, &[])["reads"][0]["unavailable"],
            4
        );
    }
}
