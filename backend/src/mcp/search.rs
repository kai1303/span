use super::{entities, graph::Graph, operators, records, snippet, Result};
use crate::{
    model::{Outcome, Problem, Snapshot},
    search::{Query, Reply, Search},
};
use rmcp::schemars::{self, JsonSchema};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc};

#[derive(Clone, Copy, Default, Deserialize, Serialize, JsonSchema, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Scope {
    #[default]
    Records,
    Knowledge,
    All,
}

#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Find {
    /// Full text or quoted phrases. Operators: type, is, project, status, label, priority, person, assignee, updated, before, after. Example: type:task is:open updated:7d. Knowledge accepts type and domain, e.g. domain:Architecture type:service for EM or domain:Operations type:service for IC.
    pub(super) query: Option<String>,
    /// Defaults to records. Knowledge searches public graph nodes. All returns a records page plus a separate knowledge page, with the same offset and limit per page.
    #[serde(default)]
    scope: Scope,
    /// Hybrid semantic and keyword retrieval with local Ollama. Quoted phrases always use keyword matching.
    #[serde(default)]
    related: bool,
    /// Sort records by most recently updated instead of relevance.
    #[serde(default)]
    newest: bool,
    /// Optional relevance boost for up to 20 recently viewed public record IDs, most recent first.
    #[serde(default)]
    recent: Vec<String>,
    /// task, project, document, link, meeting, risk, stakeholder, decision, commitment, objective, initiative, budget, metric, service, deployment or incident.
    pub(super) kind: Option<String>,
    pub(super) status: Option<String>,
    /// Filter tasks by the exact project ID.
    pub(super) project_id: Option<String>,
    /// Zero-based row offset.
    offset: Option<usize>,
    /// From 1 to 25, default 10.
    limit: Option<usize>,
}

impl Find {
    pub fn knowledge_only(&self) -> bool {
        self.scope == Scope::Knowledge
    }
    pub fn with_graph(&self) -> bool {
        self.scope != Scope::Records
    }
    pub fn validate(&self) -> Result<()> {
        if !(1..=25).contains(&self.limit.unwrap_or(10)) || self.offset.unwrap_or(0) >= 1_000_000 {
            return Err("Use limit 1–25 and offset 0–999999.");
        }
        if self.recent.len() > 20
            || self
                .recent
                .iter()
                .any(|s| s.is_empty() || s.len() > 256 || s.contains('\0'))
        {
            return Err("Provide up to 20 recent public record IDs.");
        }
        if self
            .query
            .as_ref()
            .is_some_and(|s| s.chars().count() > 512 || s.contains('\0'))
            || [&self.project_id, &self.status, &self.kind]
                .into_iter()
                .flatten()
                .any(|v| v.is_empty() || v.len() > 1024 || v.contains('\0'))
        {
            return Err("Use up to 512 query characters and valid filter values.");
        }
        if self.knowledge_only()
            && (self.newest
                || !self.recent.is_empty()
                || self.kind.is_some()
                || self.status.is_some()
                || self.project_id.is_some())
        {
            return Err("Use type and domain in the query for Knowledge. Record filters are unavailable here.");
        }
        Ok(())
    }
}

// Filter *before* indexing. Removing forbidden hits after pagination would
// leak private matches through counts, ranking, aliases and embeddings.
pub(super) fn public_snapshot(source: &Snapshot) -> Snapshot {
    let visible = records::visible(source);
    let mut snapshot = Snapshot {
        revision: source.revision,
        ..Default::default()
    };
    for row in &source.data.items {
        if !row["id"].as_str().is_some_and(|id| visible.contains(id)) {
            continue;
        }
        let mut safe = json!({});
        for key in [
            "id",
            "kind",
            "title",
            "status",
            "priority",
            "target",
            "health",
            "projectId",
            "owner",
            "people",
            "objectiveId",
            "sourceId",
            "labels",
            "team",
            "pinned",
            "updated",
            "role",
            "category",
            "rationale",
            "summary",
            "body",
        ] {
            if key == "body" && row["kind"] == "link" {
                continue;
            }
            if let Some(v) = row.get(key) {
                safe[key] = v.clone()
            }
        }
        if safe["projectId"]
            .as_str()
            .is_some_and(|id| !visible.contains(id))
        {
            safe["projectId"] = Value::Null
        }
        for (key, fields) in [
            (
                "incident",
                &["serviceId", "severity", "resolvedAt", "causedBy"][..],
            ),
            ("service", &["teamName", "dependencies"][..]),
            ("deployment", &["serviceId", "fixes"][..]),
        ] {
            for sub in fields {
                if let Some(v) = row[key].get(sub) {
                    safe[key][*sub] = v.clone()
                }
            }
        }
        snapshot.data.items.push(safe)
    }
    snapshot
}

fn record_hit(row: &Value, q: &str, hit: &Value) -> Value {
    let mut item = entities::fields(row, false);
    let fields: Vec<_> = ["summary", "body", "rationale"]
        .into_iter()
        .filter_map(|k| row[k].as_str())
        .filter(|s| !s.is_empty())
        .collect();
    if let Some(text) = snippet::excerpt(&fields, q, hit) {
        item["snippet"] = json!(text)
    }
    item
}

fn graph_hit(graph: &Graph, index: usize, q: &str, hit: &Value) -> Option<Value> {
    let id = graph.ids.get(index)?;
    let (title, aliases, text, meta) = graph.rows.get(index)?;
    let node: String = url::form_urlencoded::byte_serialize(id.as_bytes())
        .collect::<String>()
        .replace('+', "%20");
    let mut item = json!({"id":id,"kind":"knowledge","title":title,"nodeType":meta[0],"domain":meta[1],"branch":meta[2],"href":format!("#/knowledge?node={node}")});
    let fields: Vec<_> = text.iter().map(String::as_str).collect();
    if let Some(s) = snippet::excerpt(&fields, q, hit)
        .or_else(|| {
            snippet::excerpt(
                &aliases.iter().map(String::as_str).collect::<Vec<_>>(),
                q,
                &Value::Null,
            )
        })
        .or_else(|| fields.first().map(|s| s.chars().take(168).collect()))
    {
        item["snippet"] = json!(s)
    }
    Some(item)
}

struct Request<'a> {
    engine: &'a Search,
    name: String,
    snapshot: Arc<Snapshot>,
    offset: usize,
    limit: usize,
}

fn unavailable() -> Problem {
    Problem(502, "Search unavailable.".into())
}

impl Request<'_> {
    // Align arbitrary legacy offsets with one or two shared engine pages.
    async fn run(&self, mut query: Query, graph: Option<&Graph>) -> Outcome<Option<Value>> {
        let mut page = self.offset / self.limit + 1;
        let mut skip = self.offset % self.limit;
        query.page_size = Some(self.limit);
        query.page = Some(page);
        if !query.valid() {
            return Err(Problem::invalid("Invalid search filters, dates or page."));
        }
        let rows: HashMap<_, _> = self
            .snapshot
            .data
            .items
            .iter()
            .filter_map(|r| Some((r["id"].as_str()?, r)))
            .collect();
        let mut items = vec![];
        loop {
            query.page = Some(page);
            let response = self
                .engine
                .query(&self.name, self.snapshot.clone(), query.clone())
                .await
                .map_err(|_| unavailable())?;
            // Cached graph queries need only their digest. Copy the projection
            // into the background indexing task only when the engine requests it.
            let response = if matches!(response, Reply::NeedProjection) {
                let mut build = query.clone();
                build.knowledge.as_mut().ok_or_else(unavailable)?.rows =
                    Some(graph.ok_or_else(unavailable)?.rows.clone());
                self.engine
                    .query(&self.name, self.snapshot.clone(), build)
                    .await
                    .map_err(|_| unavailable())?
            } else {
                response
            };
            let Reply::Hits(data) = response else {
                return Ok(None);
            };
            let total = data["total"].as_u64().ok_or_else(unavailable)? as usize;
            for hit in data["hits"]
                .as_array()
                .ok_or_else(unavailable)?
                .iter()
                .skip(skip)
                .take(self.limit - items.len())
            {
                let id = hit["id"].as_str().ok_or_else(unavailable)?;
                let mut item = if let Some(g) = graph {
                    graph_hit(g, id.parse().map_err(|_| unavailable())?, &query.q, hit)
                        .ok_or_else(unavailable)?
                } else {
                    record_hit(rows.get(id).ok_or_else(unavailable)?, &query.q, hit)
                };
                item["rankingScore"] = hit["_rankingScore"].clone();
                items.push(item);
            }
            if skip == 0 || items.len() == self.limit || page * self.limit >= total {
                return Ok(Some(
                    json!({"items":items,"total":total,"offset":self.offset,"limit":self.limit,"hasMore":self.offset+items.len()<total}),
                ));
            }
            page += 1;
            skip = 0;
        }
    }
}

pub(crate) async fn execute(
    engine: &Search,
    projections: &super::Projections,
    name: &str,
    source: &Snapshot,
    input: Find,
    claims: &[Value],
) -> Outcome<Option<Value>> {
    let public = projections.get(name, source);
    let snapshot = public.snapshot.clone();
    let terms = operators::parse(&input, &snapshot.data.items).map_err(Problem::invalid)?;
    let related = input.related && !terms.text.is_empty() && !terms.text.contains('"');
    let request = Request {
        engine,
        name: format!("mcp_{name}"),
        snapshot,
        offset: input.offset.unwrap_or(0),
        limit: input.limit.unwrap_or(10),
    };
    let records = async {
        let recent = input
            .recent
            .iter()
            .filter(|id| {
                request
                    .snapshot
                    .data
                    .items
                    .iter()
                    .any(|row| row["id"] == **id)
            })
            .cloned()
            .collect();
        let query = Query {
            q: terms.text.clone(),
            filters: terms.records,
            related,
            newest: input.newest,
            recent,
            ..Default::default()
        };
        request.run(query, None).await
    };
    let knowledge = async {
        let graph = public.graph(claims);
        let query = Query {
            q: terms.text.clone(),
            knowledge: Some(graph.projection()),
            filters: terms.graph,
            related,
            ..Default::default()
        };
        request.run(query, Some(&graph)).await
    };
    let page = match input.scope {
        Scope::Records => records.await?,
        Scope::Knowledge => knowledge.await?,
        Scope::All => {
            let (records, knowledge) = tokio::try_join!(records, knowledge)?;
            let (Some(mut page), Some(graph)) = (records, knowledge) else {
                return Ok(None);
            };
            page["knowledge"] = graph;
            Some(page)
        }
    };
    let Some(mut result) = page else {
        return Ok(None);
    };
    result["engine"] = json!("meilisearch");
    result["revision"] = json!(source.revision);
    result["workspace"] = json!(name);
    result["scope"] = json!(input.scope);
    result["related"] = json!(related);
    Ok(Some(result))
}
