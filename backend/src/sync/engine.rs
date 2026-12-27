use crate::store::Store;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    future::Future,
    time::Duration,
};
pub type Result<T> = std::result::Result<T, Failure>;

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Failure {
    Expired,
    Auth,
    Permission,
    Retry(u64),
    Invalid,
    Storage,
    Keychain,
    Config,
    Cancelled,
}
impl Failure {
    pub fn message(self) -> &'static str {
        match self {
            Self::Auth => "Google authorization expired. Disconnect and reconnect.",
            Self::Permission => "Calendar access denied. Check Google permissions.",
            Self::Expired => "Sync token expired. A full refresh is needed.",
            Self::Retry(_) => "Google is temporarily unavailable or rate limited. Sync will retry.",
            Self::Invalid => {
                "Calendar response incomplete or invalid. Kept the last complete copy."
            }
            Self::Storage => "Could not save calendar data. Check ClickHouse.",
            Self::Keychain => "Keychain access is needed. Choose Sync now to retry.",
            Self::Config => "Install the Google desktop OAuth client file first.",
            Self::Cancelled => "Google sign-in cancelled or timed out.",
        }
    }
}
#[derive(Default, Clone, Serialize, Deserialize)]
pub struct Checkpoint {
    #[serde(default)]
    pub mapper: u32,
    pub cursor: String,
    pub last_full: i64,
    pub last_success: i64,
}
pub struct Page {
    pub changes: Vec<(String, Option<String>)>,
    pub next: Option<String>,
    pub cursor: Option<String>,
}
pub trait Connector: Sync {
    fn mapper(&self) -> u32 {
        1
    }
    fn page(
        &self,
        cursor: Option<&str>,
        next: Option<&str>,
    ) -> impl Future<Output = Result<Page>> + Send;
}
#[derive(Default, Clone, Serialize, Deserialize, Debug)]
pub struct Stats {
    pub fetched: usize,
    pub changed: usize,
    pub total: usize,
    pub full: bool,
}
type Records = BTreeMap<String, String>;
async fn collect(
    source: &impl Connector,
    base: &Records,
    cursor: Option<&str>,
) -> Result<(Records, String, Stats)> {
    let mut values = if cursor.is_some() {
        base.clone()
    } else {
        Records::new()
    };
    let mut stats = Stats {
        full: cursor.is_none(),
        ..Default::default()
    };
    let mut next = None;
    let mut seen = HashSet::new();
    loop {
        let mut attempts = 0;
        let page = loop {
            match source.page(cursor, next.as_deref()).await {
                Err(Failure::Retry(delay)) if attempts < 3 && delay <= 15 => {
                    tokio::time::sleep(Duration::from_secs(delay.max(1 << attempts))).await;
                    attempts += 1;
                }
                result => break result?,
            }
        };
        stats.fetched += page.changes.len();
        if stats.fetched > 50000 {
            return Err(Failure::Invalid);
        }
        for (id, change) in page.changes {
            if id.is_empty() || id.len() > 2048 {
                return Err(Failure::Invalid);
            }
            match change {
                Some(data) => {
                    values.insert(id, data);
                }
                None => {
                    values.remove(&id);
                }
            }
        }
        match (page.next, page.cursor) {
            (Some(token), None)
                if !token.is_empty() && seen.len() < 500 && seen.insert(token.clone()) =>
            {
                next = Some(token)
            }
            (None, Some(token)) if !token.is_empty() => {
                stats.total = values.len();
                if stats.total > 25000 {
                    return Err(Failure::Invalid);
                }
                stats.changed = values
                    .iter()
                    .filter(|(id, v)| base.get(*id) != Some(*v))
                    .count()
                    + base.keys().filter(|id| !values.contains_key(*id)).count();
                return Ok((values, token, stats));
            }
            _ => return Err(Failure::Invalid),
        }
    }
}
pub async fn sync(store: &Store, name: &str, source: &impl Connector, now: i64) -> Result<Stats> {
    let (version, old, previous) = store
        .stream::<Checkpoint>(name)
        .await
        .map_err(|_| Failure::Storage)?;
    let token =
        (old.mapper == source.mapper() && !old.cursor.is_empty() && now - old.last_full < 86400)
            .then_some(old.cursor.as_str());
    let (events, cursor, stats) = match collect(source, &previous, token).await {
        Err(Failure::Expired) if token.is_some() => collect(source, &previous, None).await?,
        result => result?,
    };
    let head = Checkpoint {
        mapper: source.mapper(),
        cursor,
        last_success: now,
        last_full: if stats.full { now } else { old.last_full },
    };
    store
        .commit_stream(name, version, &head, &previous, &events)
        .await
        .map_err(|_| Failure::Storage)?;
    Ok(stats)
}
