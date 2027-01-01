mod activity;
mod assessments;
mod ownership;
mod transitions;
pub use assessments::Invitations;
mod cache;
mod chats;
pub use cache::Snapshots;
mod rows;
mod sync;
#[cfg(test)]
mod tests;
mod transport;

use crate::model::{Outcome, Problem, Snapshot, Space, Workspace};
use transport::ClickHouse;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Manager,
    Contributor,
}

#[derive(Clone)]
pub struct Store {
    pub role: Role,
    client: ClickHouse,
    database: String,
}

fn unavailable() -> Problem {
    Problem(
        503,
        "Cannot reach ClickHouse. Start npm run db and retry.".into(),
    )
}

fn test_database(name: &str) -> Outcome<String> {
    if name.strip_prefix("workspace_test_").is_some_and(|suffix| {
        !suffix.is_empty()
            && suffix
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_')
    }) {
        Ok(name.to_owned())
    } else {
        Err(Problem(503, "Invalid WORKSPACE_TEST_DB.".into()))
    }
}

impl Store {
    pub async fn connect(role: Role) -> Outcome<Self> {
        let database = match std::env::var_os("WORKSPACE_TEST_DB") {
            Some(name) => {
                let base = test_database(name.to_str().unwrap_or_default())?;
                match role {
                    Role::Manager => base,
                    Role::Contributor => format!("{base}_ic"),
                }
            }
            None => match role {
                Role::Manager => "workspace_em".into(),
                Role::Contributor => "workspace_ic".into(),
            },
        };
        let store = Self {
            role,
            client: ClickHouse::local()?,
            database,
        };
        store.initialize().await?;
        Ok(store)
    }

    fn table(&self, space: Space) -> String {
        let table = match space {
            Space::Personal => "changes",
            Space::Example => "example_changes",
        };
        format!("{}.{table}", self.database)
    }

    async fn initialize(&self) -> Outcome<()> {
        let create = format!("CREATE DATABASE IF NOT EXISTS {}", self.database);
        self.client.query(&create, vec![]).await?;
        for space in [Space::Personal, Space::Example] {
            let table = self.table(space);
            let sql = format!(
                "CREATE TABLE IF NOT EXISTS {table} (
                id String, revision UInt64, kind LowCardinality(String), project_id String,
                status LowCardinality(String), title String, target String, deleted UInt8,
                payload String, recorded_at DateTime64(3) DEFAULT now64(3)
            ) ENGINE=MergeTree ORDER BY (id, revision)"
            );
            self.client.query(&sql, vec![]).await?;
        }
        self.init_sync().await
    }

    pub async fn read(&self, space: Space) -> Outcome<Snapshot> {
        let table = self.table(space);
        let sql = format!("SELECT id, max(revision) AS version, argMax(payload, revision) AS value
            FROM {table} GROUP BY id SETTINGS output_format_json_quote_64bit_integers=0 FORMAT JSONEachRow");
        rows::decode(&self.client.query(&sql, vec![]).await?)
    }

    pub async fn append(&self, space: Space, old: &Snapshot, new: &Workspace) -> Outcome<u64> {
        let revision = old.revision.checked_add(1).ok_or_else(unavailable)?;
        let body = rows::encode(&old.data, new, revision)?;
        if body.is_empty() {
            return Ok(old.revision);
        }
        // One synchronous block into the unpartitioned MergeTree per revision.
        let table = self.table(space);
        let sql = format!(
            "INSERT INTO {table} SETTINGS async_insert=0,
            input_format_parallel_parsing=0, max_insert_block_size=10001 FORMAT JSONEachRow"
        );
        self.client.query(&sql, body).await?;
        Ok(revision)
    }
}
