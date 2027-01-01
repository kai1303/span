mod cache;
mod embedding;
mod index;
mod knowledge;
mod local;
mod page;
mod ranked;
#[cfg(test)]
mod tests;
pub use knowledge::Knowledge;
pub use page::{Filters, Query};
pub enum Reply {
    Hits(Value),
    Indexing,
    NeedProjection,
}

use crate::{domain::search::documents, model::Snapshot};
use local::Local;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, OnceCell, RwLock};

type State = Arc<RwLock<Index>>;

#[derive(Default)]
struct Index {
    initialized: bool,
    reset_documents: bool,
    revision: Option<u64>,
    digest: Option<String>,
    layout: knowledge::Layout,
    exact: HashSet<String>,
    ranked: cache::Cache<ranked::Ranked, 1>,
    pages: cache::Cache<Value, 32>,
    fingerprints: HashMap<String, [u8; 32]>,
    embedded: HashSet<String>,
    generation: u64,
    warming: Option<Arc<tokio::sync::Notify>>,
    retry: Option<(Instant, bool)>,
}

#[derive(Clone, Default)]
pub struct Search {
    process: Arc<OnceCell<Local>>,
    indexes: Arc<Mutex<HashMap<String, State>>>,
}

fn index_name(name: &str, kb: bool) -> String {
    if kb {
        format!("knowledge_{name}")
    } else {
        format!("span_{name}")
    }
}

impl Search {
    async fn state(&self, uid: &str) -> State {
        self.indexes
            .lock()
            .await
            .entry(uid.to_owned())
            .or_default()
            .clone()
    }

    // Background workers only advance the revision. At equal revisions a live
    // query may already have installed fresher evidence than the warmup read.
    pub async fn prewarm(&self, name: &str, snapshot: Arc<Snapshot>, knowledge: Option<Knowledge>) {
        let uid = index_name(name, knowledge.is_some());
        let state = self.state(&uid).await;
        let mut index = state.write().await;
        if index.revision.is_some_and(|rev| rev >= snapshot.revision) {
            return;
        }
        self.update(&state, &mut index, uid, snapshot, knowledge, false)
            .await;
    }

    async fn update(
        &self,
        state: &State,
        index: &mut Index,
        uid: String,
        snapshot: Arc<Snapshot>,
        knowledge: Option<Knowledge>,
        related: bool,
    ) {
        let digest = knowledge.as_ref().map(|k| k.digest.clone());
        let unchanged = digest.is_some() && index.digest == digest && index.revision.is_some();
        if unchanged {
            index.revision = Some(snapshot.revision);
            if !related
                || index.warming.is_some()
                || index.embedded.len() == index.fingerprints.len()
            {
                return;
            }
        }
        let Ok(local) = self.process.get_or_try_init(Local::start).await else {
            index.retry = Some((Instant::now(), false));
            return;
        };
        let embed = related || local.warm_model.get() != Some(&false);
        let (layout, mut docs, retained) = match knowledge {
            Some(k) => k.documents(index, embed),
            None => (
                Default::default(),
                documents(&snapshot.data.items),
                Default::default(),
            ),
        };
        index.generation += 1;
        if let Some(obsolete) = index.warming.take() {
            obsolete.notify_one()
        }
        if index
            .sync(local, &uid, snapshot.revision, digest, &mut docs, retained)
            .await
            .is_err()
        {
            index.retry = Some((Instant::now(), false));
            return;
        }
        index.retry = None;
        index.layout = layout;
        docs.retain(|d| !index.embedded.contains(d["id"].as_str().unwrap()));
        if embed && !docs.is_empty() {
            let requested = Arc::new(tokio::sync::Notify::new());
            index.warming = Some(requested.clone());
            embedding::start(
                self.process.clone(),
                state.clone(),
                index.generation,
                uid,
                docs,
                requested,
                related,
            );
        }
    }

    pub async fn query(
        &self,
        name: &str,
        snapshot: Arc<Snapshot>,
        mut query: Query,
    ) -> Result<Reply, ()> {
        let knowledge = query.knowledge.take();
        let kb = knowledge.is_some();
        let related = query.related;
        let uid = index_name(name, kb);
        let state = self.state(&uid).await;
        // Readers hold a shared lease through the final Meilisearch request.
        // Only a real write may make a confirmed revision unavailable.
        let Ok(index) =
            tokio::time::timeout(Duration::from_millis(5), state.clone().read_owned()).await
        else {
            return Ok(Reply::Indexing);
        };
        if index.revision.is_some_and(|rev| rev > snapshot.revision) {
            return Ok(Reply::Indexing);
        }
        let digest = knowledge.as_ref().map(|k| &k.digest);
        let current = index.revision.is_some()
            && index.digest.as_ref() == digest
            && (kb || index.revision == Some(snapshot.revision));
        if current && (!related || index.embedded.len() == index.fingerprints.len()) {
            if query.prepare {
                return Ok(Reply::Hits(json!({"status":"ready"})));
            }
            let process = self.process.clone();
            let ranking = related
                || query.q.contains('"')
                || (kb && query.q.to_lowercase().starts_with("who owns "));
            let run = async move {
                let key = cache::key(&query)?;
                let page = index
                    .pages
                    .load(key, async {
                        let mut page =
                            Box::pin(query.run(process.get().ok_or(())?, &uid, kb, &index)).await?;
                        if kb && !query.q.is_empty() {
                            index.layout.translate(&mut page)?
                        }
                        Ok(page)
                    })
                    .await?;
                Ok(Reply::Hits((*page).clone()))
            };
            if !ranking {
                return run.await;
            }
            // Slow ranking continues after 202. Retries share its in-flight page.
            return match tokio::time::timeout(Duration::from_millis(125), tokio::spawn(run)).await {
                Ok(finished) => finished.map_err(|_| ())?,
                Err(_) => Ok(Reply::Indexing),
            };
        }
        if current {
            if let Some(requested) = &index.warming {
                requested.notify_one();
                return Ok(Reply::Indexing);
            }
        }
        if index.retry.is_some_and(|(at, semantic)| {
            at.elapsed() < Duration::from_secs(10) && (!semantic || (current && related))
        }) {
            return Err(());
        }
        if knowledge.as_ref().is_some_and(|k| k.rows.is_none()) {
            return Ok(Reply::NeedProjection);
        }
        let generation = index.generation;
        drop(index);
        let Ok(mut index) = state.clone().try_write_owned() else {
            return Ok(Reply::Indexing);
        };
        if index.generation != generation {
            return Ok(Reply::Indexing);
        }
        let engine = self.clone();
        tokio::spawn(async move {
            engine
                .update(&state, &mut index, uid, snapshot, knowledge, related)
                .await;
        });
        Ok(Reply::Indexing)
    }
}
