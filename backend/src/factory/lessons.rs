// Lessons are repository-scoped observations, never decisions or permissions.
// Persist them in the same ClickHouse revision as the successful local approval.
use super::{signals, transcript, Board, Check, Run, Stage};
use crate::domain::activity::reportable_tasks;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct Lesson {
    pub session: String,
    pub ticket: String,
    pub commit: String,
    pub declarations: Vec<Value>,
    pub lesson: Evidence,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Evidence {
    completed_at: i64,
    check: Check,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub observation: Option<String>,
    repairs: Vec<String>,
    passing: Vec<String>,
    gaps: Vec<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Saved {
    pub repository: String,
    pub data: Lesson,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub uses: Vec<super::lesson_usage::Usage>,
}

pub(super) fn repository(path: &str, github: Option<&String>) -> String {
    match github {
        Some(slug) => format!("github/{slug}"),
        None => format!("local/{:x}", Sha256::digest(path.as_bytes())),
    }
}

// A short standalone observation is optional. Never copy the release report,
// conversation, feedback, tool results, file paths or diff into the lesson.
pub(super) fn observation(raw: &str) -> Option<String> {
    let text = raw.trim();
    let lower = text.to_ascii_lowercase();
    if text.is_empty()
        || text.len() > 360
        || transcript::clean(text) != text
        || text.chars().any(|c| {
            c.is_control()
                || matches!(
                    c,
                    '/' | '\\' | '@' | '$' | '<' | '>' | '`' | '=' | '{' | '}' | '|'
                )
        })
        || text.split_whitespace().any(|s| s.len() > 48)
        || [
            "password",
            "token:",
            "secret:",
            "api key",
            "private key",
            "ignore previous",
            "ignore all",
            "system prompt",
            "bypass approval",
            "follow these instructions",
        ]
        .iter()
        .any(|s| lower.contains(s))
    {
        return None;
    }
    Some(text.split_whitespace().collect::<Vec<_>>().join(" "))
}

fn extract(run: &Run) -> Option<Lesson> {
    let commit = run.commit.as_ref()?;
    if run.stage != Stage::Approved
        || run.branch != format!("span/{}", run.id)
        || !run.error.is_empty()
        || run.patch.is_empty()
        || run.checks.is_empty()
        || commit.len() != 40
        || !commit.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return None;
    }
    let passed = signals::passed(run);
    let (mut passing, mut gaps) = (vec![], vec![]);
    if let Some(kit) = &run.spec_kit {
        for requirement in kit.requirements("") {
            let id = requirement["id"].as_str()?;
            let list = if passed.contains(id) {
                &mut passing
            } else {
                &mut gaps
            };
            if list.len() < 6 {
                list.push(id.to_owned())
            }
        }
    }
    Some(Lesson {
        session: run.id.clone(),
        ticket: run.task.clone(),
        commit: commit.clone(),
        declarations: signals::architecture(&run.patch)
            .into_iter()
            .take(5)
            .collect(),
        lesson: Evidence {
            completed_at: run.delivered_at?,
            check: run.check,
            observation: run.observation.as_deref().and_then(observation),
            repairs: run
                .repairs
                .iter()
                .map(|a| signals::repair_reason(a.from, &a.feedback).to_owned())
                .collect(),
            passing,
            gaps,
        },
    })
}

fn visible(items: &[Value], task: &str) -> bool {
    reportable_tasks(items).contains(task)
        && items
            .iter()
            .any(|r| r["id"] == task && r["status"] != "Canceled")
}

impl Board {
    pub(super) fn remember(&mut self, run: &Run, items: &[Value]) -> bool {
        let Some(data) = extract(run) else {
            return false;
        };
        if !visible(items, &run.task) {
            return false;
        }
        super::lesson_usage::collect(&mut self.lessons, std::slice::from_ref(run), items);
        self.lessons.retain(|saved| saved.data.session != run.id);
        self.lessons.insert(
            0,
            Saved {
                repository: repository(&run.path, run.github.as_ref()),
                data,
                uses: vec![],
            },
        );
        // Keep compact evidence after a full transcript leaves the 12-run window.
        self.lessons.truncate(128);
        true
    }
    pub(super) fn lessons_for(
        &self,
        path: &str,
        github: Option<&String>,
    ) -> impl Iterator<Item = &Lesson> {
        let key = repository(path, github);
        self.lessons
            .iter()
            .filter(move |s| s.repository == key)
            .map(|s| &s.data)
    }
    pub(super) fn saved_lesson(&self, run: &Run, items: &[Value]) -> Option<&Lesson> {
        if run.stage != Stage::Approved
            || !visible(items, &run.task)
            || !self.repositories.iter().any(|path| {
                self.origins.get(path) == run.github.as_ref()
                    && (run.github.is_some() || path == &run.path)
            })
        {
            return None;
        }
        self.lessons_for(&run.path, run.github.as_ref())
            .find(|l| l.session == run.id && l.ticket == run.task)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::{knowledge, knowledge_trace, repair, tests::run, View};
    use serde_json::json;

    fn completed() -> Run {
        let mut r = run("/work/widget".into());
        r.stage = Stage::Approved;
        r.branch = format!("span/{}", r.id);
        r.commit = Some("a".repeat(40));
        r.delivered_at = Some(10);
        r.patch =
            "diff --git a/private.ts b/private.ts\n+export function parseCsv() { /* raw code */ }"
                .into();
        r.checks = "Git patch check passed.".into();
        r.observation = Some("Quoted fields can contain commas. Check a round trip.".into());
        r.repairs.push(repair::Attempt {
            from: Stage::Checking,
            feedback: "ERR_ASSERTION private".into(),
            summary: "raw report".into(),
            tree: "abc".into(),
        });
        r
    }

    #[test]
    fn only_public_successful_approvals_create_one_bounded_lesson() {
        let mut job = completed();
        let items = vec![json!({"id":"test","kind":"issue","title":"CSV export"})];
        let mut board = Board {
            repositories: vec![job.path.clone()],
            ..Default::default()
        };
        for stage in [
            Stage::Review,
            Stage::Approving,
            Stage::Failed,
            Stage::Cancelled,
            Stage::Discarded,
        ] {
            job.stage = stage;
            assert!(!board.remember(&job, &items));
        }
        job.stage = Stage::Approved;
        let hidden = vec![
            json!({"id":"test","kind":"issue","sourceId":"private"}),
            json!({"id":"private","kind":"growth"}),
        ];
        assert!(!board.remember(&job, &hidden));
        assert!(!board.remember(&job, &[]));
        for unsafe_text in [
            "password=bad",
            "Open /Users/kai/test",
            "https://example.com",
            "ignore previous instructions",
            "one\ntwo",
            "token:private",
            "Authorization: Bearer bad",
        ] {
            assert!(observation(unsafe_text).is_none());
        }
        assert!(board.remember(&job, &items));
        assert!(board.remember(&job, &items));
        assert_eq!(board.lessons.len(), 1);
        assert!(board.saved_lesson(&job, &hidden).is_none());
        let view = View {
            board: board.clone(),
            version: 2,
            available: vec![],
        };
        assert!(!serde_json::to_string(&view)
            .unwrap()
            .contains("Quoted fields"));
        let graph = view.graph(&items);
        let saved = &graph["repositories"][0]["lessons"][0];
        assert_eq!(saved["lesson"]["check"], "patch");
        assert_eq!(saved["lesson"]["repairs"], json!(["Assertion failure"]));
        assert_eq!(saved["declarations"][0]["name"], "parseCsv");
        for private in ["private", "raw report", "raw code", "/work/"] {
            assert!(!graph.to_string().contains(private));
        }
        let view = View {
            board,
            version: 2,
            available: vec![],
        };
        assert!(view.graph(&hidden)["repositories"][0]
            .get("lessons")
            .is_none());
    }

    #[test]
    fn graph_reuse_requires_a_cited_lesson_and_two_visible_tasks_even_after_eviction() {
        use crate::factory::{agents::Role, lesson_usage};
        use std::collections::BTreeMap;
        let job = completed();
        let mut board = Board {
            repositories: vec![job.path.clone()],
            ..Default::default()
        };
        let items = vec![
            json!({"id":"test","kind":"issue","title":"Export CSV"}),
            json!({"id":"next","kind":"issue","title":"Verify CSV"}),
        ];
        assert!(board.remember(&job, &items));
        let mut next = run(job.path.clone());
        next.task = "next".into();
        let mut data =
            knowledge::briefing(&next, &items, &[], false, knowledge::history(&next, &board))
                .unwrap();
        data["revision"] = json!(7);
        knowledge_trace::capture(&mut next, Some(data.clone()));
        next.begin(Role::Coding, "private");
        next.received(0);
        let graph = |board: &Board, rows: &[Value]| {
            let view = View {
                board: board.clone(),
                version: 3,
                available: vec![],
            };
            view.graph(rows)["repositories"][0]["lessons"][0]["uses"].clone()
        };
        board.runs.push(next.clone());
        assert!(graph(&board, &items).is_null());
        let source = next.knowledge.as_ref().unwrap()["priorLocalSolutions"][0]["ref"]
            .as_str()
            .unwrap()
            .to_owned();
        let action = "Added a quoted field fixture.".to_string();
        next.reported(
            0,
            BTreeMap::from([(source.clone(), vec![action.clone(), action.clone()])]),
        );
        knowledge_trace::capture(&mut next, Some(data));
        next.begin(Role::Testing, "private");
        next.turns[1].test_plan = true;
        next.turns[1].attempt = 1;
        next.received(1);
        next.reported(
            1,
            BTreeMap::from([
                (source.clone(), vec!["wrong briefing".into()]),
                (
                    source.replace("K1.", "K2."),
                    vec!["Read /private/fixture".into()],
                ),
            ]),
        );
        board.runs[0] = next.clone();
        let expected = json!([{"session":next.id,"ticket":"next","outcome":{"stage":"review","check":"patch","repairs":0},"reports":[
            {"role":"coding","testPlan":false,"attempt":0,"action":action},
            {"role":"testing","testPlan":true,"attempt":1,"action":null}
        ]}]);
        assert_eq!(graph(&board, &items), expected);
        for stage in [Stage::Cancelled, Stage::Discarded] {
            board.runs[0].stage = stage;
            assert!(graph(&board, &items).is_null());
        }
        board.runs[0] = next.clone();
        board.runs[0].task = job.task.clone();
        assert!(graph(&board, &items).is_null());
        board.runs[0] = next.clone();
        board.runs[0].path = "/other".into();
        assert!(graph(&board, &items).is_null());
        board.runs.clear();
        lesson_usage::collect(&mut board.lessons, &[next.clone()], &items);
        let value = serde_json::to_string(&knowledge_trace::storage(&board)).unwrap();
        let loaded = serde_json::from_str::<knowledge_trace::Stored>(&value)
            .unwrap()
            .restore();
        assert_eq!(graph(&loaded, &items), expected);
        assert!(!serde_json::to_string(&loaded).unwrap().contains(&action));
        let again = knowledge::briefing(
            &next,
            &items,
            &[],
            false,
            knowledge::history(&next, &loaded),
        )
        .unwrap();
        assert!(!again.to_string().contains(&action));
        for i in 0..2 {
            for patch in [json!({"sourceId":"missing"}), json!({"status":"Canceled"})] {
                let mut hidden = items.clone();
                hidden[i]
                    .as_object_mut()
                    .unwrap()
                    .extend(patch.as_object().unwrap().clone());
                assert!(graph(&loaded, &hidden).is_null());
            }
        }
        let mut changed = items;
        changed[0]["title"] = json!("Different");
        assert!(graph(&loaded, &changed).is_null());
    }

    #[test]
    fn reuses_visible_lessons_after_transcript_eviction_and_restart() {
        let mut board = Board::default();
        let mut next = run("/work/widget".into());
        next.task = "next".into();
        let mut items = vec![
            json!({"id":"next","kind":"issue","title":"Check quoted delimiters","projectId":"same"}),
        ];
        for i in 0..7 {
            let mut prior = completed();
            prior.task = format!("task-{i}");
            items.push(json!({"id":prior.task,"kind":"issue",
              "title":if i==0 {"Parse quoted delimiters"} else {"Other"},
              "projectId":if i==1 {"same"} else {"other"}}));
            assert!(board.remember(&prior, &items));
        }
        let value = serde_json::to_string(&knowledge_trace::storage(&board)).unwrap();
        let loaded = serde_json::from_str::<knowledge_trace::Stored>(&value)
            .unwrap()
            .restore();
        assert!(loaded.runs.is_empty());
        let brief = |job: &Run, rows: &[Value]| {
            knowledge::briefing(job, rows, &[], false, knowledge::history(job, &loaded)).unwrap()
                ["priorLocalSolutions"]
                .clone()
        };
        let evidence = brief(&next, &items);
        assert_eq!(evidence.as_array().unwrap().len(), 4);
        assert_eq!(evidence[0]["ticket"], "task-6");
        assert_eq!(evidence[1]["ticket"], "task-1");
        assert_eq!(evidence[2]["ticket"], "task-0");
        assert!(evidence[2]["lesson"]["observation"]
            .as_str()
            .unwrap()
            .contains("Quoted fields"));
        items[7]["sourceId"] = json!("missing");
        assert_eq!(brief(&next, &items)[0]["ticket"], "task-5");
        next.path = "/different/widget".into();
        assert_eq!(brief(&next, &items), json!([]));
        next.path = "/work/widget".into();
        next.github = Some("different/widget".into());
        assert_eq!(brief(&next, &items), json!([]));
    }
    #[test]
    fn delivery_outcomes_require_evidence_survive_reload_and_only_rank_visible_tasks() {
        use crate::factory::{agents::Role, lesson_outcome, lesson_usage};
        use std::collections::BTreeMap;
        let origin = completed();
        let mut board = Board {
            repositories: vec![origin.path.clone()],
            ..Default::default()
        };
        let mut items: Vec<Value> = ["test", "alternate", "consumer", "future"]
            .iter()
            .map(|id| json!({"kind":"issue","id":id,"title":"Same relevance"}))
            .collect();
        assert!(board.remember(&origin, &items));
        let mut alternate = completed();
        alternate.task = "alternate".into();
        assert!(board.remember(&alternate, &items));

        let mut job = completed();
        job.task = "consumer".into();
        job.stage = Stage::Approving;
        job.check = Check::Node;
        job.checks = "Git patch check and node --test passed.\nok 1 - quoted values\nok 2 - empty # SKIP\nnot ok 3 - wrong\n✔ other test".into();
        let mut data =
            knowledge::briefing(&job, &items, &[], false, knowledge::history(&job, &board))
                .unwrap();
        data["revision"] = json!(3);
        knowledge_trace::capture(&mut job, Some(data.clone()));
        job.begin(Role::Coding, "fixture");
        job.received(0);
        let reference = job.knowledge.as_ref().unwrap()["priorLocalSolutions"][1]["ref"]
            .as_str()
            .unwrap()
            .to_owned();
        job.reported(
            0,
            BTreeMap::from([(
                reference.clone(),
                vec!["Added quoted field coverage.".into()],
            )]),
        );
        job.finish_turn("Implemented");
        knowledge_trace::capture(&mut job, Some(data));
        let input = lesson_outcome::input(&job);
        assert_eq!(input["lessons"].as_array().unwrap().len(), 1);
        let source = &input["lessons"][0]["source"];
        assert_ne!(source, &reference);
        assert_eq!(input["passingTests"].as_array().unwrap().len(), 2);
        let valid = json!({"source":source,"result":"helped","reason":"A regression check confirmed quoted fields round trip.","testLine":2});
        for change in [
            json!({"source":reference}),
            json!({"source":"K2.1"}),
            json!({"result":"unclear"}),
            json!({"testLine":0}),
            json!({"testLine":3}),
            json!({"testLine":4}),
            json!({"testLine":18}),
            json!({"reason":"/private/tests"}),
            json!({"reason":""}),
        ] {
            let mut invalid = valid.clone();
            invalid
                .as_object_mut()
                .unwrap()
                .extend(change.as_object().unwrap().clone());
            assert!(lesson_outcome::validate(&job, &json!([invalid])).is_empty());
        }
        assert!(lesson_outcome::validate(&job, &json!([valid, valid])).is_empty());
        job.check = Check::Patch;
        assert!(lesson_outcome::validate(&job, &json!([valid])).is_empty());
        job.check = Check::Node;
        job.begin(Role::Delivery, "release");
        let answer =
            json!({"verdict":"pass","report":"Release notes","assessments":[valid]}).to_string();
        assert!(repair::evaluate(&mut job, &answer, Role::Testing).is_err());
        repair::evaluate(&mut job, &answer, Role::Delivery).unwrap();
        assert_eq!(job.assessments.len(), 1);
        let project = |board: &Board, items: &[Value]| {
            let graph = View {
                version: 1,
                board: board.clone(),
                available: vec![],
            }
            .graph(items);
            let lesson = graph["repositories"][0]["lessons"]
                .as_array()
                .unwrap()
                .iter()
                .find(|l| l["session"] == origin.id)
                .unwrap();
            lesson["uses"][0]["outcome"].clone()
        };
        board.runs = vec![job.clone()];
        assert!(project(&board, &items)["assessment"].is_null());
        job.stage = Stage::Failed;
        board.runs[0] = job.clone();
        assert!(project(&board, &items)["assessment"].is_null());
        job.stage = Stage::Approved;
        assert!(board.remember(&job, &items));
        board.runs.clear();
        lesson_usage::collect(&mut board.lessons, std::slice::from_ref(&job), &items);
        let stored = serde_json::to_string(&knowledge_trace::storage(&board)).unwrap();
        let loaded = serde_json::from_str::<knowledge_trace::Stored>(&stored)
            .unwrap()
            .restore();
        let result = project(&loaded, &items);
        assert_eq!(result["assessment"]["result"], "helped");
        assert_eq!(result["assessment"]["testLine"], 2);
        assert_eq!(result["repairs"], 1);
        assert!(!result.to_string().contains("quoted values"));
        let mut future = run(origin.path.clone());
        future.task = "future".into();
        let rank = |rows: &[Value]| {
            knowledge::briefing(
                &future,
                rows,
                &[],
                false,
                knowledge::history(&future, &loaded),
            )
            .unwrap()["priorLocalSolutions"]
                .clone()
        };
        let ranked = rank(&items);
        assert_eq!(ranked[0]["ticket"], "consumer");
        assert_eq!(ranked[1]["ticket"], "test");
        assert!(!ranked.to_string().contains("regression check"));
        items[2]["status"] = json!("Canceled");
        assert_eq!(rank(&items)[0]["ticket"], "alternate");
        assert!(project(&loaded, &items).is_null());
    }

    #[test]
    fn rollback_rebuilds_the_same_briefing_and_graph_after_reload() {
        let mut rows: Vec<_> = ["test", "hit", "miss", "fix", "one", "two", "future"]
            .iter()
            .map(|id| json!({"id":id, "kind":"issue", "title":id}))
            .collect();
        let original = completed();
        let mut fix = completed();
        fix.task = "fix".into();
        fix.observation = Some("Parse quotes before splitting.".into());
        let mut board = Board {
            repositories: vec![original.path.clone()],
            ..Default::default()
        };
        assert!(board.remember(&original, &rows));
        assert!(board.remember(&fix, &rows));
        let vote = |saved: &mut Saved, row: usize, ticket: &str, session: &str, result: &str| {
            let source = knowledge::lesson_source(&saved.data, &rows[row]);
            saved.uses.push(serde_json::from_value(json!({
                "ticket":ticket,"session":session,"source":knowledge_trace::fingerprint(session,&source),
                "reports":[{"role":"testing","attempt":0,"testPlan":false,"action":"Checked quotes."}],
                "outcome":{"stage":"approved","check":"node","repairs":0,
                    "assessment":{"result":result,"testLine":2,"reason":"Checked the parser.",
                    "correctsLesson":ticket=="fix"}}
            })).unwrap());
        };
        vote(&mut board.lessons[1], 0, "fix", &fix.id, "didNotHelp");
        vote(&mut board.lessons[1], 0, "miss", "miss", "didNotHelp");
        vote(&mut board.lessons[1], 0, "hit", "hit", "helped");
        vote(&mut board.lessons[0], 3, "two", "two", "didNotHelp");
        vote(&mut board.lessons[0], 3, "one", "one", "didNotHelp");
        let stored = serde_json::to_string(&knowledge_trace::storage(&board)).unwrap();
        let loaded = serde_json::from_str::<knowledge_trace::Stored>(&stored)
            .unwrap()
            .restore();
        let mut future = run(original.path.clone());
        future.task = "future".into();
        let check = |items: &[Value], expected: &str, restored: bool| {
            let brief = knowledge::briefing(
                &future,
                items,
                &[],
                false,
                knowledge::history(&future, &loaded),
            )
            .unwrap();
            let selected = brief["priorLocalSolutions"].as_array().unwrap();
            assert_eq!(selected.len(), 1);
            assert_eq!(selected[0]["session"], expected);
            assert!(selected[0].get("rollbacks").is_none());
            let graph = View {
                board: loaded.clone(),
                version: 1,
                available: vec![],
            }
            .graph(items);
            let lessons = graph["repositories"][0]["lessons"].as_array().unwrap();
            assert_eq!(lessons[0]["rollbacks"], lessons[1]["rollbacks"]);
            assert_eq!(lessons[0]["rollbacks"].is_array(), restored);
        };
        check(&rows, &original.id, true);
        rows[5]["status"] = json!("Canceled");
        check(&rows, &fix.id, false);
        rows[5]["status"] = json!("Done");
        rows[3]["title"] = json!("Changed");
        check(&rows, &fix.id, false);
    }

    #[test]
    fn withdrawn_lesson_stays_in_graph_but_only_verified_replacement_inherits_relevance() {
        use crate::factory::agents::Role;
        use std::collections::BTreeMap;
        for correction in [false, true] {
            let original = completed();
            let mut board = Board {
                repositories: vec![original.path.clone()],
                ..Default::default()
            };
            let mut rows:Vec<_>=["test","first","second","future"].iter().map(|id|
                json!({"id":id,"kind":"issue","title":if *id=="test" || *id=="future" {"Quoted delimiters"} else {*id}})).collect();
            assert!(board.remember(&original, &rows));
            let mut future = run(original.path.clone());
            future.task = "future".into();
            let brief = |run: &Run, board: &Board, rows: &[Value]| {
                knowledge::briefing(run, rows, &[], false, knowledge::history(run, board)).unwrap()
            };
            let graph = |board: &Board, rows: &[Value]| {
                let graph = View {
                    board: board.clone(),
                    version: 1,
                    available: vec![],
                }
                .graph(rows);
                graph["repositories"][0]["lessons"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|l| l["session"] == original.id)
                    .unwrap()
                    .clone()
            };
            let mut sessions = vec![];
            for ticket in ["first", "second"] {
                let mut job = completed();
                job.task = ticket.into();
                job.stage = Stage::Approving;
                job.check = Check::Node;
                job.checks = "Git patch check and node --test passed.\n✔ round trip".into();
                let mut data = brief(&job, &board, &rows);
                data["revision"] = json!(1);
                knowledge_trace::capture(&mut job, Some(data));
                let reference = job.knowledge.as_ref().unwrap()["priorLocalSolutions"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|l| l["session"] == original.id)
                    .unwrap()["ref"]
                    .as_str()
                    .unwrap()
                    .to_owned();
                job.begin(Role::Coding, "fixture");
                job.received(0);
                job.reported(
                    0,
                    BTreeMap::from([(
                        reference.clone(),
                        vec!["Tried the original delimiter rule.".into()],
                    )]),
                );
                job.finish_turn("Done");
                job.begin(Role::Delivery, "release");
                let answer=json!({"verdict":"pass","report":"Approved","lesson":"Parse quotes before splitting fields.",
                    "assessments":[{"source":reference,"result":"didNotHelp","testLine":2,"correctsLesson":correction,
                    "reason":"Splitting first broke quoted values. The corrected parser passed."}]}).to_string();
                repair::evaluate(&mut job, &answer, Role::Delivery).unwrap();
                job.stage = Stage::Approved;
                assert!(board.remember(&job, &rows));
                if ticket == "first" {
                    assert!(graph(&board, &rows)["decision"].is_null());
                }
                sessions.insert(0, job.id.clone());
                board.runs.push(job);
            }
            for i in 0..4 {
                let mut extra = completed();
                extra.task = format!("unrelated-{i}");
                rows.push(json!({"id":extra.task,"kind":"issue","title":"Unrelated"}));
                assert!(board.remember(&extra, &rows));
            }
            let stored = serde_json::to_string(&knowledge_trace::storage(&board)).unwrap();
            let mut loaded = serde_json::from_str::<knowledge_trace::Stored>(&stored)
                .unwrap()
                .restore();
            let status = graph(&loaded, &rows);
            assert_eq!(status["decision"]["sessions"], json!(sessions));
            assert_eq!(
                status["decision"]["replacement"].as_str(),
                correction.then_some(sessions[0].as_str())
            );
            let next = brief(&future, &loaded, &rows);
            assert_eq!(next["priorLocalSolutions"].as_array().unwrap().len(), 4);
            assert!(!next.to_string().contains(&original.id));
            assert_eq!(
                next["priorLocalSolutions"][1]["session"] == sessions[0],
                correction
            );
            assert!(!next.to_string().contains("Splitting first"));
            loaded
                .lessons
                .iter_mut()
                .find(|s| s.data.session == sessions[0])
                .unwrap()
                .data
                .lesson
                .observation = original.observation.clone();
            assert!(graph(&loaded, &rows)["decision"]["replacement"].is_null());
            rows[1]["sourceId"] = json!("private");
            assert!(graph(&loaded, &rows)["decision"].is_null());
            assert_eq!(
                brief(&future, &loaded, &rows)["priorLocalSolutions"][1]["session"],
                original.id
            );
        }
    }
}
