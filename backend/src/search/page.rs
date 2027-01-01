use super::{Knowledge, Local};
use crate::domain::search::filter_key;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Default, Clone, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Filters {
    pub(crate) person: String,
    pub(crate) project: String,
    pub(crate) label: String,
    pub(crate) status: String,
    pub(crate) domain: String,
    pub(crate) branch: String,
    #[serde(rename = "nodeType")]
    pub(crate) node_type: String,
    pub(crate) assignee: String,
    pub(crate) kind: String,
    pub(crate) priority: String,
    pub(crate) flags: Vec<String>,
    pub(crate) before: Option<i64>,
    pub(crate) after: Option<i64>,
}

#[derive(Default, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Query {
    pub q: String,
    #[serde(skip_serializing)] // Index state is already scoped by workspace and graph digest.
    pub knowledge: Option<Knowledge>,
    #[serde(default)]
    pub related: bool,
    #[serde(default)]
    pub prepare: bool,
    #[serde(default)]
    pub(crate) filters: Filters,
    #[serde(default)]
    pub(crate) newest: bool,
    #[serde(default)]
    pub(crate) recent: Vec<String>,
    pub(crate) scope: Option<String>,
    pub(crate) page: Option<usize>,
    pub(crate) page_size: Option<usize>,
}

impl Query {
    pub fn valid(&self) -> bool {
        let kb = self.knowledge.is_some();
        let scope = self.scope.as_deref().unwrap_or("All");
        if !matches!(scope, "All" | "Tasks" | "Projects" | "Documents")
            || (kb && (scope != "All" || self.newest))
        {
            return false;
        }
        if self.recent.len() > 20
            || (kb && !self.recent.is_empty())
            || self
                .recent
                .iter()
                .any(|id| id.is_empty() || id.len() > 256 || id.contains('\0'))
        {
            return false;
        }
        let size = self.size();
        if !(1..=200).contains(&size) || !(1..=1_000_000 / size).contains(&self.number()) {
            return false;
        }
        let f = &self.filters;
        if (kb && (f.before.is_some() || f.after.is_some() || !f.flags.is_empty()))
            || f.before.zip(f.after).is_some_and(|(b, a)| b <= a)
            || f.flags.len() > 4
            || f.flags.iter().any(|v| {
                !matches!(
                    v.as_str(),
                    "open" | "closed" | "pinned" | "personal" | "unassigned"
                )
            })
        {
            return false;
        }
        for (field, value) in self.fields() {
            if !value.is_empty()
                && (kb != matches!(field, "domain" | "branch" | "nodeType")
                    || value.len() > 1024
                    || value.contains('\0'))
            {
                return false;
            }
        }
        self.q.chars().count() <= 512
            && !self.q.contains('\0')
            && if self.prepare {
                self.q.is_empty()
            } else {
                !self.q.is_empty() || self.page.is_some()
            }
    }

    fn number(&self) -> usize {
        self.page.unwrap_or(1)
    }
    fn size(&self) -> usize {
        self.page_size.unwrap_or(50)
    }

    fn fields(&self) -> [(&'static str, &str); 10] {
        let f = &self.filters;
        [
            ("person", &f.person),
            ("project", &f.project),
            ("status", &f.status),
            ("label", &f.label),
            ("domain", &f.domain),
            ("branch", &f.branch),
            ("nodeType", &f.node_type),
            ("assignee", &f.assignee),
            ("kind", &f.kind),
            ("priority", &f.priority),
        ]
    }

    pub(super) async fn run(
        &self,
        local: &Local,
        uid: &str,
        kb: bool,
        index: &super::Index,
    ) -> Result<Value, ()> {
        let path = format!("/indexes/{uid}/search");
        let mut filters: Vec<_> = self
            .fields()
            .into_iter()
            .filter(|(_, v)| !v.is_empty())
            .map(|(k, v)| format!("{k} = \"{}\"", filter_key(v)))
            .collect();
        for flag in &self.filters.flags {
            filters.push(format!("flags = \"{}\"", filter_key(flag)));
        }
        if let Some(before) = self.filters.before {
            filters.push(format!("updated < {before}"));
        }
        if let Some(after) = self.filters.after {
            filters.push(format!("updated >= {after}"));
        }
        let scope = self.scope.as_deref().unwrap_or("All");
        let lower = self.q.to_lowercase();
        let owned = if kb {
            lower
                .strip_prefix("who owns ")
                .map(|s| s.strip_prefix("the ").unwrap_or(s).trim_end_matches('?'))
        } else {
            None
        };
        let q = owned
            .map(|s| format!("owns {s}"))
            .unwrap_or_else(|| self.q.clone());
        let mut body = json!({
            "q":q, "matchingStrategy":"all","attributesToRetrieve":["id"],"showRankingScore":true,
            "filter":filters,"page":self.number(),"hitsPerPage":self.size()
        });
        if kb && q.is_empty() {
            let (hits, total) = index.layout.browse(
                &self.filters,
                (self.number() - 1) * self.size(),
                self.size(),
            );
            return self.result(hits, total, counts(total, &Value::Null));
        }
        if self.related || owned.is_some() || lower.matches('"').count() >= 2 {
            // Meilisearch hybrid retrieval can change the candidate set with
            // hitsPerPage. Rank a fixed window once, independently of UI pages.
            let key = super::cache::key(&(&self.q, &body["filter"], self.related))?;
            let ranked = index
                .ranked
                .load(
                    key,
                    super::ranked::Ranked::load(
                        local,
                        &path,
                        body,
                        uid,
                        self.related,
                        kb,
                        &lower,
                        owned,
                    ),
                )
                .await?;
            let (hits, total) = ranked.page(
                scope,
                self.newest,
                (self.number() - 1) * self.size(),
                self.size(),
                &self.recent,
            );
            return self.result(hits, total, ranked.counts.clone());
        }
        if self.rerank() {
            body["page"] = json!(1);
            body["hitsPerPage"] = json!(self.window_size());
            body["attributesToRetrieve"] =
                json!(["id", "title", "exactId", "exactTitle", "active"]);
        }
        if self.newest {
            body["sort"] = json!(["updated:desc", "id:asc"]);
        }
        if !kb {
            body["facets"] = json!(["scope"]);
        }
        if !self.newest && !lower.is_empty() && index.exact.contains(&filter_key(&lower)) {
            return self
                .pinned(local, &path, body, scope, &filter_key(&lower), kb)
                .await;
        }
        let mut all = if scope != "All" {
            let mut stats = body.clone();
            stats["hitsPerPage"] = json!(1);
            stats["page"] = json!(1);
            body["filter"]
                .as_array_mut()
                .ok_or(())?
                .push(json!(format!("scope = {scope}")));
            body.as_object_mut().ok_or(())?.remove("facets");
            Some(local.call(Method::POST, &path, Some(&stats)).await?)
        } else {
            None
        };
        let mut response = local.call(Method::POST, &path, Some(&body)).await?;
        let total = response["totalHits"].as_u64().ok_or(())? as usize;
        let stats = all.as_mut().unwrap_or(&mut response);
        let counts = counts(
            stats["totalHits"].as_u64().ok_or(())? as usize,
            &stats["facetDistribution"]["scope"],
        );
        self.keyword_result(response["hits"].take(), total, counts, kb)
    }

    // Global priority has to be decided before slicing, including when a single
    // title matches more than one page. Use disjoint filters for each tier.
    async fn pinned(
        &self,
        local: &Local,
        path: &str,
        mut body: Value,
        scope: &str,
        key: &str,
        kb: bool,
    ) -> Result<Value, ()> {
        body["page"] = json!(1);
        body["hitsPerPage"] = json!(1);
        let stats = local.call(Method::POST, path, Some(&body)).await?;
        let counts = counts(
            stats["totalHits"].as_u64().ok_or(())? as usize,
            &stats["facetDistribution"]["scope"],
        );
        let total = counts[scope].as_u64().ok_or(())? as usize;
        let mut offset = if self.rerank() {
            0
        } else {
            (self.number() - 1) * self.size()
        };
        let size = self.window_size();
        let mut hits = vec![];
        body.as_object_mut().ok_or(())?.remove("facets");
        if scope != "All" {
            body["filter"]
                .as_array_mut()
                .ok_or(())?
                .push(json!(format!("scope = {scope}")));
        }
        let mut remaining = body;
        for field in if kb {
            ["exactTitle", "exactId", ""]
        } else {
            ["exactId", "exactTitle", ""]
        } {
            if hits.len() == size || hits.len() >= total {
                break;
            }
            let mut part = remaining.clone();
            if !field.is_empty() {
                part["filter"]
                    .as_array_mut()
                    .ok_or(())?
                    .push(json!(format!("{field} = \"{key}\"")));
                remaining["filter"]
                    .as_array_mut()
                    .ok_or(())?
                    .push(json!(format!("NOT {field} = \"{key}\"")));
            }
            part["hitsPerPage"] = json!(size - hits.len());
            let mut response = local.call(Method::POST, path, Some(&part)).await?;
            let count = response["totalHits"].as_u64().ok_or(())? as usize;
            if offset >= count {
                offset -= count;
                continue;
            }
            if offset > 0 {
                part.as_object_mut().ok_or(())?.remove("page");
                part.as_object_mut().ok_or(())?.remove("hitsPerPage");
                part["offset"] = json!(offset);
                part["limit"] = json!(size - hits.len());
                response = local.call(Method::POST, path, Some(&part)).await?;
                offset = 0;
            }
            hits.append(response["hits"].as_array_mut().ok_or(())?);
        }
        self.keyword_result(Value::Array(hits), total, counts, kb)
    }

    fn rerank(&self) -> bool {
        !self.newest
            && !self.q.is_empty()
            && (self.number() - 1) * self.size() < super::ranked::WINDOW
    }

    fn window_size(&self) -> usize {
        if self.rerank() {
            super::ranked::WINDOW.max(self.number() * self.size())
        } else {
            self.size()
        }
    }

    fn keyword_result(
        &self,
        mut hits: Value,
        total: usize,
        counts: Value,
        kb: bool,
    ) -> Result<Value, ()> {
        if self.rerank() {
            let rows = hits.as_array_mut().ok_or(())?;
            super::ranked::rerank(rows, &self.q.to_lowercase(), kb, &self.recent);
            hits = Value::Array(
                rows.iter()
                    .skip((self.number() - 1) * self.size())
                    .take(self.size())
                    .map(|row| json!({"id":row["id"],"_rankingScore":row["_rankingScore"]}))
                    .collect(),
            );
        }
        self.result(hits, total, counts)
    }

    fn result(&self, hits: Value, total: usize, counts: Value) -> Result<Value, ()> {
        let list = hits.as_array().ok_or(())?;
        if list.len() > self.size() {
            return Err(());
        }
        Ok(
            json!({"hits":hits,"total":total,"counts":counts,"page":self.number(),"pageSize":self.size(),
            "hasMore":self.number()*self.size()<total}),
        )
    }
}

fn counts(all: usize, facets: &Value) -> Value {
    let mut counts = json!({"All":all});
    for scope in ["Tasks", "Projects", "Documents"] {
        counts[scope] = json!(facets[scope].as_u64().unwrap_or(0));
    }
    counts
}
