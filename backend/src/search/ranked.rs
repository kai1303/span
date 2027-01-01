use super::Local;
use crate::domain::search::filter_key;
use reqwest::Method;
use serde_json::{json, Value};
use std::{cmp::Reverse, collections::HashSet};

struct Hit {
    id: String,
    score: f64,
    scope: String,
    rank: u8,
    updated: u64,
    quality: f64,
    passage: Option<[usize; 2]>,
}

// At most one revision-local ranking per index. Keep neither text nor vectors.
pub(super) struct Ranked {
    hits: Vec<Hit>,
    pub counts: Value,
}

impl Ranked {
    pub async fn load(
        local: &Local,
        path: &str,
        mut body: Value,
        uid: &str,
        related: bool,
        kb: bool,
        lower: &str,
        owner: Option<&str>,
    ) -> Result<Self, ()> {
        let mut query_vector = Vec::new();
        if related {
            let vector = local
                .query_vector(uid, body["q"].as_str().ok_or(())?)
                .await?;
            body["vector"] = json!(vector);
            query_vector = vector;
            body["retrieveVectors"] = json!(true);
            body["hybrid"] = json!({"embedder":"local","semanticRatio":0.5});
            body["rankingScoreThreshold"] = json!(0.62);
        }
        let phrases: Vec<_> = lower
            .split('"')
            .skip(1)
            .step_by(2)
            .take(lower.matches('"').count() / 2)
            .map(str::trim)
            .collect();
        let exact = filter_key(lower.trim_matches('"'));
        let mut attrs = vec![
            "id",
            "exactId",
            "exactTitle",
            "scope",
            "updated",
            "active",
            "title",
        ];
        if related {
            attrs.extend(["_vectors", "passages"]);
        }
        if owner.is_some() || !phrases.is_empty() {
            attrs.extend(["identifiers", "text", "metadata"]);
        }
        body["attributesToRetrieve"] = json!(attrs);
        body["hitsPerPage"] = json!(256);
        let mut hits = Vec::new();
        let mut seen = HashSet::new();
        let mut counts = json!({"All":0,"Tasks":0,"Projects":0,"Documents":0});
        for page in 1..=3907 {
            body["page"] = json!(page);
            let response = local.call(Method::POST, path, Some(&body)).await?;
            let batch = response["hits"].as_array().ok_or(())?;
            for row in batch {
                if !accepts(row, &phrases, owner) {
                    continue;
                }
                let id = row["id"].as_str().ok_or(())?;
                if !seen.insert(id.to_owned()) {
                    continue;
                }
                let scope = row["scope"].as_str().unwrap_or("Other");
                if scope != "Other" {
                    counts[scope] = json!(counts[scope].as_u64().ok_or(())? + 1);
                }
                let title = row["exactTitle"] == exact;
                let code = strings(row, "exactId").any(|s| s == exact);
                let rank = if (kb && title) || (!kb && code) {
                    0
                } else if title || code {
                    1
                } else {
                    2
                };
                hits.push(Hit {
                    id: id.into(),
                    score: row["_rankingScore"].as_f64().unwrap_or(0.),
                    quality: quality(row, lower.trim_matches('"')),
                    passage: best_passage(row, &query_vector),
                    rank,
                    scope: scope.into(),
                    updated: row["updated"].as_u64().unwrap_or(0),
                });
            }
            if batch.len() < 256 || page * 256 >= response["totalHits"].as_u64().ok_or(())? {
                break;
            }
        }
        hits.sort_by_key(|hit| hit.rank);
        counts["All"] = json!(hits.len());
        Ok(Self { hits, counts })
    }

    pub fn page(
        &self,
        scope: &str,
        newest: bool,
        offset: usize,
        size: usize,
        recent: &[String],
    ) -> (Value, usize) {
        let mut rows: Vec<_> = self
            .hits
            .iter()
            .filter(|h| scope == "All" || scope == h.scope)
            .collect();
        if newest {
            rows.sort_by_key(|h| Reverse(h.updated));
        } else {
            let n = rows.len().min(WINDOW);
            rows[..n].sort_by_cached_key(|h| (h.rank, Reverse(boost(h.quality, &h.id, recent))));
        }
        let total = rows.len();
        (
            Value::Array(
                rows.into_iter()
                    .skip(offset)
                    .take(size)
                    .map(|h| {
                        let mut value = json!({"id":h.id,"_rankingScore":h.score});
                        if let Some(range) = h.passage {
                            value["passage"] = json!(range);
                        }
                        value
                    })
                    .collect(),
            ),
            total,
        )
    }
}

fn strings<'a>(row: &'a Value, key: &str) -> impl Iterator<Item = &'a str> {
    row[key]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
}

// One comment or field must contain each phrase. Check ownership within
// one relationship to avoid matching participants who own another project.
fn accepts(hit: &Value, phrases: &[&str], owner: Option<&str>) -> bool {
    if let Some(target) = owner {
        return strings(hit, "text").any(|s| {
            s.strip_prefix("Owns ").is_some_and(|label| {
                let label = label.to_lowercase();
                target
                    .replace('"', "")
                    .split_whitespace()
                    .all(|w| label.contains(w))
                    && phrases.iter().all(|p| label.contains(p))
            })
        });
    }
    phrases.iter().all(|p| {
        hit["title"]
            .as_str()
            .into_iter()
            .chain(strings(hit, "identifiers"))
            .chain(strings(hit, "text"))
            .chain(strings(hit, "metadata"))
            .any(|s| s.to_lowercase().contains(p))
    })
}

// Reorder a fixed prefix, independent of page size. Exact matches stay in
// their own tiers. Small bonuses only distinguish similarly scored rows.
pub(super) const WINDOW: usize = 100;

fn quality(row: &Value, query: &str) -> f64 {
    let title = row["title"].as_str().unwrap_or_default().to_lowercase();
    let title_bonus = if title.starts_with(query) {
        0.04
    } else if title.contains(query) {
        0.02
    } else {
        0.0
    };
    let active = if row["active"] == true { 0.015 } else { 0.0 };
    row["_rankingScore"].as_f64().unwrap_or_default() + title_bonus + active
}

fn boost(score: f64, id: &str, recent: &[String]) -> i64 {
    let bonus = recent
        .iter()
        .position(|r| r == id)
        .map_or(0., |i| 0.03 - 0.001 * i as f64);
    ((score + bonus) * 1_000_000.).round() as i64
}

pub(super) fn rerank(hits: &mut [Value], query: &str, kb: bool, recent: &[String]) {
    let exact = filter_key(query);
    let n = hits.len().min(WINDOW);
    hits[..n].sort_by_cached_key(|row| {
        let title = row["exactTitle"] == exact;
        let identifier = strings(row, "exactId").any(|s| s == exact);
        let tier = if (kb && title) || (!kb && identifier) {
            0
        } else if title || identifier {
            1
        } else {
            2
        };
        let id = row["id"].as_str().unwrap_or_default();
        (tier, Reverse(boost(quality(row, query), id, recent)))
    });
}

// Meilisearch stores one vector per overlapping section. Return only the
// bounds in the visible projection. No vectors or passages leave the API.
fn best_passage(row: &Value, query: &[f32]) -> Option<[usize; 2]> {
    let ranges = row["passages"].as_array()?;
    let local = &row["_vectors"]["local"];
    let embeddings = local["embeddings"]
        .as_array()
        .or_else(|| local.as_array())?;
    if embeddings.len() != ranges.len() || query.is_empty() {
        return None;
    }
    let mut best = None;
    let mut highest = f64::NEG_INFINITY;
    for (range, embedding) in ranges.iter().zip(embeddings) {
        let start = range[0].as_u64()? as usize;
        let end = range[1].as_u64()? as usize;
        if start >= end {
            continue;
        }
        let mut dot = 0.;
        let mut norm = 0.;
        for (v, q) in embedding.as_array()?.iter().zip(query) {
            let x = v.as_f64()?;
            dot += x * (*q as f64);
            norm += x * x;
        }
        let score = dot / norm.sqrt();
        if score > highest {
            best = Some([start, end]);
            highest = score;
        }
    }
    best
}
