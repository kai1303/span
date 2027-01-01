// The read-only MCP tools expose a bounded window, never the account key or the whole document.
use super::{
    enrichment::Focus,
    mcp,
    sources::{self, Access, CHANGED, INVALID},
    Result, Source,
};
use crate::{
    agents::Agent, domain::activity::reportable_records, model::Space, store::Store,
    sync::apps::model::Row,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub(super) agent: Agent,
    sources: Vec<Source>,
    documents: Vec<String>,
    #[serde(
        default,
        rename = "allDocuments",
        skip_serializing_if = "std::ops::Not::not"
    )]
    all_documents: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    waiting: Vec<String>,
}

impl Selection {
    pub(super) fn valid(&self, scheduled: bool) -> bool {
        let ids: HashSet<_> = self
            .sources
            .iter()
            .map(|s| s.id.as_str())
            .chain(self.waiting.iter().map(String::as_str))
            .collect();
        ids.len() == self.sources.len() + self.waiting.len()
            && (scheduled || self.waiting.is_empty())
            && (!self.all_documents || self.documents.is_empty())
            && self
                .waiting
                .iter()
                .all(|id| matches!(id.as_str(), "slack" | "googlemeet"))
            && ids
                .iter()
                .all(|id| matches!(*id, "slack" | "googlemeet" | "notion" | "confluence"))
            && (!ids.is_empty() || !self.documents.is_empty() || self.all_documents)
            && self.documents.len() <= 20
            && self.documents.iter().collect::<HashSet<_>>().len() == self.documents.len()
    }
    pub(super) fn bound_count(&self) -> usize {
        self.sources.len()
    }

    pub(super) async fn refresh_imports(
        &self,
        store: &Store,
        at: i64,
    ) -> crate::model::Outcome<()> {
        let refresh = async |id: &str| {
            let Some(bound) = self.sources.iter().find(|source| source.id == id) else {
                return Ok(());
            };
            crate::sync::apps::Service::refresh_knowledge(store, id, at, async || {
                // Re-read the authorized identity under the same lock as the import.
                let access = sources::load(store, id)
                    .await
                    .map_err(crate::model::Problem::invalid)?;
                Ok(access.is_some_and(|a| a.knowledge_ready() && *bound == a.source))
            })
            .await
        };
        let (slack, meet, notion, confluence) = tokio::join!(
            refresh("slack"),
            refresh("googlemeet"),
            refresh("notion"),
            refresh("confluence")
        );
        slack.and(meet).and(notion).and(confluence)
    }
    // A future-source opt-in is consumed exactly once. Save the binding before
    // reading any excerpts so a reconnect cannot inherit this authorization.
    pub(super) async fn bind_ready(&mut self, store: &Store) -> Result<()> {
        let mut waiting = vec![];
        for id in &self.waiting {
            if !matches!(id.as_str(), "slack" | "googlemeet") {
                return Err(CHANGED);
            }
            if let Some(access) = sources::load(store, id)
                .await?
                // A previously saved "wait for mentions" cannot authorize a broader history import.
                .filter(|a| a.knowledge_ready() && !a.slack_history())
            {
                self.sources.push(access.source);
            } else {
                waiting.push(id.clone());
            }
        }
        self.waiting = waiting;
        Ok(())
    }
}

pub(super) const BATCH_SIZE: usize = 12;
pub(super) const EXCERPT: usize = 1400;
pub(super) const STRIDE: usize = EXCERPT - 120;
pub(super) type Cursor = BTreeMap<String, usize>;
pub(super) struct Scope {
    all_documents: bool,
    documents: Vec<String>,
    // None for a freshness check. No text leaves the tool on those reads.
    cursor: Option<Cursor>,
    focus: Option<Arc<Focus>>,
}

pub(super) async fn collect(
    store: &Store,
    plan: &Selection,
    cursor: Option<&Cursor>,
    strict: bool,
    focus: Option<Arc<Focus>>,
) -> Result<Vec<(String, Row)>> {
    let mut selected = HashMap::new();
    for source in &plan.sources {
        let access = sources::load(store, &source.id).await?;
        if let Some(mut access) = access.filter(|a| a.source == *source && a.knowledge_ready()) {
            access.knowledge = Some(Scope {
                documents: vec![],
                all_documents: false,
                cursor: cursor.cloned(),
                focus: focus.clone(),
            });
            selected.insert(source.id.clone(), access);
        } else if strict {
            return Err(CHANGED);
        }
    }
    if plan.all_documents || !plan.documents.is_empty() {
        let scope = Scope {
            documents: plan.documents.clone(),
            all_documents: plan.all_documents,
            cursor: cursor.cloned(),
            focus: focus.clone(),
        };
        selected.insert("documents".into(), Access::documents(store, scope));
    }
    let count = selected.len();
    if count == 0 {
        return Ok(vec![]);
    }
    let batches = mcp::collect(selected, store.isolated(), None, false).await?;
    if batches.len() != count {
        return Err(INVALID);
    }
    let mut inputs = vec![];
    for (app, result) in batches {
        let rows = result.map_err(|_| INVALID)?;
        if strict && app == "documents" && !plan.all_documents && rows.len() != plan.documents.len()
        {
            return Err("A selected document is missing or private. Review the selection.");
        }
        inputs.extend(rows.into_iter().map(|row| (app.clone(), row)));
    }
    Ok(inputs)
}

impl Scope {
    pub(super) async fn read(&self, store: &Store, access: &Access) -> Result<Vec<Row>> {
        let source = &access.source;
        let mut rows = if source.id == "documents" {
            let snapshot = store.read(Space::Personal).await.map_err(|_| INVALID)?;
            let items = &snapshot.data.items;
            let allowed = reportable_records(items, &["document"]);
            items
                .iter()
                .filter_map(|r| {
                    let id = r["id"].as_str()?;
                    if !allowed.contains(id)
                        || (!self.all_documents && !self.documents.iter().any(|s| s == id))
                    {
                        return None;
                    }
                    Some(Row {
                        title: r["title"].as_str()?.chars().take(160).collect(),
                        detail: id.into(),
                        url: format!("#/documents/{id}"),
                        body: r["body"].as_str()?.into(),
                    })
                })
                .collect::<Vec<_>>()
        } else {
            access.imported()?
        };
        // Keep all revision hashes for invalidation, but return at most a
        // batch plus one unfinished document to the local MCP client.
        let mut unfinished = 0;
        for row in &mut rows {
            // Bind evidence to both the connection and the complete input revision.
            let revision = format!(
                "{:x}",
                Sha256::digest(
                    json!([source.binding, row.title, row.detail, row.url, row.body]).to_string()
                )
            );
            if source.id == "slack" {
                row.title = format!(
                    "{} · {}",
                    if access.slack_history() {
                        row.title.as_str()
                    } else {
                        "Mention"
                    },
                    row.detail.chars().take(120).collect::<String>()
                );
            }
            if matches!(source.id.as_str(), "slack" | "googlemeet") {
                let host = if source.id == "slack" {
                    "slack.com"
                } else {
                    "google.com"
                };
                if !url::Url::parse(&row.url).is_ok_and(|u| {
                    u.scheme() == "https"
                        && u.username().is_empty()
                        && u.password().is_none()
                        && u.domain()
                            .is_some_and(|d| d == host || d.ends_with(&format!(".{host}")))
                }) {
                    row.url.clear();
                }
            }
            row.body = match (&self.cursor, &self.focus) {
                (_, Some(_)) if unfinished > BATCH_SIZE => String::new(),
                (_, Some(focus)) => focus.window(&source.id, &revision, &row.body),
                (None, None) => String::new(),
                (Some(_), None)
                    if (self.all_documents || source.id == "slack") && unfinished > BATCH_SIZE =>
                {
                    String::new()
                }
                (Some(cursor), None) => row
                    .body
                    .chars()
                    .skip(*cursor.get(&revision).unwrap_or(&0))
                    // Include one extra character to tell a complete last window from a continuation.
                    .take((BATCH_SIZE - 1) * STRIDE + EXCERPT + 1)
                    .collect(),
            };
            if !row.body.is_empty() {
                unfinished += 1;
            }
            row.detail = revision;
        }
        Ok(rows)
    }
}
