// The agent and the ontology browser share a single vocabulary. Only a
// verified phrase with compatible endpoints can bypass definition discovery.
use super::ontology::{Pattern, KINDS};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
struct Schema {
    domains: BTreeMap<String, Vec<String>>,
    relationships: Vec<Signature>,
}
#[derive(Deserialize)]
pub(super) struct Signature {
    pub id: String,
    pub verb: String,
    pub aliases: Vec<String>,
    from: Vec<String>,
    to: Vec<String>,
    #[serde(default, rename = "sameType")]
    same_type: bool,
}

static SCHEMA: LazyLock<Schema> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../src/domains/workspace/graphSchema.json"
    ))
    .expect("valid Span graph schema")
});

pub(super) fn types() -> Vec<&'static str> {
    KINDS
        .iter()
        .copied()
        .chain(SCHEMA.domains.values().flatten().map(String::as_str))
        .collect()
}

pub(super) fn context() -> Value {
    json!(SCHEMA
        .relationships
        .iter()
        .map(|r| json!([r.from, r.verb, r.to, r.aliases]))
        .collect::<Vec<_>>())
}

pub(super) fn resolve(p: &Pattern) -> Option<&'static Signature> {
    SCHEMA.relationships.iter().find(|r| {
        r.matches(&p.verb)
            && r.to.contains(&p.to)
            && (r.from.contains(&p.from)
                || (r.from[0] == "*" && types().contains(&p.from.as_str())))
            && (!r.same_type || p.from == p.to)
    })
}

impl Signature {
    fn matches(&self, verb: &str) -> bool {
        // The quote must still include the whole phrase, but the article
        // before a named object is not part of its identity.
        let phrase = verb.strip_suffix(" the").unwrap_or(verb);
        self.verb == phrase || self.aliases.iter().any(|s| s == phrase)
    }
}

pub(super) fn known_verb(verb: &str) -> bool {
    SCHEMA.relationships.iter().any(|r| r.matches(verb))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_domain_type_has_a_valid_directed_signature() {
        let kinds = types();
        assert_eq!(kinds.len(), 34);
        let mut ids = std::collections::HashSet::new();
        let mut touched = std::collections::HashSet::new();
        for r in &SCHEMA.relationships {
            assert!(ids.insert(&r.id));
            for name in r.from.iter().chain(&r.to) {
                assert!(name == "*" || kinds.contains(&name.as_str()));
                touched.insert(name);
            }
            for verb in std::iter::once(&r.verb).chain(&r.aliases) {
                let p = Pattern {
                    from: if r.from[0] == "*" {
                        "team".into()
                    } else {
                        r.from[0].clone()
                    },
                    verb: verb.clone(),
                    to: r.to[0].clone(),
                };
                let verified = p
                    .verified(&format!("Alpha {verb} Beta"), "Alpha", "Beta")
                    .unwrap();
                assert_eq!(resolve(&verified).unwrap().id, r.id);
            }
        }
        for k in SCHEMA.domains.values().flatten() {
            assert!(touched.contains(k));
        }
    }
}
