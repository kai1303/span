use super::{Index, Local};
use reqwest::Method;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub(super) struct Retained {
    pub fingerprints: HashMap<String, [u8; 32]>,
    pub exact: HashSet<String>,
}

impl Index {
    pub(super) async fn sync(
        &mut self,
        local: &Local,
        uid: &str,
        revision: u64,
        digest: Option<String>,
        docs: &mut [Value],
        retained: Retained,
    ) -> Result<(), ()> {
        let base = format!("/indexes/{uid}");
        if !self.initialized {
            local
                .task(
                    Method::PATCH,
                    &format!("{base}/settings"),
                    &json!({
                        "searchableAttributes":["title","identifiers","text","metadata"],
                        "pagination":{"maxTotalHits":1000000},
                        "filterableAttributes":[
                            "person","status","label","project","scope","domain","branch","exactId","exactTitle",
                            "kind","assignee","flags","priority","updated","nodeType"
                        ],
                        "sortableAttributes":["updated","id"],
                        "rankingRules":["sort","words","typo","proximity","exactness","attribute","stage:asc","updated:desc","id:asc"],
                        "embedders":{"local":{"source":"userProvided","dimensions":384}}
                    }),
                )
                .await?;
            self.initialized = true;
        }
        // A failed batch can leave writes in flight. Clear the derived documents
        // before another revision, even if a user reverted to an older field value.
        if self.reset_documents {
            local
                .task(Method::DELETE, &format!("{base}/documents"), &Value::Null)
                .await?;
            self.fingerprints.clear();
            self.embedded.clear();
        }
        if self.revision != Some(revision) || self.digest != digest {
            self.revision = None;
            self.reset_documents = true;
            let mut next = retained.fingerprints;
            let mut batch = Vec::new();
            let mut bytes = 0;
            self.exact = retained.exact;
            self.ranked = Default::default();
            self.pages = Default::default();
            for doc in docs {
                use crate::domain::search::filter_key;
                let title = filter_key(&doc["title"].as_str().unwrap_or_default().to_lowercase());
                let ids = doc["identifiers"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(|s| filter_key(&s.to_lowercase()))
                    .collect::<Vec<_>>();
                self.exact.insert(title.clone());
                self.exact.extend(ids.iter().cloned());
                doc["exactTitle"] = json!(title);
                doc["exactId"] = json!(ids);
                let id = doc["id"].as_str().ok_or(())?;
                let raw = serde_json::to_vec(doc).map_err(|_| ())?;
                let hash: [u8; 32] = Sha256::digest(&raw).into();
                next.insert(id.to_owned(), hash);
                if self.fingerprints.get(id) == Some(&hash) {
                    continue;
                }
                self.embedded.remove(id);
                batch.push(doc);
                bytes += raw.len();
                if bytes >= 4_000_000 {
                    local
                        .task(
                            Method::POST,
                            &format!("{base}/documents?primaryKey=id"),
                            &json!(batch),
                        )
                        .await?;
                    batch.clear();
                    bytes = 0;
                }
            }
            if !batch.is_empty() {
                local
                    .task(
                        Method::POST,
                        &format!("{base}/documents?primaryKey=id"),
                        &json!(batch),
                    )
                    .await?;
            }
            let gone: Vec<_> = self
                .fingerprints
                .keys()
                .filter(|k| !next.contains_key(*k))
                .collect();
            if !gone.is_empty() {
                local
                    .task(
                        Method::POST,
                        &format!("{base}/documents/delete-batch"),
                        &json!(gone),
                    )
                    .await?;
            }
            self.embedded.retain(|id| next.contains_key(id));
            self.fingerprints = next;
            self.revision = Some(revision);
            self.digest = digest;
            self.reset_documents = false;
        }
        Ok(())
    }
}
