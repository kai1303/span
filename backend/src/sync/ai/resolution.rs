// Derived only from the live ledger. Never persist a merge, a substituted
// name, or an inferred end date over the quoted statement.
use super::{
    claims::Claim,
    ontology::{Ontology, KINDS},
    temporal::Period,
};
use chrono::NaiveDate;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub(super) struct Resolved {
    subject: Option<String>,
    object: Option<String>,
    period: Period,
    status: &'static str,
    pub conflict: bool,
    pub providers: usize,
    superseded: bool,
}

impl Resolved {
    pub fn current(&self) -> bool {
        !self.conflict && matches!(self.status, "" | "current")
    }
    pub fn project(&self, link: &mut Value) {
        if let Some(name) = &self.subject {
            link["canonicalSubject"] = json!(name);
        }
        if let Some(name) = &self.object {
            link["canonicalObject"] = json!(name);
        }
        if let Some(start) = self.period.start {
            link["validFrom"] = json!(start.to_string());
        }
        if let Some(end) = self.period.end {
            link["validUntil"] = json!(end.to_string());
        }
        if self.period != Period::default() {
            link["temporalStatus"] = json!(self.status);
        }
        if self.superseded {
            link["superseded"] = json!(true);
        }
        if self.conflict {
            link["conflict"] = json!(true);
        }
    }
}

pub(super) fn key(kind: &str, value: &str) -> String {
    let technical = matches!(
        kind,
        "api"
            | "component"
            | "repository"
            | "database"
            | "environment"
            | "service"
            | "team"
            | "department"
    );
    value
        .split(|c: char| c.is_whitespace() || (technical && matches!(c, '-' | '_')))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

type Entity = (String, String);
struct Fact {
    from: Entity,
    to: Entity,
    predicate: String,
    alias: bool,
    exclusive: bool,
    enabled: bool,
    period: Period,
}
impl Fact {
    fn new(o: &Ontology, c: &Claim) -> Self {
        let p = o.effective(c);
        let period = Period::read(&c.quote);
        let id = p.and_then(|p| o.schema().resolve(p)).map(|r| r.id.as_str());
        let endpoint = |kind: &str, s: &str| (kind.to_owned(), key(kind, s));
        Self {
            from: endpoint(p.map_or("", |p| &p.from), &c.subject),
            to: endpoint(p.map_or("", |p| &p.to), &c.object),
            predicate: json!([c.relation, p]).to_string(),
            alias: id == Some("alsoKnownAs"),
            exclusive: c.single_target() || matches!(id, Some("partOf" | "mergedAs")),
            enabled: period.is_some() && o.enabled(c),
            period: period.unwrap_or_default(),
        }
    }
}

// Two different providers must support the same interval, not merely
// repeat a name on different dates. Reads may withdraw but never promote.
fn vote(claims: &mut [Claim], facts: &[Fact], aliases: bool, items: Option<&[Value]>) {
    let mut votes = HashMap::<_, HashSet<String>>::new();
    let fact_key = |i: usize| {
        let f = &facts[i];
        (&f.from, &f.to, &f.predicate, f.period.start, f.period.end)
    };
    for (i, c) in claims.iter().enumerate() {
        let f = &facts[i];
        if f.alias == aliases && f.enabled {
            votes
                .entry(fact_key(i))
                .or_default()
                .insert(c.provider().into());
        }
    }
    for (i, c) in claims.iter_mut().enumerate() {
        let f = &facts[i];
        if f.alias != aliases {
            continue;
        }
        c.resolved.providers = votes.get(&fact_key(i)).map_or(0, HashSet::len);
        let supported =
            f.enabled && !c.resolved.conflict && f.from != f.to && c.resolved.providers >= 2;
        if !supported && c.automatic {
            c.unbind();
        }
        if let Some(rows) = items.filter(|_| supported) {
            c.try_automatic(rows);
        }
    }
}

pub(super) fn reconcile(
    o: &Ontology,
    claims: &mut [Claim],
    items: Option<&[Value]>,
    today: NaiveDate,
) {
    let mut facts: Vec<_> = claims.iter().map(|c| Fact::new(o, c)).collect();
    // Refuse ambiguous and chained aliases. An alias has exactly one
    // primary name of the same type, never a guessed cross-type match.
    let mut owners = HashMap::<Entity, HashSet<Entity>>::new();
    for (c, f) in claims.iter_mut().zip(&facts) {
        c.resolved = Resolved {
            conflict: Period::read(&c.quote).is_none(),
            period: f.period,
            status: f.period.status(today),
            ..Default::default()
        };
        if f.enabled && f.alias && c.resolved.current() && f.from != f.to {
            owners
                .entry(f.to.clone())
                .or_default()
                .insert(f.from.clone());
        }
    }
    for (c, f) in claims.iter_mut().zip(&facts) {
        if f.alias && c.resolved.current() {
            c.resolved.conflict =
                owners.contains_key(&f.from) || owners.get(&f.to).is_some_and(|s| s.len() > 1);
        }
    }
    vote(claims, &facts, true, items);
    let mut aliases = HashMap::new();
    for (c, f) in claims.iter().zip(&facts) {
        if f.enabled && f.alias && c.approved && c.resolved.current() {
            aliases.insert(f.to.clone(), f.from.clone());
        }
    }
    for f in &mut facts {
        // Current identity evidence cannot rewrite earlier or future assignments.
        if f.period.status(today) != "current" {
            continue;
        }
        for e in [&mut f.from, &mut f.to] {
            if let Some(primary) = aliases.get(e) {
                *e = primary.clone();
            }
        }
    }

    // Never resolve competing assignments by arrival order. Equal or
    // missing effective dates need review if the intervals overlap.
    let mut groups = HashMap::<_, Vec<usize>>::new();
    for (i, f) in facts.iter().enumerate() {
        if f.enabled && f.exclusive {
            groups.entry((&f.from, &f.predicate)).or_default().push(i);
        }
    }
    for group in groups.values() {
        for &i in group {
            let a = &facts[i];
            claims[i].resolved.conflict = group.iter().any(|&j| {
                let b = &facts[j];
                a.to != b.to
                    && (a.period.start.is_none()
                        || b.period.start.is_none()
                        || a.period.start == b.period.start)
                    && !matches!((a.period.end,b.period.start),(Some(x),Some(y)) if x<=y)
                    && !matches!((b.period.end,a.period.start),(Some(x),Some(y)) if x<=y)
            });
        }
    }
    vote(claims, &facts, false, items);
    let mut retired = false;
    for group in groups.values() {
        for &i in group {
            let Some(start) = facts[i].period.start else {
                continue;
            };
            let next = group
                .iter()
                .copied()
                .filter(|&j| {
                    claims[j].approved && !claims[j].resolved.conflict && facts[j].to != facts[i].to
                })
                .filter_map(|j| facts[j].period.start)
                .filter(|&d| d > start)
                .min();
            let r = &mut claims[i].resolved;
            if let Some(day) = next.filter(|&d| r.period.end.is_none_or(|end| d < end)) {
                r.period.end = Some(day);
                r.status = r.period.status(today);
                r.superseded = true;
                retired |= !r.current();
            }
        }
    }
    // An older saved assignment can now be accepted as historical evidence
    // without overriding the workspace's current owner or objective.
    if retired && items.is_some() {
        vote(claims, &facts, false, items);
    }
    // Pick a deterministic spelling from approved evidence only, preferring
    // a primary name over an alias and spaces over technical separators.
    let mut labels = HashMap::new();
    for (c, f) in claims.iter().zip(&facts) {
        if !c.approved || !c.resolved.current() || !f.enabled {
            continue;
        }
        for (entity, name) in [(&f.from, &c.subject), (&f.to, &c.object)] {
            if entity.0.is_empty()
                || KINDS.contains(&entity.0.as_str())
                || key(&entity.0, name) != entity.1
            {
                continue;
            }
            let rank = (name.contains(['-', '_']), name.clone());
            let old = labels.entry(entity).or_insert_with(|| rank.clone());
            if rank < *old {
                *old = rank;
            }
        }
    }
    for (c, f) in claims.iter_mut().zip(&facts) {
        if !c.approved || !c.resolved.current() {
            continue;
        }
        let label =
            |e: &Entity, raw: &String| labels.get(e).map(|(_, s)| s).filter(|s| *s != raw).cloned();
        c.resolved.subject = label(&f.from, &c.subject);
        c.resolved.object = label(&f.to, &c.object);
    }
}
