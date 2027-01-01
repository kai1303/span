//! A definition is a directed type signature. Evidence stays in the source-revision
//! ledger so an edited or disconnected source cannot leave an orphaned quotation.
use super::{claims::Claim, graph_schema, now};
use crate::model::{Outcome, Problem};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};

pub(crate) const KINDS: &[&str] = &[
    "project",
    "objective",
    "issue",
    "service",
    "incident",
    "deployment",
    "risk",
    "decision",
    "commitment",
    "document",
    "strategy",
    "stakeholder",
    "meeting",
    "metric",
    "budget",
    "link",
    "person",
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Pattern {
    pub from: String,
    pub verb: String,
    pub to: String,
}

fn term(raw: &str) -> Option<String> {
    let s = raw
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    (s.chars().count() <= 40
        && s.split_whitespace().count() <= 5
        && s.starts_with(char::is_alphabetic)
        && s.chars()
            .all(|c| c.is_alphanumeric() || c == ' ' || c == '-'))
    .then_some(s)
}

fn kind(raw: &str) -> Option<String> {
    let s = term(raw)?;
    Some(match s.as_str() {
        "task" => "issue".into(),
        "initiative" => "strategy".into(),
        "squad" => "team".into(),
        "repo" | "code repository" => "repository".into(),
        "pr" | "merge request" => "pull request".into(),
        "bug" => "defect".into(),
        "acceptance criteria" => "acceptance criterion".into(),
        "ci pipeline" | "cd pipeline" => "pipeline".into(),
        "build artifact" => "artifact".into(),
        "db" => "database".into(),
        "slack channel" => "channel".into(),
        "slack message" => "message".into(),
        "meeting transcript" => "transcript".into(),
        "thread" => "conversation".into(),
        "employee" => "person".into(),
        "private" | "feedback" | "candidate" | "one on one" | "review" | "growth" | "pulse"
        | "report" | "delegation" | "position" => return None,
        _ => s,
    })
}

fn reserved(verb: &str) -> bool {
    matches!(
        verb.replace(' ', "").as_str(),
        "ownedby"
            | "isownedby"
            | "supports"
            | "dependson"
            | "blockedby"
            | "isblockedby"
            | "committedto"
            | "proposed"
            | "decided"
            | "inproject"
            | "hasparticipant"
            | "sourcedfrom"
            | "deployedto"
            | "affects"
            | "causedby"
            | "fixes"
            | "custom"
    )
}

impl Pattern {
    pub fn id(&self) -> String {
        format!("{:x}", Sha256::digest(serde_json::to_vec(self).unwrap()))
    }

    #[cfg(test)]
    pub fn verified(&self, quote: &str, subject: &str, object: &str) -> Option<Self> {
        self.verified_in(graph_schema::schema(false), quote, subject, object)
    }

    pub fn verified_in(
        &self,
        schema: &'static graph_schema::Schema,
        quote: &str,
        subject: &str,
        object: &str,
    ) -> Option<Self> {
        // The predicate must occur between the two endpoints, in the asserted direction.
        let between = quote.split_once(subject)?.1.split_once(object)?.0;
        let stated = term(&self.verb)?;
        let verb = term(between)?;
        if reserved(&verb)
            || verb.split_whitespace().any(|v| {
                matches!(
                    v,
                    "not" | "never" | "might" | "may" | "could" | "would" | "should" | "if" | "no"
                )
            })
        {
            return None;
        }
        let mut pattern = Self {
            from: kind(&self.from)?,
            verb,
            to: kind(&self.to)?,
        };
        if let Some(signature) = schema.resolve(&pattern) {
            // Agents sometimes return the canonical predicate for a quoted
            // synonym. Both must resolve to the same directed signature.
            if pattern.verb != stated {
                let proposed = Self {
                    verb: stated,
                    ..pattern.clone()
                };
                if schema.resolve(&proposed)?.id != signature.id {
                    return None;
                }
            }
            pattern.verb.clone_from(&signature.verb);
        } else if pattern.verb != stated || schema.known_verb(&pattern.verb) {
            return None;
        }
        Some(pattern)
    }
}

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Status {
    Certified,
    Dismissed,
    Pending,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Decision {
    status: Status,
    #[serde(default)]
    description: String,
    #[serde(default)]
    aliases: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct Revision {
    version: usize,
    #[serde(default)]
    automatic: bool,
    at: i64,
    #[serde(flatten)]
    decision: Decision,
}

#[derive(Serialize, Deserialize)]
struct Definition {
    pattern: Pattern,
    history: Vec<Revision>,
}

impl Definition {
    fn current(&self) -> &Revision {
        self.history.last().unwrap()
    }
    fn record(&mut self, decision: Decision, automatic: bool) {
        let version = self.history.last().map_or(1, |r| r.version + 1);
        self.history.push(Revision {
            version,
            automatic,
            at: now(),
            decision,
        });
        if self.history.len() > 20 {
            self.history.remove(0);
        }
    }
    fn active(&self) -> bool {
        self.current().decision.status == Status::Certified
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(transparent)]
pub(super) struct Ontology {
    definitions: BTreeMap<String, Definition>,
    // Derived from the bound store on every read. Never trust a persisted role.
    #[serde(skip)]
    pub contributor: bool,
}

impl Ontology {
    pub fn schema(&self) -> &'static graph_schema::Schema {
        graph_schema::schema(self.contributor)
    }

    pub fn context(&self) -> Value {
        let certified = self.definitions.values().filter(|d| d.active()).map(|d| {
            let decision = &d.current().decision;
            json!({"pattern":d.pattern,"aliases":decision.aliases,"meaning":decision.description})
        }).collect::<Vec<_>>();
        json!({"entityTypes":self.schema().types(),"relationships":self.schema().context(),"certified":certified})
    }

    // Keep the original phrase and stable claim ID. Aliases affect the current
    // projection, including proposals collected before the alias was certified.
    pub(super) fn effective<'a>(&'a self, claim: &'a Claim) -> Option<&'a Pattern> {
        let pattern = claim.pattern.as_ref()?;
        Some(
            self.definitions
                .values()
                .find(|d| {
                    d.active()
                        && d.pattern.from == pattern.from
                        && d.pattern.to == pattern.to
                        && d.current().decision.aliases.contains(&pattern.verb)
                })
                .map_or(pattern, |d| &d.pattern),
        )
    }

    // Existing reviewed definitions (including dismissals) take precedence
    // over additions to the built-in vocabulary.
    fn builtin(&self, p: &Pattern) -> Option<&'static graph_schema::Signature> {
        if self.definitions.contains_key(&p.id()) {
            None
        } else {
            self.schema().resolve(p)
        }
    }

    // Only a scheduled/extraction pass can promote. Every read can withdraw
    // automatically accepted facts as soon as corroborating evidence goes stale.
    pub fn reconcile(&mut self, claims: &mut [Claim], items: Option<&[Value]>) {
        let mut providers = BTreeMap::<String, (Pattern, HashSet<String>)>::new();
        for c in claims.iter() {
            if let Some(p) = self.effective(c) {
                if self.builtin(p).is_some() {
                    continue;
                }
                providers
                    .entry(p.id())
                    .or_insert_with(|| (p.clone(), HashSet::new()))
                    .1
                    .insert(c.provider().into());
            }
        }
        for (id, d) in &mut self.definitions {
            if d.active()
                && d.current().automatic
                && !providers.get(id).is_some_and(|(_, s)| s.len() >= 2)
            {
                d.record(
                    Decision {
                        status: Status::Pending,
                        description: String::new(),
                        aliases: vec![],
                    },
                    true,
                );
            }
        }
        if items.is_some() {
            for (id, (pattern, sources)) in providers {
                if sources.len() < 2
                    || self
                        .definitions
                        .get(&id)
                        .is_some_and(|d| !d.current().automatic || d.active())
                {
                    continue;
                }
                if self.definitions.values().filter(|d| d.active()).count() >= 64
                    || (self.definitions.len() >= 300 && !self.definitions.contains_key(&id))
                {
                    break;
                }
                let description = format!("{} {} {}", pattern.from, pattern.verb, pattern.to);
                self.definitions
                    .entry(id)
                    .or_insert_with(|| Definition {
                        pattern,
                        history: vec![],
                    })
                    .record(
                        Decision {
                            status: Status::Certified,
                            description,
                            aliases: vec![],
                        },
                        true,
                    );
            }
        }
        super::resolution::reconcile(self, claims, items, chrono::Local::now().date_naive());
    }

    pub fn enabled(&self, claim: &Claim) -> bool {
        self.effective(claim).is_none_or(|p| {
            self.builtin(p).is_some()
                || self
                    .definitions
                    .get(&p.id())
                    .is_some_and(Definition::active)
        })
    }

    pub fn links(&self, claims: &[Claim]) -> Vec<Value> {
        let at = now();
        claims
            .iter()
            .filter(|c| self.enabled(c))
            .map(|c| {
                let mut link = json!(c);
                c.resolved.project(&mut link);
                link["confidence"] = c.confidence(at);
                if let Some(p) = self.effective(c) {
                    link["pattern"] = json!(p);
                    if let Some(r) = self.builtin(p) {
                        link["definition"] = json!({
                            "status":"certified", "builtin":r.id,
                            "description":format!("{} {} {}",p.from,p.verb,p.to),
                            "aliases":r.aliases, "version":1, "at":0
                        });
                    } else {
                        link["definition"] = json!(self.definitions[&p.id()].current());
                    }
                }
                link
            })
            .collect()
    }

    pub fn view(&self, claims: &[Claim]) -> Vec<Value> {
        let mut patterns: BTreeMap<_, _> = self
            .definitions
            .iter()
            .map(|(id, d)| (id.clone(), (&d.pattern, Vec::new())))
            .collect();
        for c in claims {
            if let Some(p) = self.effective(c) {
                if self.builtin(p).is_some() {
                    continue;
                }
                patterns
                    .entry(p.id())
                    .or_insert_with(|| (p, vec![]))
                    .1
                    .push(c);
            }
        }
        patterns
            .into_iter()
            .filter(|(id, (_, examples))| {
                !examples.is_empty()
                    || self
                        .definitions
                        .get(id)
                        .is_some_and(|d| !d.current().automatic)
            })
            .map(|(id, (pattern, examples))| {
                let d = self.definitions.get(&id);
                json!({"id":id,"pattern":pattern,"examples":examples,
                "status":d.map_or(Status::Pending, |d| d.current().decision.status),
                "history":d.map_or(&[][..], |d| d.history.as_slice())})
            })
            .collect()
    }

    pub fn decide(
        &mut self,
        id: String,
        mut decision: Decision,
        claims: &mut [Claim],
    ) -> Outcome<()> {
        let example = claims
            .iter()
            .filter_map(|c| self.effective(c))
            .find(|p| p.id() == id);
        let existing = self.definitions.get(&id);
        let pattern = example
            .or_else(|| existing.map(|d| &d.pattern))
            .ok_or(Problem(404, "Definition no longer available.".into()))?
            .clone();
        if self.builtin(&pattern).is_some() {
            return Err(Problem::invalid(
                "Built-in definitions cannot be edited. Review the individual link.",
            ));
        }
        if decision.status == Status::Certified {
            if example.is_none() && !existing.is_some_and(Definition::active) {
                return Err(Problem::invalid("Certification requires current evidence."));
            }
            decision.description = decision.description.trim().into();
            if decision.description.is_empty()
                || decision.description.chars().count() > 240
                || decision.description.chars().any(char::is_control)
                || decision.aliases.len() > 6
            {
                return Err(Problem::invalid(
                    "Add a meaning up to 240 characters and at most six aliases.",
                ));
            }
            let mut words = vec![pattern.verb.clone()];
            for alias in &mut decision.aliases {
                *alias = term(alias)
                    .filter(|s| !reserved(s) && !self.schema().known_verb(s) && !words.contains(s))
                    .ok_or_else(|| Problem::invalid("Use distinct short phrases for aliases."))?;
                words.push(alias.clone());
            }
            if self.definitions.iter().any(|(key, d)| {
                key != &id
                    && d.active()
                    && d.pattern.from == pattern.from
                    && d.pattern.to == pattern.to
                    && (words.contains(&d.pattern.verb)
                        || d.current()
                            .decision
                            .aliases
                            .iter()
                            .any(|a| words.contains(a)))
            }) {
                return Err(Problem::invalid(
                    "This phrase already belongs to a certified relationship.",
                ));
            }
            if !existing.is_some_and(Definition::active)
                && self.definitions.values().filter(|d| d.active()).count() >= 64
            {
                return Err(Problem::invalid(
                    "Revoke an unused definition before adding another.",
                ));
            }
        } else {
            decision.description.clear();
            decision.aliases.clear();
        }
        if existing.is_none() && self.definitions.len() >= 300 {
            return Err(Problem::invalid("The definition catalog is full."));
        }
        // A change in meaning cannot silently reinterpret a previously reviewed assertion.
        for claim in claims
            .iter_mut()
            .filter(|c| self.effective(c) == Some(&pattern))
        {
            claim.unbind();
        }
        let d = self.definitions.entry(id).or_insert_with(|| Definition {
            pattern,
            history: vec![],
        });
        d.record(decision, false);
        Ok(())
    }
}
