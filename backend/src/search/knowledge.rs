use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

// Knowledge's visibility rules and graph live in the client. Accept only its
// display projection. The ordinal is meaningful only within this exact digest.
type Entry = (String, Vec<String>, Vec<String>, Vec<String>);

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Knowledge {
    pub digest: String,
    pub rows: Option<Vec<Entry>>,
}

impl Knowledge {
    pub fn valid(&self) -> bool {
        self.digest.len() == 64
            && self.digest.bytes().all(|b| b.is_ascii_hexdigit())
            && self.rows.as_ref().is_none_or(|rows| {
                rows.len() <= 100_000
                    && rows.iter().all(|(title, aliases, text, meta)| {
                        std::iter::once(title)
                            .chain(aliases)
                            .chain(text)
                            .chain(meta)
                            .all(|v| !v.contains('\0'))
                    })
                    && format!("{:x}", Sha256::digest(serde_json::to_vec(rows).unwrap()))
                        == self.digest
            })
    }

    // The API exposes dense row numbers, but uses content keys internally.
    // Reordering or inserting one node must not invalidate its neighbours'
    // vectors. Equal display rows still represent distinct graph nodes.
    pub(super) fn documents(
        self,
        previous: &super::Index,
        embed: bool,
    ) -> (Layout, Vec<Value>, super::index::Retained) {
        let mut retained = super::index::Retained::default();
        use crate::domain::search::filter_key;
        let mut layout = Layout::default();
        let mut occurrences = std::collections::HashMap::<[u8; 32], usize>::new();
        let mut docs = vec![];
        for row in self.rows.unwrap_or_default() {
            let hash = Sha256::digest(serde_json::to_vec(&row).unwrap());
            let n = occurrences.entry(hash.into()).or_default();
            let id = format!("{:x}_{}", hash, n);
            *n += 1;
            let (title, aliases, text, mut metadata) = row;
            // Reuse filter metadata and skip document construction, serialization,
            // and Meilisearch writes for unchanged rows. A failed batch must
            // rebuild every row after clearing the disposable index.
            if !previous.reset_documents && (!embed || previous.embedded.contains(&id)) {
                if let Some(&position) = previous.layout.positions.get(&id) {
                    let fields = &previous.layout.fields[position];
                    retained
                        .fingerprints
                        .insert(id.clone(), previous.fingerprints[&id]);
                    retained.exact.insert(filter_key(&title.to_lowercase()));
                    retained
                        .exact
                        .extend(aliases.iter().map(|a| filter_key(&a.to_lowercase())));
                    layout.positions.insert(id, layout.fields.len());
                    layout.fields.push(fields.clone());
                    continue;
                }
            }
            let meta = |i: usize| metadata.get(i).map(String::as_str).unwrap_or_default();
            let keys = [
                filter_key(&meta(0).to_lowercase()),
                filter_key(meta(1)),
                filter_key(meta(2)),
            ];
            metadata.extend(aliases.iter().cloned());
            docs.push(json!({
                "id":id,"title":title,"nodeType":keys[0],"domain":keys[1],"branch":keys[2],
                "identifiers":aliases,"text":text,"metadata":metadata,"_vectors":{"local":null}
            }));
            layout.positions.insert(id, layout.fields.len());
            layout.fields.push(keys);
        }
        (layout, docs, retained)
    }
}

#[derive(Default)]
pub(super) struct Layout {
    positions: std::collections::HashMap<String, usize>,
    fields: Vec<[String; 3]>,
}

impl Layout {
    pub fn translate(&self, page: &mut Value) -> Result<(), ()> {
        for hit in page["hits"].as_array_mut().ok_or(())? {
            let position = self
                .positions
                .get(hit["id"].as_str().ok_or(())?)
                .ok_or(())?;
            hit["id"] = json!(position.to_string());
        }
        Ok(())
    }

    // Browsing an empty query follows the supplied display order. Keep this
    // order out of Meilisearch so moves require no writes or vector patches.
    pub fn browse(&self, filters: &super::Filters, offset: usize, size: usize) -> (Value, usize) {
        let keys = [&filters.node_type, &filters.domain, &filters.branch]
            .map(|s| (!s.is_empty()).then(|| crate::domain::search::filter_key(s)));
        let mut hits = vec![];
        let mut total = 0;
        for (i, fields) in self.fields.iter().enumerate() {
            if keys
                .iter()
                .zip(fields)
                .all(|(key, field)| key.as_ref().is_none_or(|k| k == field))
            {
                if total >= offset && hits.len() < size {
                    hits.push(json!({"id":i.to_string(),"_rankingScore":1.0}))
                }
                total += 1;
            }
        }
        (Value::Array(hits), total)
    }
}

#[test]
fn moved_and_duplicate_nodes_retain_keys_but_return_new_positions() {
    let build = |titles: &[&str]| {
        Knowledge {
            digest: String::new(),
            rows: Some(
                titles
                    .iter()
                    .map(|s| (s.to_string(), vec![], vec![], vec![]))
                    .collect(),
            ),
        }
        .documents(&super::Index::default(), false)
    };
    let (_, old, _) = build(&["A", "A", "B"]);
    let (layout, new, _) = build(&["B", "X", "A", "A"]);
    assert_ne!(old[0]["id"], old[1]["id"]);
    assert_eq!(old[2], new[0]);
    assert_eq!(old[0..2], new[2..4]);
    let mut page = json!({"hits":[{"id":old[1]["id"]}]});
    layout.translate(&mut page).unwrap();
    assert_eq!(page["hits"][0]["id"], "3");
}
