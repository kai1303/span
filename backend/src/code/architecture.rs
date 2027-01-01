// Only validated graph records are saved. An agent never supplies repository identity,
// evidence locations, file fingerprints or the review state of a new inference.
use crate::{
    agents::Agent,
    model::{Outcome, Problem},
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[derive(Deserialize)]
struct Index {
    commit: String,
    files: Vec<File>,
}
#[derive(Deserialize)]
struct File {
    path: String,
    fingerprint: String,
    symbols: Vec<Symbol>,
}
#[derive(Deserialize)]
struct Symbol {
    id: usize,
    name: String,
    kind: String,
    line: usize,
    column: usize,
    test: bool,
    #[serde(default)]
    fields: Vec<Member>,
}
#[derive(Deserialize)]
struct Member {
    name: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Map {
    commit: String,
    agent: Agent,
    sampled: usize,
    nodes: Vec<Concept>,
    links: Vec<Link>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Concept {
    name: String,
    kind: String,
    summary: String,
    evidence: Vec<usize>,
    confirmed: bool,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Link {
    from: usize,
    to: usize,
    relation: String,
    confidence: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    field: Option<String>,
}
#[derive(Serialize, Deserialize)]
pub struct Saved {
    graph: Map,
    anchors: BTreeMap<usize, (String, String, String, usize, usize)>,
    fingerprints: BTreeMap<String, String>,
}
fn label(s: &str, max: usize) -> bool {
    !s.is_empty() && s.trim() == s && s.chars().count() <= max && !s.chars().any(char::is_control)
}
// The initial agent response is much smaller. Navigation can add evidence
// and connections incrementally without replacing the original concepts.
const MAX_CONCEPTS: usize = 240;
const MAX_RELATIONSHIPS: usize = 480;

impl Map {
    pub fn validate(self, bytes: &[u8]) -> Outcome<Saved> {
        let bad = || Problem::invalid("Invalid architecture or missing symbol evidence.");
        let index: Index = serde_json::from_slice(bytes).map_err(|_| bad())?;
        if self.commit != index.commit {
            return Err(Problem(
                409,
                "HEAD changed. Refresh the repository before saving.".into(),
            ));
        }
        if self.nodes.is_empty()
            || self.nodes.len() > MAX_CONCEPTS
            || self.links.len() > MAX_RELATIONSHIPS
            || self.sampled == 0
        {
            return Err(bad());
        }
        let mut names = HashSet::new();
        let mut evidence = HashSet::new();
        for node in &self.nodes {
            if !matches!(
                node.kind.as_str(),
                "Domain" | "Domain model" | "Workflow" | "Data" | "Infrastructure" | "Service"
            ) || !label(&node.name, 60)
                || !names.insert(node.name.to_lowercase())
                || !label(&node.summary, 300)
                || node.evidence.is_empty()
                || node.evidence.len() > 6
                || node.evidence.iter().collect::<HashSet<_>>().len() != node.evidence.len()
            {
                return Err(bad());
            }
            evidence.extend(node.evidence.iter().copied());
        }
        let mut seen = HashSet::new();
        let mut citations = HashSet::new();
        for link in &self.links {
            if link.from >= self.nodes.len()
                || link.to >= self.nodes.len()
                || link.from == link.to
                || !seen.insert((link.from, link.to))
                || !label(&link.relation, 48)
                || !matches!(link.confidence.as_str(), "high" | "medium" | "low")
            {
                return Err(bad());
            }
            if let Some(name) = &link.field {
                let from = &self.nodes[link.from];
                if from.kind != "Domain model"
                    || self.nodes[link.to].kind != "Domain model"
                    || !label(name, 96)
                {
                    return Err(bad());
                }
                citations.insert((from.evidence[0], name.clone()));
            }
        }
        let mut anchors = BTreeMap::new();
        let mut declarations = HashSet::new();
        let mut fingerprints = BTreeMap::new();
        let mut total = 0;
        for file in index.files {
            total += file.symbols.len();
            for symbol in file.symbols {
                if evidence.contains(&symbol.id) {
                    for field in symbol.fields {
                        citations.remove(&(symbol.id, field.name));
                    }
                    if !symbol.test
                        && matches!(
                            symbol.kind.as_str(),
                            "class" | "interface" | "type" | "struct" | "enum"
                        )
                    {
                        declarations.insert(symbol.id);
                    }
                    anchors.insert(
                        symbol.id,
                        (
                            file.path.clone(),
                            symbol.name,
                            symbol.kind,
                            symbol.line,
                            symbol.column,
                        ),
                    );
                }
            }
            fingerprints.insert(file.path, file.fingerprint);
        }
        if !citations.is_empty()
            || anchors.len() != evidence.len()
            || self.sampled > total
            || self.sampled < anchors.len()
        {
            return Err(bad());
        }
        let mut models = HashSet::new();
        for node in self.nodes.iter().filter(|n| n.kind == "Domain model") {
            let declaration = node.evidence[0];
            if !declarations.contains(&declaration) || !models.insert(declaration) {
                return Err(bad());
            }
        }
        Ok(Saved {
            graph: self,
            anchors,
            fingerprints,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn domain_models_require_unique_production_declarations() {
        let index = json!({"commit":"abc","files":[{"path":"order.ts","fingerprint":"a",
        "symbols":[
            {"id":0,"name":"Order","kind":"interface","line":1,"column":1,"test":false},
            {"id":1,"name":"submitOrder","kind":"function","line":2,"column":1,"test":false},
            {"id":2,"name":"Fixture","kind":"class","line":3,"column":1,"test":true}
        ]}]});
        let validate = |evidence: Vec<usize>, duplicate: bool| {
            let mut nodes = vec![
                json!({"name":"Order","kind":"Domain model","summary":"Purchase details",
                "evidence":evidence,"confirmed":false}),
            ];
            if duplicate {
                let mut other = nodes[0].clone();
                other["name"] = json!("Another order");
                nodes.push(other);
            }
            let graph: Map =
                serde_json::from_value(json!({"commit":"abc","agent":"codex","sampled":3,
                "nodes":nodes,"links":[]}))
                .unwrap();
            graph.validate(&serde_json::to_vec(&index).unwrap()).is_ok()
        };
        assert!(validate(vec![0, 1], false));
        assert!(!validate(vec![1, 0], false));
        assert!(!validate(vec![2], false));
        assert!(!validate(vec![0], true));
    }

    #[test]
    fn model_links_must_cite_a_field_on_the_source_declaration() {
        let index = json!({"commit":"abc","files":[{"path":"order.ts","fingerprint":"a",
        "symbols":[
            {"id":0,"name":"Order","kind":"interface","line":1,"column":1,"test":false,"fields":[{"name":"payment"}]},
            {"id":1,"name":"Payment","kind":"type","line":2,"column":1,"test":false}
        ]}]});
        let validate = |field: &str, from: usize, kind: &str| {
            let graph: Map = serde_json::from_value(json!({"commit":"abc","agent":"codex","sampled":2,
            "nodes":[{"name":"Order","kind":"Domain model","summary":"Purchase","evidence":[0],"confirmed":false},
            {"name":"Payment","kind":kind,"summary":"Charge","evidence":[1],"confirmed":false}],
            "links":[{"from":from,"to":1-from,"field":field,"relation":"has","confidence":"medium"}]})).unwrap();
            graph.validate(&serde_json::to_vec(&index).unwrap()).is_ok()
        };
        assert!(validate("payment", 0, "Domain model"));
        assert!(!validate("fake", 0, "Domain model"));
        assert!(!validate("payment", 1, "Domain model"));
        assert!(!validate("payment", 0, "Workflow"));
    }
}
