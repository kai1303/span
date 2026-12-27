use super::{unavailable, Store};
use crate::{
    domain::activity::{Activity, Version, LIMIT},
    model::{Outcome, Space},
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Row {
    revision: u64,
    at: i64,
    payload: String,
}

impl Store {
    pub async fn activity(&self, space: Space, id: &str, revision: u64) -> Outcome<Vec<Activity>> {
        let mut events = Vec::new();
        let mut newer: Option<Version> = None;
        let mut through = revision;
        // One extra row supplies the predecessor of the oldest visible change.
        // A comments-only edit may require another page to fill the timeline.
        let page_size = LIMIT + 1;
        let table = self.table(space);
        'pages: loop {
            let sql = format!(
                "SELECT revision, toUnixTimestamp64Milli(recorded_at) AS at, payload
                 FROM {table} WHERE id = {{id:String}} AND revision <= {through}
                 ORDER BY revision DESC LIMIT {page_size}
                 SETTINGS output_format_json_quote_64bit_integers=0 FORMAT JSONEachRow"
            );
            let bytes = self
                .client
                .query_with_params(&sql, vec![], &[("param_id", id)])
                .await?;
            let mut count = 0;
            for row in serde_json::Deserializer::from_slice(&bytes).into_iter::<Row>() {
                let row = row.map_err(|_| unavailable())?;
                // Tombstones have an empty payload and a metadata kind. Never
                // filter by kind in SQL or an earlier use of the ID could leak.
                if row.payload.is_empty() {
                    break 'pages;
                }
                let version = Version {
                    revision: row.revision,
                    at: row.at,
                    record: serde_json::from_str(&row.payload).map_err(|_| unavailable())?,
                };
                if let Some(change) = newer
                    .replace(version)
                    .and_then(|v| v.activity(newer.as_ref()))
                {
                    events.push(change);
                    if events.len() == LIMIT {
                        break 'pages;
                    }
                }
                count += 1;
                through = row.revision.saturating_sub(1);
            }
            if count < page_size || through == 0 {
                break;
            }
        }
        if events.len() < LIMIT {
            events.extend(newer.and_then(|v| v.activity(None)));
        }
        events.reverse();
        Ok(events)
    }
}
