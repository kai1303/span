use super::{unavailable, Store};
use crate::model::Outcome;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Deserialize)]
struct Row {
    key: String,
    value: String,
}

impl Store {
    pub(super) async fn init_sync(&self) -> Outcome<()> {
        let sql = format!(
            "CREATE TABLE IF NOT EXISTS {}.sync_log (
          stream String, key String, version UInt64, payload String,
          recorded_at DateTime64(3) DEFAULT now64(3)
        ) ENGINE=MergeTree ORDER BY (stream,key,version)",
            self.database
        );
        self.client.query(&sql, vec![]).await?;
        Ok(())
    }
    pub fn isolated(&self) -> bool {
        self.database.starts_with("workspace_test_")
    }

    pub async fn stream<T>(&self, name: &str) -> Outcome<(u64, T, BTreeMap<String, String>)>
    where
        T: Default + for<'de> Deserialize<'de>,
    {
        let sql = format!(
            "SELECT key, argMax(payload,version) AS value
          FROM {}.sync_log WHERE stream={{name:String}} GROUP BY key
          HAVING value!='' FORMAT JSONEachRow",
            self.database
        );
        let raw = self
            .client
            .query_with_params(&sql, vec![], &[("param_name", name)])
            .await?;
        let mut head = (0, T::default());
        let mut events = BTreeMap::new();
        for row in serde_json::Deserializer::from_slice(&raw).into_iter::<Row>() {
            let row = row.map_err(|_| unavailable())?;
            if row.key.is_empty() {
                head = serde_json::from_str(&row.value).map_err(|_| unavailable())?;
            } else {
                events.insert(row.key, row.value);
            }
        }
        Ok((head.0, head.1, events))
    }

    // Check the revision using only key columns. Include the database identity
    // so two workspaces with the same revision can never share a projection.
    pub(crate) async fn head_revision(&self, stream: &str) -> Outcome<(String, u64)> {
        let sql = format!(
            "SELECT max(version) FROM {}.sync_log WHERE stream={{stream:String}} AND key='' FORMAT TabSeparated",
            self.database
        );
        let raw = self
            .client
            .query_with_params(&sql, vec![], &[("param_stream", stream)])
            .await?;
        let version = std::str::from_utf8(&raw)
            .ok()
            .and_then(|s| s.trim().parse().ok())
            .ok_or_else(unavailable)?;
        Ok((self.database.clone(), version))
    }

    // Head-only streams persist a full snapshot per revision. Read the primary
    // key backwards in small blocks instead of aggregating all prior snapshots.
    pub async fn latest_head<T>(&self, stream: &str) -> Outcome<(u64, T)>
    where
        T: Default + for<'de> Deserialize<'de>,
    {
        let sql = format!(
            "SELECT concat(payload, ' ') FROM {}.sync_log
             PREWHERE stream={{stream:String}} AND key=''
             ORDER BY stream DESC, key DESC, version DESC LIMIT 1
             SETTINGS optimize_read_in_order=1, max_threads=1, max_block_size=1 FORMAT RawBLOB",
            self.database
        );
        let raw = self
            .client
            .query_with_params(&sql, vec![], &[("param_stream", stream)])
            .await?;
        // Trailing JSON whitespace distinguishes a corrupt empty head from no row.
        if raw.is_empty() {
            return Ok((0, T::default()));
        }
        serde_json::from_slice(&raw).map_err(|_| unavailable())
    }

    // Fetch a single head or cached item without loading every article in a feed.
    pub async fn stream_value<T: for<'de> Deserialize<'de>>(
        &self,
        stream: &str,
        key: &str,
    ) -> Outcome<Option<T>> {
        let sql = format!("SELECT key, argMax(payload,version) AS value FROM {}.sync_log
            WHERE stream={{stream:String}} AND key={{key:String}} GROUP BY key HAVING value!='' FORMAT JSONEachRow", self.database);
        let raw = self
            .client
            .query_with_params(
                &sql,
                vec![],
                &[("param_stream", stream), ("param_key", key)],
            )
            .await?;
        if raw.is_empty() {
            return Ok(None);
        }
        let row: Row = serde_json::from_slice(&raw).map_err(|_| unavailable())?;
        serde_json::from_str(&row.value)
            .map(Some)
            .map_err(|_| unavailable())
    }

    // Inspect connection heads in one snapshot without transferring their cached event rows.
    pub async fn stream_heads(
        &self,
        names: &[String],
    ) -> Outcome<BTreeMap<String, serde_json::Value>> {
        let sql=format!("SELECT stream AS key, argMax(payload,version) AS value FROM {}.sync_log WHERE sync_log.key='' AND stream IN (SELECT arrayJoin(splitByChar(',',{{names:String}}))) GROUP BY stream FORMAT JSONEachRow", self.database);
        let raw = self
            .client
            .query_with_params(&sql, vec![], &[("param_names", &names.join(","))])
            .await?;
        let mut heads = BTreeMap::new();
        for item in serde_json::Deserializer::from_slice(&raw).into_iter::<Row>() {
            let row = item.map_err(|_| unavailable())?;
            let (_, data): (u64, serde_json::Value) =
                serde_json::from_str(&row.value).map_err(|_| unavailable())?;
            heads.insert(row.key, data);
        }
        Ok(heads)
    }

    // One unpartitioned, synchronous block. The head and changed values become visible together.
    pub async fn commit_stream<T: Serialize>(
        &self,
        stream: &str,
        old: u64,
        head: &T,
        before: &BTreeMap<String, String>,
        after: &BTreeMap<String, String>,
    ) -> Outcome<()> {
        let version = old.checked_add(1).ok_or_else(unavailable)?;
        let mut body = Vec::new();
        let mut count = 0;
        let mut push = |key: &str, payload: &str| -> Outcome<()> {
            count += 1;
            serde_json::to_writer(
                &mut body,
                &serde_json::json!({"stream":stream,"key":key,"version":version,"payload":payload}),
            )
            .map_err(|_| unavailable())?;
            body.push(b'\n');
            Ok(())
        };
        push(
            "",
            &serde_json::to_string(&(version, head)).map_err(|_| unavailable())?,
        )?;
        for (id, v) in after {
            if before.get(id) != Some(v) {
                push(id, v)?;
            }
        }
        for id in before.keys() {
            if !after.contains_key(id) {
                push(id, "")?;
            }
        }
        if count > 50001 || body.len() > 40_000_000 {
            return Err(unavailable());
        }
        let sql=format!("INSERT INTO {}.sync_log SETTINGS async_insert=0, input_format_parallel_parsing=0, max_insert_block_size=50001 FORMAT JSONEachRow",self.database);
        self.client.query(&sql, body).await?;
        Ok(())
    }
}

#[cfg(test)]
impl Store {
    pub(crate) async fn new_calendar_fixture() -> Self {
        let store = Self {
            role: super::Role::Manager,
            database: format!("workspace_test_{}", uuid::Uuid::new_v4().simple()),
            client: super::ClickHouse::local().unwrap(),
        };
        store.initialize().await.unwrap();
        store
    }
    pub(crate) async fn drop_calendar_fixture(&self) {
        assert!(self.isolated());
        self.client
            .query(&format!("DROP DATABASE {} SYNC", self.database), vec![])
            .await
            .unwrap();
    }
}
