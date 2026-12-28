use super::{unavailable, Store};
use crate::{
    domain::ownership::{Assignment, History},
    model::{Outcome, Space},
};

impl Store {
    pub async fn ownership_changes(&self, space: Space, revision: u64) -> Outcome<History> {
        let table = self.table(space);
        // Project just the IDs. Even the first edit in today's window needs its
        // predecessor, which may have been recorded months earlier.
        let sql = format!("SELECT id, JSONExtractString(payload, 'owner') AS owner,
            JSONExtractString(payload, 'sourceId') AS source, toUnixTimestamp64Milli(recorded_at) AS at, deleted
            FROM {table} WHERE revision <= {revision} AND
            (kind IN ('project','service','issue','risk','decision','commitment','incident','strategy','objective') OR deleted = 1)
            ORDER BY id, revision SETTINGS output_format_json_quote_64bit_integers=0 FORMAT JSONEachRow");
        let bytes = self.client.query(&sql, vec![]).await?;
        let mut history = History::default();
        for raw in serde_json::Deserializer::from_slice(&bytes).into_iter::<Assignment>() {
            history.push(raw.map_err(|_| unavailable())?);
        }
        Ok(history)
    }
}
