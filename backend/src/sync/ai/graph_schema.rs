// The agent and the ontology browser share a single vocabulary. Only a
// verified phrase with compatible endpoints can bypass definition discovery.
use super::ontology::{Pattern, KINDS};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
pub(super) struct Schema {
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

fn base() -> Schema {
    serde_json::from_str(include_str!(
        "../../../../src/domains/workspace/graphSchema.json"
    ))
    .expect("valid Span graph schema")
}

static IC: LazyLock<Schema> = LazyLock::new(base);
static EM: LazyLock<Schema> = LazyLock::new(|| {
    let mut schema = base();
    let em: Schema = serde_json::from_str(include_str!(
        "../../../../src/domains/workspace/emGraphSchema.json"
    ))
    .expect("valid EM graph schema");
    schema.domains.extend(em.domains);
    schema.relationships.extend(em.relationships);
    schema
});

pub(super) fn schema(contributor: bool) -> &'static Schema {
    if contributor {
        &IC
    } else {
        &EM
    }
}

pub(crate) fn graph_domains(contributor: bool) -> &'static BTreeMap<String, Vec<String>> {
    &schema(contributor).domains
}

impl Schema {
    pub(super) fn types(&'static self) -> Vec<&'static str> {
        KINDS
            .iter()
            .copied()
            .chain(self.domains.values().flatten().map(String::as_str))
            .collect()
    }

    pub(super) fn context(&self) -> Value {
        json!(self
            .relationships
            .iter()
            .map(|r| json!([r.from, r.verb, r.to, r.aliases]))
            .collect::<Vec<_>>())
    }

    pub(super) fn resolve(&'static self, p: &Pattern) -> Option<&'static Signature> {
        self.relationships.iter().find(|r| {
            r.matches(&p.verb)
                && r.to.contains(&p.to)
                && (r.from.contains(&p.from)
                    || (r.from[0] == "*" && self.types().contains(&p.from.as_str())))
                && (!r.same_type || p.from == p.to)
        })
    }

    pub(super) fn known_verb(&self, verb: &str) -> bool {
        self.relationships.iter().any(|r| r.matches(verb))
    }
}

impl Signature {
    fn matches(&self, verb: &str) -> bool {
        // The quote must still include the whole phrase, but the article
        // before a named object is not part of its identity.
        let phrase = verb.strip_suffix(" the").unwrap_or(verb);
        self.verb == phrase || self.aliases.iter().any(|s| s == phrase)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_domain_type_has_a_valid_directed_signature() {
        for (contributor, count, predicates) in [(false, 80, 100), (true, 63, 68)] {
            let schema = schema(contributor);
            let kinds = schema.types();
            assert_eq!(kinds.len(), count);
            assert_eq!(
                kinds.iter().collect::<std::collections::HashSet<_>>().len(),
                count
            );
            assert_eq!(schema.relationships.len(), predicates);
            let mut ids = std::collections::HashSet::new();
            let mut touched = std::collections::HashSet::new();
            for r in &schema.relationships {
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
                        .verified_in(schema, &format!("Alpha {verb} Beta"), "Alpha", "Beta")
                        .unwrap();
                    assert_eq!(schema.resolve(&verified).unwrap().id, r.id);
                }
            }
            for k in schema.domains.values().flatten() {
                assert!(touched.contains(k));
            }
        }
    }
}

#[test]
fn role_is_not_persisted_in_reviewed_definitions() {
    use super::ontology::Ontology;
    let mut ontology: Ontology = serde_json::from_str("{}").unwrap();
    let queue = Pattern {
        from: "microservice".into(),
        verb: "publishes to".into(),
        to: "queue".into(),
    };
    assert!(ontology.schema().resolve(&queue).is_some());
    ontology.contributor = true;
    assert!(ontology.schema().resolve(&queue).is_none());
    assert_eq!(serde_json::to_string(&ontology).unwrap(), "{}");
}
