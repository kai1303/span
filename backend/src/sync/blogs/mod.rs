mod extract;
mod preview;
mod publisher;
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    sync::Arc,
    time::Duration,
};
use tokio::sync::Mutex;

const STREAM: &str = "reading/tech-blogs";
type Bodies = BTreeMap<String, String>;

#[derive(Deserialize, Serialize)]
pub struct Post {
    url: String,
    title: String,
    source: String,
    published: i64,
    minutes: usize,
    excerpt: bool,
    saved: bool,
    #[serde(default)]
    preview: Option<preview::Preview>,
}

#[derive(Deserialize, Serialize)]
struct Source {
    name: String,
    enabled: bool,
    checked: i64,
    failed: bool,
}

#[derive(Deserialize, Serialize)]
struct Library {
    sources: Vec<Source>,
    posts: BTreeMap<String, Post>,
}

impl Default for Library {
    fn default() -> Self {
        Self {
            sources: publisher::SOURCES
                .iter()
                .map(|(name, _)| Source {
                    name: name.to_string(),
                    enabled: true,
                    checked: 0,
                    failed: false,
                })
                .collect(),
            posts: BTreeMap::new(),
        }
    }
}

impl Library {
    fn merge(&mut self, batch: publisher::Batch) -> Bodies {
        let mut changed = BTreeMap::new();
        for (mut post, body) in batch {
            let id = if let Some((id, old)) = self.posts.iter().find(|(_, p)| p.url == post.url) {
                if !old.excerpt || post.excerpt {
                    continue;
                }
                post.saved = old.saved;
                id.clone()
            } else {
                uuid::Uuid::new_v4().to_string()
            };
            self.posts.insert(id.clone(), post);
            changed.insert(id, body);
        }
        changed
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Mark {
    saved: bool,
}

#[derive(Clone)]
pub struct Service {
    store: Store,
    changes: Arc<Mutex<()>>,
    running: Arc<Mutex<()>>,
}

impl Service {
    pub fn start(store: Store) -> Self {
        let service = Self {
            store,
            changes: Arc::default(),
            running: Arc::default(),
        };
        if !service.store.isolated() {
            let worker = service.clone();
            tokio::spawn(async move {
                loop {
                    worker.schedule(false);
                    tokio::time::sleep(Duration::from_secs(60)).await;
                }
            });
        }
        service
    }

    async fn load(&self) -> Outcome<(u64, Library)> {
        Ok(self
            .store
            .stream_value(STREAM, "")
            .await?
            .unwrap_or_default())
    }

    pub async fn index(&self) -> Outcome<Value> {
        let (version, library) = self.load().await?;
        Ok(
            json!({"version":version,"syncing":self.running.try_lock().is_err(),"sources":library.sources,"posts":library.posts}),
        )
    }

    pub async fn article(&self, id: &str) -> Outcome<Value> {
        self.store
            .stream_value(STREAM, id)
            .await?
            .ok_or_else(missing)
    }

    pub async fn mark(&self, id: &str, mark: Mark) -> Outcome<()> {
        let _guard = self.changes.lock().await;
        let (v, mut lib) = self.load().await?;
        let post = lib.posts.get_mut(id).ok_or_else(missing)?;
        post.saved = mark.saved;
        self.commit(v, &lib, &Bodies::new()).await
    }

    pub async fn subscribe(&self, name: &str, enabled: bool) -> Outcome<()> {
        let _guard = self.changes.lock().await;
        let (v, mut lib) = self.load().await?;
        let source = lib
            .sources
            .iter_mut()
            .find(|s| s.name == name)
            .ok_or_else(missing)?;
        source.enabled = enabled;
        if enabled {
            source.checked = 0
        }
        self.commit(v, &lib, &Bodies::new()).await?;
        if enabled {
            self.schedule(false)
        }
        Ok(())
    }

    // Only changed bodies accompany the index. Retain older entries for saved articles and offline reading.
    async fn commit(&self, v: u64, lib: &Library, changed: &Bodies) -> Outcome<()> {
        self.store
            .commit_stream(STREAM, v, lib, &Bodies::new(), changed)
            .await
    }

    pub fn schedule(&self, manual: bool) {
        if self.store.isolated() {
            return;
        }
        let Ok(guard) = self.running.clone().try_lock_owned() else {
            return;
        };
        let worker = self.clone();
        tokio::spawn(async move {
            let _guard = guard;
            let _ = worker.refresh(manual).await;
        });
    }

    async fn refresh(&self, manual: bool) -> Outcome<()> {
        let (version, lib) = self.load().await?;
        // No outbound requests until the first visit starts a sync.
        if version == 0 && !manual {
            return Ok(());
        }
        if lib.posts.values().any(|p| p.preview.is_none()) {
            self.populate_previews().await?;
        }
        let now = Utc::now().timestamp_millis();
        let mut jobs = tokio::task::JoinSet::new();
        for (name, url) in publisher::SOURCES {
            if !lib
                .sources
                .iter()
                .any(|s| s.name == name && s.enabled && (manual || now - s.checked >= 1_800_000))
            {
                continue;
            }
            let known = lib
                .posts
                .values()
                .filter(|p| p.source == name && !p.excerpt)
                .map(|p| p.url.clone())
                .collect::<HashSet<_>>();
            jobs.spawn(async move { (name, publisher::download(name, url, &known).await) });
        }
        while let Some(result) = jobs.join_next().await {
            let Ok((name, batch)) = result else { continue };
            let _guard = self.changes.lock().await;
            let (v, mut current) = self.load().await?;
            let Some(source) = current
                .sources
                .iter_mut()
                .find(|s| s.name == name && s.enabled)
            else {
                continue;
            };
            source.checked = Utc::now().timestamp_millis();
            source.failed = batch.is_none();
            let changed = current.merge(batch.unwrap_or_default());
            self.commit(v, &current, &changed).await?;
        }
        Ok(())
    }

    // Upgrade earlier libraries once, using only locally stored article bodies.
    async fn populate_previews(&self) -> Outcome<()> {
        let (_, original, bodies) = self.store.stream::<Library>(STREAM).await?;
        let previews = original
            .posts
            .into_iter()
            .filter(|(_, post)| post.preview.is_none())
            .map(|(id, _)| {
                let nodes = bodies
                    .get(&id)
                    .and_then(|body| serde_json::from_str::<Vec<Value>>(body).ok())
                    .unwrap_or_default();
                (id, preview::extract(&nodes))
            })
            .collect::<Vec<_>>();
        let _guard = self.changes.lock().await;
        let (v, mut current) = self.load().await?;
        for (id, preview) in previews {
            if let Some(post) = current.posts.get_mut(&id) {
                post.preview.get_or_insert(preview);
            }
        }
        self.commit(v, &current, &Bodies::new()).await
    }
}
fn missing() -> Problem {
    Problem(404, "Blog resource not found.".into())
}
