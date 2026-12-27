use super::{unavailable, Store};
use crate::model::{Outcome, Snapshot, Space, Workspace};
use std::{cmp::Reverse, sync::Arc};
use tokio::sync::RwLock;

type Entry = RwLock<Option<Arc<Snapshot>>>;

#[derive(Default)]
pub struct Snapshots {
    personal: Entry,
    example: Entry,
}

impl Snapshots {
    fn entry(&self, space: Space) -> &Entry {
        match space {
            Space::Personal => &self.personal,
            Space::Example => &self.example,
        }
    }

    // ClickHouse is authoritative even after a lost acknowledgement. Check its
    // revision before reusing the decoded records, without holding a lock over I/O.
    pub async fn load(&self, store: &Store, space: Space) -> Outcome<Arc<Snapshot>> {
        let entry = self.entry(space);
        let current = entry.read().await.clone();
        if let Some(snapshot) = current {
            let query = format!("SELECT max(revision) FROM {}", store.table(space));
            let raw = store.client.query(&query, vec![]).await?;
            let revision: u64 = std::str::from_utf8(&raw)
                .ok()
                .and_then(|value| value.trim().parse().ok())
                .ok_or_else(unavailable)?;
            if snapshot.revision == revision {
                return Ok(snapshot);
            }
        }
        let fresh = Arc::new(store.read(space).await?);
        *entry.write().await = Some(fresh.clone());
        Ok(fresh)
    }

    pub async fn remember(&self, space: Space, revision: u64, mut data: Workspace) {
        data.items
            .sort_by_key(|item| Reverse(item["updated"].as_u64().unwrap_or_default()));
        *self.entry(space).write().await = Some(Arc::new(Snapshot { revision, data }));
    }
}
