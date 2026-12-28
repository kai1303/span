use super::{transport::ClickHouse, unavailable, Store};
use crate::{assessments::Invitation, model::Outcome};

#[derive(Clone)]
pub struct Invitations {
    client: ClickHouse,
    table: String,
}

impl Invitations {
    pub async fn open(local: Option<&Store>) -> Outcome<Self> {
        let (client, database) = match local {
            Some(store) => (store.client.clone(), store.database.as_str()),
            None => (ClickHouse::local()?, "span_assessments"),
        };
        if local.is_none() {
            client
                .query("CREATE DATABASE IF NOT EXISTS span_assessments", vec![])
                .await?;
        }
        let table = format!("{database}.assessment_invitations");
        client.query(&format!("CREATE TABLE IF NOT EXISTS {table} (
            id String, subject String, digest String, stage UInt8, payload String, retain_until UInt32
        ) ENGINE=ReplacingMergeTree(stage) ORDER BY (subject,id)
        TTL toDateTime(retain_until) DELETE"), vec![]).await?;
        Ok(Self { client, table })
    }

    pub async fn append(&self, row: &Invitation) -> Outcome<()> {
        let body = serde_json::json!({"id":row.id, "subject":row.subject, "digest":row.digest,
            "stage":row.stage, "payload":serde_json::to_string(row).map_err(|_|unavailable())?,
            "retain_until":row.expires + 30*86400});
        self.client
            .query(
                &format!(
                    "INSERT INTO {} SETTINGS async_insert=0 FORMAT JSONEachRow",
                    self.table
                ),
                body.to_string().into_bytes(),
            )
            .await?;
        Ok(())
    }

    pub async fn read(
        &self,
        subject: Option<&str>,
        digest: Option<&str>,
    ) -> Outcome<Vec<Invitation>> {
        // The digest never changes, including on withdrawal, so filtering cannot revive an older version.
        let sql = format!(
            "SELECT payload FROM {} FINAL
            WHERE (subject={{subject:String}} OR digest={{digest:String}})
            AND stage < 3 AND retain_until > toUnixTimestamp(now()) FORMAT TabSeparatedRaw",
            self.table
        );
        let bytes = self
            .client
            .query_with_params(
                &sql,
                vec![],
                &[
                    ("param_subject", subject.unwrap_or_default()),
                    ("param_digest", digest.unwrap_or_default()),
                ],
            )
            .await?;
        bytes
            .split(|b| *b == b'\n')
            .filter(|line| !line.is_empty())
            .map(|line| serde_json::from_slice(line).map_err(|_| unavailable()))
            .collect()
    }
}
