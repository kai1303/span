use super::{Local, State};
use crate::domain::search::embedding_sections;
use reqwest::Method;
use serde_json::{json, Value};
use std::{sync::Arc, time::Instant};
use tokio::sync::OnceCell;

// Compute vectors without blocking keyword readers or holding a writer lock.
// Every patch is fenced against the exact generation it was computed for.
pub(super) fn start(
    process: Arc<OnceCell<Local>>,
    state: State,
    generation: u64,
    uid: String,
    docs: Vec<Value>,
    requested: Arc<tokio::sync::Notify>,
    explicit: bool,
) {
    tokio::spawn(async move {
        let local = process.get().expect("initialized before indexing");
        let job = Job {
            local,
            state: &state,
            generation,
            path: format!("/indexes/{uid}/documents"),
        };
        let run = explicit
            || *local
                .warm_model
                .get_or_init(|| local.model_available())
                .await;
        // Prepare one idle index at a time. A live related search jumps
        // the queue, still sharing the bounded per-batch model budget.
        let _idle = if run && !explicit {
            tokio::select! {
                _=requested.notified()=>None,
                permit=local.background_jobs.acquire()=>permit.ok()
            }
        } else {
            None
        };
        if state.read().await.generation != generation {
            return;
        }
        let failed = run && job.embed(&docs).await.is_err();
        let mut index = state.write().await;
        if index.generation == generation {
            index.warming = None;
            if failed {
                index.retry = Some((Instant::now(), true))
            }
        }
    });
}

struct Job<'a> {
    local: &'a Local,
    state: &'a State,
    generation: u64,
    path: String,
}
impl Job<'_> {
    async fn embed(&self, docs: &[Value]) -> Result<(), ()> {
        let mut pending = Vec::new();
        let mut inputs = Vec::new();
        for doc in docs {
            let id = doc["id"].as_str().ok_or(())?;
            let (sections, ranges) = embedding_sections(doc);
            inputs.extend(sections);
            pending.push((id, inputs.len(), ranges));
            // Amortize Meilisearch commit overhead over up to four model batches.
            if inputs.len() >= 128 {
                self.flush(&pending, &inputs).await?;
                pending.clear();
                inputs.clear();
            }
        }
        if !pending.is_empty() {
            self.flush(&pending, &inputs).await?;
        }
        Ok(())
    }
    async fn flush(
        &self,
        pending: &[(&str, usize, Vec<[usize; 2]>)],
        inputs: &[String],
    ) -> Result<(), ()> {
        let mut vectors = Vec::with_capacity(inputs.len());
        for chunk in inputs.chunks(32) {
            // Bound background model work across every workspace. Interactive
            // query embeddings do not wait in the document queue.
            let _permit = self
                .local
                .document_batches
                .acquire()
                .await
                .map_err(|_| ())?;
            if self.state.read().await.generation != self.generation {
                return Err(());
            }
            vectors.extend(self.local.embed(chunk).await?);
        }
        let mut start = 0;
        let mut patch = Vec::new();
        for &(id, end, ref ranges) in pending {
            patch
                .push(json!({"id":id,"passages":ranges,"_vectors":{"local":&vectors[start..end]}}));
            start = end;
        }
        {
            let index = self.state.read().await;
            if index.generation != self.generation {
                return Err(());
            }
            self.local
                .task(Method::PUT, &self.path, &Value::Array(patch))
                .await?;
        }
        let mut index = self.state.write().await;
        if index.generation != self.generation {
            return Err(());
        }
        index
            .embedded
            .extend(pending.iter().map(|(id, _, _)| id.to_string()));
        Ok(())
    }
}
