use super::{unavailable, Store};
use crate::model::{Outcome, Snapshot, Space, Workspace};
use std::{cmp::Reverse, sync::Arc};
use tokio::sync::watch;

type Entry = watch::Sender<Option<Arc<Snapshot>>>;

pub struct Snapshots {
    personal: Entry,
    example: Entry,
}

impl Default for Snapshots {
    fn default() -> Self {
        Self {
            personal: watch::channel(None).0,
            example: watch::channel(None).0,
        }
    }
}

impl Snapshots {
    pub fn subscribe(&self, space: Space) -> watch::Receiver<Option<Arc<Snapshot>>> {
        self.entry(space).subscribe()
    }

    fn publish(&self, space: Space, snapshot: Arc<Snapshot>) {
        // A slow read must never displace a more recent committed revision.
        self.entry(space).send_if_modified(|current| {
            if current
                .as_ref()
                .is_some_and(|old| old.revision >= snapshot.revision)
            {
                return false;
            }
            *current = Some(snapshot);
            true
        });
    }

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
        let current = entry.borrow().clone();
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
        self.publish(space, fresh.clone());
        Ok(fresh)
    }

    pub async fn remember(&self, space: Space, revision: u64, mut data: Workspace) {
        data.items
            .sort_by_key(|item| Reverse(item["updated"].as_u64().unwrap_or_default()));
        self.publish(space, Arc::new(Snapshot { revision, data }));
    }
}
