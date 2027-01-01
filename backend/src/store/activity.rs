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

#[derive(Deserialize, serde::Serialize)]
pub struct RecordChange {
    revision: u64,
    at: i64,
    record: Option<String>,
    kind: String,
    operation: String,
    fields: Vec<String>,
}

impl Store {
    pub async fn workspace_activity(
        &self,
        space: Space,
        revision: u64,
        offset: usize,
    ) -> Outcome<Vec<RecordChange>> {
        let table = self.table(space);
        let limit = LIMIT + 1;
        // Compare indexed columns before paging. Never return payloads, historical
        // values or a link from a deletion to a later record reusing the same ID.
        let sql = format!(
            "SELECT revision, at, if(deleted, NULL, id) AS record, record_kind AS kind,
                    multiIf(deleted, 'deleted', created, 'created', 'updated') AS operation,
                    if(deleted OR created, [], changes) AS fields
             FROM (
                SELECT id, revision, toUnixTimestamp64Milli(recorded_at) AS at, deleted,
                       maxIf(revision, deleted = 1) OVER (PARTITION BY id) AS last_delete,
                       if(deleted, lagInFrame(toString(kind)) OVER versions, toString(kind)) AS record_kind,
                       lagInFrame(deleted, 1, toUInt8(1)) OVER versions AS created,
                       arrayFilter(x -> x != '', [
                         if(status != lagInFrame(status) OVER versions, 'status', ''),
                         if(title != lagInFrame(title) OVER versions, 'title', ''),
                         if(target != lagInFrame(target) OVER versions, 'target date', ''),
                         if(project_id != lagInFrame(project_id) OVER versions, 'project', '')
                       ]) AS changes
                FROM {table}
                WHERE revision <= {revision} AND NOT startsWith(id, '@')
                WINDOW versions AS (PARTITION BY id ORDER BY revision)
             )
             WHERE revision >= last_delete
             ORDER BY revision DESC, id ASC LIMIT {limit} OFFSET {offset}
             SETTINGS output_format_json_quote_64bit_integers=0 FORMAT JSONEachRow"
        );
        let bytes = self.client.query(&sql, vec![]).await?;
        serde_json::Deserializer::from_slice(&bytes)
            .into_iter::<RecordChange>()
            .map(|event| event.map_err(|_| unavailable()))
            .collect()
    }
}
