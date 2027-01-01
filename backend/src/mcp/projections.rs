// One MCP-visible snapshot per workspace revision. The approval ledger can
// change independently, so recheck its content even on a warm record page.
use super::{graph::Graph, search::public_snapshot};
use crate::{model::Snapshot, search::Search};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

#[derive(Default, Clone)]
pub(crate) struct Projections(Arc<Mutex<HashMap<String, Arc<Public>>>>);

pub(super) struct Public {
    contributor: bool,
    pub snapshot: Arc<Snapshot>,
    graph: Mutex<Option<([u8; 32], Arc<Graph>)>>,
}

impl Projections {
    pub(super) fn get(&self, name: &str, source: &Snapshot) -> Arc<Public> {
        if let Some(cached) = self
            .0
            .lock()
            .unwrap()
            .get(name)
            .filter(|p| p.snapshot.revision == source.revision)
        {
            return cached.clone();
        }
        let next = Arc::new(Public {
            contributor: matches!(name, "ic" | "ic-example"),
            snapshot: Arc::new(public_snapshot(source)),
            graph: Default::default(),
        });
        let mut map = self.0.lock().unwrap();
        if let Some(old) = map.get(name) {
            if old.snapshot.revision == source.revision {
                return old.clone();
            }
            if old.snapshot.revision > source.revision {
                return next;
            }
        }
        map.insert(name.to_owned(), next.clone());
        next
    }

    pub async fn prewarm(
        &self,
        engine: &Search,
        name: &str,
        source: &Snapshot,
        claims: Option<&[Value]>,
    ) {
        let public = self.get(name, source);
        let uid = format!("mcp_{name}");
        let graph = async {
            if let Some(claims) = claims {
                let graph = public.graph(claims);
                let mut projection = graph.projection();
                projection.rows = Some(graph.rows.clone());
                engine
                    .prewarm(&uid, public.snapshot.clone(), Some(projection))
                    .await;
            }
        };
        tokio::join!(engine.prewarm(&uid, public.snapshot.clone(), None), graph);
    }
}

impl Public {
    pub fn graph(&self, claims: &[Value]) -> Arc<Graph> {
        let key: [u8; 32] = Sha256::digest(serde_json::to_vec(claims).unwrap()).into();
        let mut cached = self.graph.lock().unwrap();
        if let Some((hash, graph)) = cached.as_ref() {
            if hash == &key {
                return graph.clone();
            }
        }
        let graph = Arc::new(Graph::build(
            &self.snapshot.data.items,
            claims,
            self.contributor,
        ));
        *cached = Some((key, graph.clone()));
        graph
    }
}

#[test]
fn projections_follow_revisions_and_approvals_independently() {
    let cache = Projections::default();
    let mut source = Snapshot::default();
    let first = cache.get("example", &source);
    let graph = first.graph(&[]);
    assert!(Arc::ptr_eq(
        &graph,
        &cache.get("example", &source).graph(&[])
    ));
    assert!(!Arc::ptr_eq(&first, &cache.get("ic-example", &source)));
    assert!(!Arc::ptr_eq(
        &graph,
        &first.graph(&[serde_json::json!({"approved":false})])
    ));
    source.revision += 1;
    let newer = cache.get("example", &source);
    assert!(!Arc::ptr_eq(&first, &newer));
    cache.get("example", &Snapshot::default());
    assert!(Arc::ptr_eq(&newer, &cache.get("example", &source)));
}

#[test]
fn graph_categories_follow_the_bound_workspace() {
    let cache = Projections::default();
    let mut source = Snapshot::default();
    source.data.items = ["service", "deployment", "meeting"]
        .map(|kind| serde_json::json!({"id":kind,"kind":kind,"title":kind}))
        .to_vec();
    for name in ["personal", "example", "ic", "ic-example"] {
        let graph = cache.get(name, &source).graph(&[]);
        let domains = graph
            .rows
            .iter()
            .map(|r| r.3[1].as_str())
            .collect::<Vec<_>>();
        let expected = if name.starts_with("ic") {
            ["Operations", "Operations", "People"]
        } else {
            ["Architecture", "CI/CD", "Communication"]
        };
        assert_eq!(domains, expected);
    }
}
