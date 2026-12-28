mod local;

use crate::{
    domain::search::{documents, embedding_text},
    model::Snapshot,
};
use local::Local;
use reqwest::Method;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, OnceCell};

#[derive(Default)]
struct Index {
    initialized: bool,
    reset_documents: bool,
    revision: Option<u64>,
    fingerprints: HashMap<String, [u8; 32]>,
    embedded: HashSet<String>,
    retry: Option<(Instant, bool)>,
}

#[derive(Clone, Default)]
pub struct Search {
    process: Arc<OnceCell<Local>>,
    indexes: Arc<Mutex<HashMap<String, Arc<Mutex<Index>>>>>,
}

impl Search {
    // A revision is searchable only after Meilisearch confirms every queued task.
    // An interrupted HTTP request must not cancel an in-flight index update.
    pub async fn query(
        &self,
        name: &str,
        snapshot: Arc<Snapshot>,
        text: &str,
        related: bool,
    ) -> Result<Option<Value>, ()> {
        let uid = format!("span_{}", name);
        let state = self
            .indexes
            .lock()
            .await
            .entry(uid.clone())
            .or_default()
            .clone();
        let Ok(mut index) = state.try_lock_owned() else {
            return Ok(None);
        };
        if index.revision.is_some_and(|v| v > snapshot.revision) {
            return Ok(None);
        }
        let current = index.revision == Some(snapshot.revision);
        if current && (!related || index.embedded.len() == index.fingerprints.len()) {
            let meili = self.process.get().ok_or(())?;
            return meili.query(&uid, text, related).await.map(Some);
        }
        if index.retry.is_some_and(|(at, semantic)| {
            at.elapsed() < Duration::from_secs(10) && (!semantic || related)
        }) {
            return Err(());
        }
        let process = self.process.clone();
        tokio::spawn(async move {
            let result = async {
                let local = process.get_or_try_init(Local::start).await?;
                index.sync(local, &uid, &snapshot, related).await
            }
            .await;
            index.retry = result
                .err()
                .map(|_| (Instant::now(), index.revision == Some(snapshot.revision)));
        });
        Ok(None)
    }
}

impl Index {
    async fn sync(
        &mut self,
        local: &Local,
        uid: &str,
        snapshot: &Snapshot,
        related: bool,
    ) -> Result<(), ()> {
        let base = format!("/indexes/{uid}");
        if !self.initialized {
            local
                .task(
                    Method::PATCH,
                    &format!("{base}/settings"),
                    &json!({
                        "searchableAttributes":["title","identifiers","text","metadata"],
                        "pagination":{"maxTotalHits":10000},
                        "embedders":{"local":{"source":"userProvided","dimensions":384}}
                    }),
                )
                .await?;
            self.initialized = true;
        }
        // A failed batch can leave writes in flight. Clear the derived documents
        // before another revision, even if a user reverted to an older field value.
        if self.reset_documents {
            local
                .task(Method::DELETE, &format!("{base}/documents"), &Value::Null)
                .await?;
            self.fingerprints.clear();
            self.embedded.clear();
        }
        let docs = documents(&snapshot.data.items);
        if self.revision != Some(snapshot.revision) {
            self.revision = None;
            self.reset_documents = true;
            let mut next = HashMap::new();
            let mut batch = Vec::new();
            let mut bytes = 0;
            for doc in &docs {
                let id = doc["id"].as_str().ok_or(())?;
                let raw = serde_json::to_vec(doc).map_err(|_| ())?;
                let hash: [u8; 32] = Sha256::digest(&raw).into();
                next.insert(id.to_owned(), hash);
                if self.fingerprints.get(id) == Some(&hash) {
                    continue;
                }
                self.embedded.remove(id);
                batch.push(doc);
                bytes += raw.len();
                if bytes >= 4_000_000 {
                    local
                        .task(
                            Method::POST,
                            &format!("{base}/documents?primaryKey=id"),
                            &json!(batch),
                        )
                        .await?;
                    batch.clear();
                    bytes = 0;
                }
            }
            if !batch.is_empty() {
                local
                    .task(
                        Method::POST,
                        &format!("{base}/documents?primaryKey=id"),
                        &json!(batch),
                    )
                    .await?;
            }
            let gone: Vec<_> = self
                .fingerprints
                .keys()
                .filter(|k| !next.contains_key(*k))
                .collect();
            if !gone.is_empty() {
                local
                    .task(
                        Method::POST,
                        &format!("{base}/documents/delete-batch"),
                        &json!(gone),
                    )
                    .await?;
            }
            self.embedded.retain(|id| next.contains_key(id));
            self.fingerprints = next;
            self.revision = Some(snapshot.revision);
            self.reset_documents = false;
        }
        if related {
            let pending: Vec<_> = docs
                .iter()
                .filter(|doc| {
                    !self
                        .embedded
                        .contains(doc["id"].as_str().unwrap_or_default())
                })
                .collect();
            for chunk in pending.chunks(32) {
                let inputs: Vec<_> = chunk.iter().map(|doc| embedding_text(doc)).collect();
                let vectors = local.embed(&inputs).await?;
                let patch: Vec<_> = chunk
                    .iter()
                    .zip(vectors)
                    .map(|(doc, v)| json!({"id":doc["id"],"_vectors":{"local":v}}))
                    .collect();
                local
                    .task(Method::PUT, &format!("{base}/documents"), &json!(patch))
                    .await?;
                self.embedded.extend(
                    chunk
                        .iter()
                        .filter_map(|doc| doc["id"].as_str().map(str::to_owned)),
                );
            }
        }
        Ok(())
    }
}
