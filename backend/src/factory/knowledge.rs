// Read from the bound role's current graph. No client-supplied evidence and no
// historical chat, full document, source, patch or check text enters a briefing.
use super::{lesson_policy, signals, transcript, Board, Run, Stage};
use crate::{
    domain::activity::reportable_records,
    model::Space,
    store::{Role, Store},
    sync::ai::Service,
};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use tokio::time::{timeout, Duration};

fn field<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}
fn label(s: &str) -> String {
    transcript::clean(s)
        .split_whitespace()
        .filter(|s| !s.contains("://") && !s.starts_with('/'))
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(140)
        .collect()
}

pub(super) struct Prior {
    task: String,
    id: String,
    approved: bool,
    commit: Option<String>,
    changes: Vec<Value>,
    lesson: Option<super::lessons::Evidence>,
    ratings: Vec<lesson_policy::Rating>,
    reasons: Vec<&'static str>,
}

impl From<&super::lessons::Lesson> for Prior {
    fn from(l: &super::lessons::Lesson) -> Self {
        Self {
            task: l.ticket.clone(),
            id: l.session.clone(),
            approved: true,
            commit: Some(l.commit.clone()),
            changes: l.declarations.clone(),
            lesson: Some(l.lesson.clone()),
            ratings: vec![],
            reasons: vec![],
        }
    }
}

impl Prior {
    fn source(&self, title: String) -> Value {
        let mut value = json!({
            "session":self.id,"ticket":self.task,"title":title,
            "declarations":self.changes,"commit":self.commit
        });
        if let Some(lesson) = &self.lesson {
            value["lesson"] = json!(lesson);
        }
        value
    }
}

// Rebuild the exact source the agent received, independent of today's top four.
pub(super) fn lesson_source(lesson: &super::lessons::Lesson, task: &Value) -> Value {
    Prior::from(lesson).source(label(field(task, "title")))
}

pub(super) fn history(run: &Run, board: &Board) -> Vec<Prior> {
    let key = super::lessons::repository(&run.path, run.github.as_ref());
    let mut history: Vec<_> = board
        .lessons
        .iter()
        .filter(|l| l.repository == key && l.data.session != run.id)
        .map(|l| Prior {
            ratings: lesson_policy::ratings(l, &board.lessons),
            ..Prior::from(&l.data)
        })
        .collect();
    // Earlier approvals can predate lessons. Keep their evidence and count
    // feedback from the live history only once per attempt.
    let saved: BTreeSet<_> = history.iter().map(|s| s.id.clone()).collect();
    history.extend(
        board
            .runs
            .iter()
            .filter(|r| {
                r.id != run.id
                    && r.stage != Stage::Discarded
                    && r.github == run.github
                    && (r.path == run.path
                        || (run.github.is_some()
                            && board.origins.get(&r.path) == run.github.as_ref()))
            })
            .map(|r| Prior {
                task: r.task.clone(),
                id: r.id.clone(),
                approved: r.stage == Stage::Approved && !saved.contains(&r.id),
                lesson: None,
                ratings: vec![],
                commit: r.commit.clone(),
                changes: if r.stage == Stage::Approved && !saved.contains(&r.id) {
                    signals::architecture(&r.patch)
                        .into_iter()
                        .take(5)
                        .collect()
                } else {
                    vec![]
                },
                reasons: r
                    .repairs
                    .iter()
                    .map(|a| signals::repair_reason(a.from, &a.feedback))
                    .collect(),
            }),
    );
    history
}

fn terms(title: &str) -> BTreeSet<String> {
    title
        .split(|c: char| !c.is_alphanumeric())
        .filter(|term| term.chars().count() >= 3)
        .map(str::to_lowercase)
        .filter(|word| {
            !matches!(
                word.as_str(),
                "and" | "the" | "for" | "with" | "add" | "fix" | "from" | "update"
            )
        })
        .take(32)
        .collect()
}

pub(super) fn briefing(
    run: &Run,
    items: &[Value],
    claims: &[Value],
    contributor: bool,
    prior: Vec<Prior>,
) -> Option<Value> {
    let visible = reportable_records(
        items,
        &[
            "issue",
            "project",
            "service",
            "deployment",
            "incident",
            "decision",
            "document",
            "risk",
        ],
    );
    let records: Vec<_> = items
        .iter()
        .filter(|r| visible.contains(field(r, "id")) && r["status"] != "Canceled")
        .map(|r| {
            // Project graph fields only, without cloning potentially large bodies.
            let mut row = json!({});
            for key in [
                "id",
                "kind",
                "title",
                "status",
                "projectId",
                "sourceId",
                "service",
                "incident",
                "deployment",
                "rationale",
                "owner",
                "objectiveId",
            ] {
                if let Some(value) = r.get(key) {
                    row[key] = value.clone();
                }
            }
            row
        })
        .collect();
    let rows: BTreeMap<_, _> = records.iter().map(|r| (field(r, "id"), r)).collect();
    let ticket = rows
        .get(run.task.as_str())
        .filter(|r| r["kind"] == "issue")?;
    let mut roots = BTreeSet::from([run.task.as_str()]);
    for key in ["projectId", "sourceId"] {
        let id = field(ticket, key);
        if rows.contains_key(id) {
            roots.insert(id);
        }
    }
    let mut services = BTreeSet::new();
    let repo_id = run
        .github
        .as_ref()
        .map(|slug| format!("concept:{}", json!(["repository", slug])));
    if let Some(id) = &repo_id {
        roots.insert(id);
    }
    for (&id, r) in &rows {
        if r["kind"] == "service"
            && (roots.contains(id)
                || run.github.as_ref().is_some_and(|slug| {
                    super::repositories::github_origin(field(&r["service"], "repository")).as_ref()
                        == Some(slug)
                }))
        {
            services.insert(id);
            roots.insert(id);
        }
    }
    let mut related: Vec<_> = records
        .iter()
        .filter(|r| {
            let id = field(r, "id");
            let direct = roots.contains(id) || roots.contains(field(r, "sourceId"));
            match field(r, "kind") {
                "project" | "service" => roots.contains(id),
                "decision" | "risk" => direct || roots.contains(field(r, "projectId")),
                "document" | "issue" => direct && id != run.task,
                "incident" | "deployment" => {
                    direct || services.contains(field(&r[field(r, "kind")], "serviceId"))
                }
                _ => false,
            }
        })
        .collect();
    related.sort_by_key(|r| {
        let kind = field(r, "kind");
        let priority = match kind {
            "decision" => 0,
            "service" => 1,
            "incident" => 2,
            "risk" => 3,
            "deployment" => 5,
            _ => 4,
        };
        (
            priority,
            std::cmp::Reverse(r[kind]["at"].as_i64().unwrap_or(0)),
        )
    });
    let mut counts = BTreeMap::new();
    let mut context = vec![];
    for r in related {
        let kind = field(r, "kind");
        let count = counts.entry(kind).or_insert(0);
        if *count >= 3 {
            continue;
        }
        *count += 1;
        let id = field(r, "id");
        roots.insert(id);
        let mut fact =
            json!({"id":id,"kind":kind,"title":label(field(r,"title")),"status":r["status"]});
        if kind == "decision" {
            fact["rationale"] = json!(label(field(r, "rationale")));
        }
        if kind == "service" {
            fact["dependencies"] = json!(r["service"]["dependencies"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|id| rows.get(id.as_str()?).filter(|v| v["kind"] == "service"))
                .take(5)
                .map(|dep| label(field(dep, "title")))
                .collect::<Vec<_>>());
        }
        if matches!(kind, "deployment" | "incident") {
            for key in ["environment", "at", "severity", "outcome", "resolvedAt"] {
                if let Some(v) = r[kind].get(key) {
                    fact[key] = v.clone();
                }
            }
            let revision = field(&r[kind], "revision");
            if revision.len() == 40 && revision.bytes().all(|b| b.is_ascii_hexdigit()) {
                fact["revision"] = json!(revision);
            }
            for key in ["serviceId", "causedBy", "fixes"] {
                let target = field(&r[kind], key);
                if rows.contains_key(target) {
                    fact[key] = json!(target);
                }
            }
        }
        context.push(fact);
    }
    let links: Vec<_> = crate::mcp::reviewed_links(&records, claims, contributor, &roots)
        .into_iter()
        .map(|[id, from, relation, to]| {
            json!({"claim":id,"from":label(&from),"relation":label(&relation),"to":label(&to)})
        })
        .collect();
    let mut reviews = lesson_policy::reviews(
        prior
            .iter()
            .filter(|l| !l.ratings.is_empty())
            .filter_map(|l| {
                let task = rows.get(l.task.as_str()).filter(|r| r["kind"] == "issue")?;
                Some((
                    l.id.as_str(),
                    l.ratings.as_slice(),
                    l.source(label(field(task, "title"))),
                ))
            }),
        |id| rows.get(id).is_some_and(|r| r["kind"] == "issue"),
    );
    let mut candidates = vec![];
    let project = field(ticket, "projectId");
    let keywords = terms(field(ticket, "title"));
    let mut repairs = BTreeMap::new();
    // Oldest first lets a correction inherit topic matches through successive
    // replacements without ever inserting the old advice into the prompt.
    let mut inherited = BTreeMap::new();
    for previous in prior.into_iter().rev() {
        let Some(task) = rows
            .get(previous.task.as_str())
            .filter(|r| r["kind"] == "issue")
        else {
            continue;
        };
        for &reason in &previous.reasons {
            *repairs.entry(reason).or_insert(0usize) += 1;
        }
        if previous.approved {
            let title = label(field(task, "title"));
            let review = reviews.remove(&previous.id).unwrap_or_default();
            if review.withdrawn(&previous.id) {
                continue;
            }
            let relevance = (
                previous.task == run.task,
                !project.is_empty() && field(task, "projectId") == project,
                keywords.intersection(&terms(&title)).count(),
            )
                .max(inherited.remove(&previous.id).unwrap_or_default());
            if let Some(decision) = review.decision {
                if let Some(replacement) = decision.replacement {
                    let prior = inherited.entry(replacement).or_default();
                    *prior = relevance.max(*prior);
                }
                continue;
            }
            candidates.push(((relevance, review.score), title, previous));
        }
    }
    candidates.reverse();
    // Always carry the latest visible completion. Rank remaining slots by
    // ticket, project and shared title terms, then visible outcomes and recency.
    if candidates.len() > 1 {
        candidates[1..].sort_by_key(|(score, _, _)| std::cmp::Reverse(*score));
    }
    let solutions: Vec<_> = candidates
        .into_iter()
        .take(4)
        .map(|(_, title, previous)| previous.source(title))
        .collect();
    let patterns: Vec<_> = repairs
        .into_iter()
        .map(|(finding, count)| json!({"finding":finding,"count":count}))
        .collect();
    Some(
        json!({"records":context,"links":links,"priorLocalSolutions":solutions,"repairPatterns":patterns}),
    )
}

pub(super) async fn prepare(run: &mut Run, store: &Store, ai: &Service, history: Vec<Prior>) {
    let read = async {
        let (snapshot, claims) = tokio::join!(store.read(Space::Personal), ai.approved(store));
        let snapshot = snapshot.ok()?;
        let claims = claims.ok()?;
        let mut value = briefing(
            run,
            &snapshot.data.items,
            claims.as_array()?,
            store.role == Role::Contributor,
            history,
        )?;
        value["revision"] = json!(snapshot.revision);
        Some(value)
    };
    let data = timeout(Duration::from_secs(5), read).await.ok().flatten();
    super::knowledge_trace::capture(run, data);
    match &run.knowledge {
        Some(data) => {
            let count = |key: &str, label: &str| {
                let n = data[key].as_array().map_or(0, Vec::len);
                format!("{n} {label}{}", if n == 1 { "" } else { "s" })
            };
            run.event(&format!(
                "Knowledge checked · {} · {} · {}",
                count("records", "related record"),
                count("links", "reviewed link"),
                count("priorLocalSolutions", "prior solution")
            ));
        }
        _ => run.event("Knowledge unavailable for this ticket. Continuing without a briefing."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preflight_uses_only_current_public_neighbors_and_same_repo_solutions() {
        let mut job = crate::factory::tests::run("/work/widget".into());
        job.github = Some("demo/widget".into());
        let mut prior = job.clone();
        prior.task = "past".into();
        prior.id = "earlier".into();
        prior.stage = Stage::Approved;
        prior.patch =
            "diff --git a/secret.ts b/secret.ts\n+export function parseRows() { /* secret */ }"
                .into();
        let mut other = prior.clone();
        other.id = "other".into();
        other.github = Some("other/widget".into());
        let board = Board {
            runs: vec![prior, other],
            ..Default::default()
        };
        let mut rows = vec![
            json!({"id":"test","kind":"issue","title":"CSV","projectId":"p"}),
            json!({"id":"p","kind":"project","title":"Exports"}),
            json!({"id":"past","kind":"issue","title":"Validate CSV"}),
            json!({"id":"decision","kind":"decision","title":"Use UTF-8","projectId":"p","rationale":"Preserve accents"}),
            json!({"id":"service","kind":"service","title":"Files","service":{"repository":"https://github.com/Demo/Widget.git","dependencies":["storage"]}}),
            json!({"id":"storage","kind":"service","title":"Storage"}),
            json!({"id":"incident","kind":"incident","title":"High latency","incident":{"serviceId":"service","severity":"SEV1"}}),
            json!({"id":"doc","kind":"document","title":"Source","body":"secret body"}),
            json!({"id":"private","kind":"growth","title":"secret"}),
            json!({"id":"hidden","kind":"decision","projectId":"p","sourceId":"private","title":"secret"}),
            json!({"id":"other","kind":"decision","title":"secret","projectId":"other"}),
        ];
        let claim = json!({"id":"claim","app":"documents","url":"#/documents/doc","approved":true,"subjectId":"test","objectId":"service","subject":"CSV","object":"Files","relation":"dependsOn","quote":"secret quote"});
        let mut claims = vec![claim.clone()];
        for (key, value) in [
            ("conflict", json!(true)),
            ("approved", json!(false)),
            ("temporalStatus", json!("past")),
            ("objectId", json!("hidden")),
        ] {
            let mut c = claim.clone();
            c[key] = value;
            claims.push(c);
        }
        let before = briefing(&job, &rows, &claims, false, history(&job, &board)).unwrap();
        assert_eq!(before["links"].as_array().unwrap().len(), 1);
        assert_eq!(before["priorLocalSolutions"].as_array().unwrap().len(), 1);
        for text in [
            "Preserve accents",
            "Storage",
            "High latency",
            "parseRows",
            "claim",
        ] {
            assert!(before.to_string().contains(text), "{text}");
        }
        assert!(!before.to_string().contains("secret"));
        job.knowledge = Some(before);
        assert!(serde_json::to_value(&job)
            .unwrap()
            .get("knowledge")
            .is_none());
        rows[7]["sourceId"] = json!("private");
        rows[2]["sourceId"] = json!("private");
        let next = briefing(&job, &rows, &claims, false, history(&job, &board)).unwrap();
        assert_eq!(next["links"], json!([]));
        assert_eq!(next["priorLocalSolutions"], json!([]));
        rows[0]["sourceId"] = json!("private");
        assert!(briefing(&job, &rows, &claims, false, vec![]).is_none());
    }
}
