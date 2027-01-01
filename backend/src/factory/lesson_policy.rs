// Reconstruct eligibility from retained, visible approvals on every read.
// No agent can name an arbitrary replacement or request a rollback.
use super::{
    knowledge::lesson_source,
    knowledge_trace::fingerprint,
    lesson_outcome::Effect,
    lessons::{observation, Saved},
    Stage,
};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

// Only compact, approved results enter ranking. Exclude raw reports and reasons.
pub(super) struct Rating {
    ticket: String,
    session: String,
    source: String,
    effect: Option<Effect>,
    corrects: bool,
}

pub(super) fn ratings(saved: &Saved, lessons: &[Saved]) -> Vec<Rating> {
    saved
        .uses
        .iter()
        .filter_map(|u| {
            let result = u.outcome.as_ref().filter(|o| o.stage == Stage::Approved)?;
            Some(Rating {
                ticket: u.ticket.clone(),
                session: u.session.clone(),
                source: u.source.clone(),
                effect: result.assessment.as_ref().map(|a| a.result),
                // The successor must be the actual approved correcting task's
                // saved lesson, never a model-selected ID or free-form edit.
                corrects: result
                    .assessment
                    .as_ref()
                    .is_some_and(|a| a.corrects_lesson)
                    && lessons.iter().any(|next| {
                        next.repository == saved.repository
                            && next.data.session == u.session
                            && next.data.ticket == u.ticket
                            && next.data.session != saved.data.session
                            && next.data.lesson.observation.as_deref().is_some_and(|text| {
                                observation(text).is_some()
                                    && !text.eq_ignore_ascii_case(
                                        saved
                                            .data
                                            .lesson
                                            .observation
                                            .as_deref()
                                            .unwrap_or_default(),
                                    )
                            })
                    }),
            })
        })
        .collect()
}

#[derive(Default, Serialize)]
pub(super) struct Review {
    #[serde(skip)]
    pub score: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decision: Option<Decision>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    rollbacks: Vec<Rollback>,
}

impl Review {
    pub fn withdrawn(&self, id: &str) -> bool {
        self.rollbacks.iter().any(|r| r.replacement == id)
    }
    pub fn changed(&self) -> bool {
        self.decision.is_some() || !self.rollbacks.is_empty()
    }
}

#[derive(Serialize)]
pub(super) struct Decision {
    sessions: [String; 2],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replacement: Option<String>,
}

#[derive(Clone, Serialize)]
struct Rollback {
    original: String,
    replacement: String,
    before: Sample,
    after: Sample,
}

#[derive(Clone, Serialize)]
struct Sample {
    sessions: Vec<String>,
    helped: usize,
}

// Votes are newest first. An unclear approval supersedes an older approval
// for the same task, but contributes to neither side of a comparison.
fn clear<'a>(votes: &[&'a Rating]) -> Vec<&'a Rating> {
    let mut seen = BTreeSet::new();
    votes
        .iter()
        .copied()
        .filter(|v| seen.insert(&v.ticket) && v.effect.is_some())
        .collect()
}

fn sample(votes: &[&Rating]) -> Sample {
    Sample {
        sessions: votes.iter().map(|r| r.session.clone()).collect(),
        helped: votes
            .iter()
            .filter(|r| r.effect == Some(Effect::Helped))
            .count(),
    }
}

fn decision(clear: &[&Rating]) -> Option<Decision> {
    let [latest, previous, ..] = clear else {
        return None;
    };
    (latest.effect == Some(Effect::DidNotHelp) && previous.effect == Some(Effect::DidNotHelp)).then(
        || Decision {
            sessions: [latest.session.clone(), previous.session.clone()],
            replacement: latest.corrects.then(|| latest.session.clone()),
        },
    )
}

// Replay the correction's trial up to its first regression. A later result
// on a restored original must not move the baseline or revive the correction.
fn regression(before: &Sample, trial: &[&Rating]) -> Option<Sample> {
    if before.helped == 0 {
        return None;
    }
    for start in (0..trial.len()).rev() {
        let results = clear(&trial[start..]);
        if results.len() < 2 {
            continue;
        }
        let after = sample(&results);
        if after.helped * before.sessions.len() < before.helped * after.sessions.len() {
            return Some(after);
        }
        // An already withdrawn correction is no longer on trial.
        if decision(&results).is_some() {
            break;
        }
    }
    None
}

pub(super) fn reviews<'a>(
    inputs: impl Iterator<Item = (&'a str, &'a [Rating], Value)>,
    visible: impl Fn(&str) -> bool,
) -> BTreeMap<String, Review> {
    let votes: BTreeMap<_, Vec<_>> = inputs
        .map(|(id, ratings, source)| {
            let matching = ratings
                .iter()
                .filter(|v| visible(&v.ticket) && v.source == fingerprint(&v.session, &source))
                .collect();
            (id, matching)
        })
        .collect();
    let mut results = BTreeMap::new();
    let mut rollbacks = vec![];
    for (&id, history) in &votes {
        let mut end = history.len();
        for (i, correction) in history.iter().enumerate().rev() {
            if !correction.corrects || correction.effect != Some(Effect::DidNotHelp) {
                continue;
            }
            let Some(trial) = votes.get(correction.session.as_str()) else {
                continue;
            };
            if decision(&clear(&history[i..end])).is_none() {
                continue;
            }
            let before = sample(&clear(&history[i..]));
            if let Some(after) = regression(&before, trial) {
                rollbacks.push(Rollback {
                    original: id.to_owned(),
                    replacement: correction.session.clone(),
                    before,
                    after,
                });
                // Only fresh results can withdraw a restored lesson again.
                end = i;
            }
        }
        let score = clear(history)
            .iter()
            .map(|v| {
                if v.effect == Some(Effect::Helped) {
                    1
                } else {
                    -1
                }
            })
            .sum();
        results.insert(
            id.to_owned(),
            Review {
                score,
                decision: decision(&clear(&history[..end])),
                ..Default::default()
            },
        );
    }
    for rollback in rollbacks {
        let failed = results.get_mut(&rollback.replacement).unwrap();
        failed.decision = None;
        failed.rollbacks.push(rollback.clone());
        results
            .get_mut(&rollback.original)
            .unwrap()
            .rollbacks
            .push(rollback);
    }
    results
}

pub(super) fn saved_reviews(
    lessons: &[Saved],
    tasks: &BTreeMap<&str, &Value>,
) -> BTreeMap<String, Review> {
    let inputs: Vec<_> = lessons
        .iter()
        .filter(|l| !l.uses.is_empty())
        .filter_map(|l| {
            let task = tasks.get(l.data.ticket.as_str())?;
            Some((
                l.data.session.as_str(),
                ratings(l, lessons),
                lesson_source(&l.data, task),
            ))
        })
        .collect();
    reviews(
        inputs
            .iter()
            .map(|(id, v, s)| (*id, v.as_slice(), s.clone())),
        |id| tasks.contains_key(id),
    )
}

#[cfg(test)]
fn review(ratings: &[Rating], source: &Value, visible: impl Fn(&str) -> bool) -> Review {
    reviews(std::iter::once(("test", ratings, source.clone())), visible)
        .remove("test")
        .unwrap()
}

#[cfg(test)]
use serde_json::json;
#[test]
fn only_latest_matching_approval_per_visible_ticket_changes_rank() {
    let source = json!({"session":"origin","title":"Quoted CSV"});
    let rating = |ticket: &str, session: &str, effect| Rating {
        ticket: ticket.into(),
        session: session.into(),
        source: fingerprint(session, &source),
        effect,
        corrects: false,
    };
    let votes = [
        rating("one", "recent", Some(Effect::DidNotHelp)),
        rating("one", "old", Some(Effect::Helped)),
        rating("two", "approved", Some(Effect::Helped)),
        rating("three", "unclear", None),
        rating("three", "before", Some(Effect::Helped)),
    ];
    assert_eq!(review(&votes, &source, |_| true).score, 0);
    assert_eq!(review(&votes, &source, |t| t != "two").score, -1);
    assert_eq!(review(&votes, &source, |t| t != "one").score, 1);
    assert_eq!(
        review(&votes, &json!({"title":"Different"}), |t| t != "one").score,
        0
    );
}

#[test]
fn two_distinct_consecutive_negative_assessments_are_required() {
    let source = json!({"session":"origin","title":"Verify widget"});
    let vote = |ticket: &str, effect| Rating {
        ticket: ticket.into(),
        session: ticket.into(),
        source: fingerprint(ticket, &source),
        effect,
        corrects: false,
    };
    let no = Some(Effect::DidNotHelp);
    let yes = Some(Effect::Helped);
    let decide = |votes: &[Rating]| review(votes, &source, |_| true).decision;
    assert!(decide(&[vote("a", no)]).is_none());
    assert!(decide(&[vote("a", no), vote("a", no)]).is_none());
    assert!(decide(&[vote("a", no), vote("b", yes), vote("c", no)]).is_none());
    assert!(decide(&[vote("a", None), vote("a", no), vote("b", no)]).is_none());
    let mut votes = [
        vote("a", no),
        vote("other", None),
        vote("b", no),
        vote("c", yes),
    ];
    let retired = decide(&votes).unwrap();
    assert_eq!(retired.sessions, ["a", "b"]);
    assert!(retired.replacement.is_none());
    votes[0].corrects = true;
    assert_eq!(decide(&votes).unwrap().replacement.as_deref(), Some("a"));
    assert!(review(&votes, &source, |t| t != "b").decision.is_none());
    assert!(review(&votes, &json!({"title":"Changed"}), |_| true)
        .decision
        .is_none());
}

#[test]
fn rollback_requires_strictly_lower_rates_on_distinct_visible_tasks() {
    let source = json!({"session":"original"});
    let replacement = json!({"session":"fix"});
    let vote = |session: &str, effect, target: &Value| Rating {
        ticket: session.into(),
        session: session.into(),
        source: fingerprint(session, target),
        effect,
        corrects: session == "fix",
    };
    let yes = Some(Effect::Helped);
    let no = Some(Effect::DidNotHelp);
    let original = [
        vote("later-2", no, &source),
        vote("later-1", no, &source),
        vote("fix", no, &source),
        vote("miss", no, &source),
        vote("hit", yes, &source),
        vote("hit-2", yes, &source),
    ];
    let trial = [
        vote("third", no, &replacement),
        vote("second", yes, &replacement),
        vote("unclear", None, &replacement),
        vote("first", no, &replacement),
    ];
    let evaluate = |old: &[Rating], new: &[Rating], hidden: &str| {
        reviews(
            [
                ("original", old, source.clone()),
                ("fix", new, replacement.clone()),
            ]
            .into_iter(),
            |id| id != hidden,
        )
    };
    for (old, new, hidden) in [
        (&original[2..], &trial[2..], ""),  // too early
        (&original[2..], &trial[1..], ""),  // tie
        (&original[2..5], &trial[1..], ""), // improvement
        (&original[2..], &trial[..], "third"),
        (&original[2..], &trial[..], "hit"),
        (&original[2..], &trial[..], "miss"),
    ] {
        assert!(!evaluate(old, new, hidden)["fix"].withdrawn("fix"));
    }
    for start in [2, 1, 0] {
        let reviews = evaluate(&original[start..], &trial, "");
        let failed = &reviews["fix"];
        assert!(failed.withdrawn("fix"));
        assert!(failed.decision.is_none());
        let restored = &reviews["original"];
        assert_eq!(restored.decision.is_some(), start == 0);
        let snapshot = &restored.rollbacks[0];
        assert_eq!(snapshot.before.sessions, ["fix", "miss", "hit", "hit-2"]);
        assert_eq!(snapshot.after.sessions, ["third", "second", "first"]);
        assert_eq!(snapshot.before.helped, 2);
        assert_eq!(snapshot.after.helped, 1);
    }
    let mut repeated = [vote("new", no, &replacement), vote("old", no, &replacement)];
    repeated[0].ticket = "old".into();
    assert!(!evaluate(&original[2..], &repeated, "")["fix"].withdrawn("fix"));
    repeated[0].ticket = "new".into();
    let both_negative = evaluate(&original[2..], &repeated, "");
    assert!(both_negative["fix"].withdrawn("fix"));
    assert!(both_negative["fix"].decision.is_none());
    assert!(both_negative["original"].decision.is_none());
    repeated[0].source = "stale".into();
    assert!(!evaluate(&original[2..], &repeated, "")["fix"].withdrawn("fix"));
}
