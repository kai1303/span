use crate::model::{Outcome, Problem};
use axum::{
    extract::Query,
    http::Uri,
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct Filters {
    limit: Option<usize>,
    offset: usize,
    status: Option<String>,
    project_id: Option<String>,
    team: Option<bool>,
    q: Option<String>,
}

#[derive(Serialize)]
struct Page<'a> {
    items: Vec<&'a Value>,
    total: usize,
}

pub fn list(uri: &Uri, rows: &[Value], kind: &str) -> Outcome<Response> {
    let Query(mut filters) = Query::<Filters>::try_from_uri(uri)
        .map_err(|_| Problem(400, "Invalid list parameters.".into()))?;
    let limit = filters.limit.unwrap_or(100);
    if !(1..=500).contains(&limit) {
        return Err(Problem(400, "Limit must be between 1 and 500.".into()));
    }
    filters.q = filters
        .q
        .map(|q| q.trim().to_lowercase())
        .filter(|s| !s.is_empty());
    let mut page = Page {
        items: Vec::new(),
        total: 0,
    };
    for row in rows
        .iter()
        .filter(|row| row["kind"] == kind && filters.matches(row))
    {
        if page.total >= filters.offset && page.items.len() < limit {
            page.items.push(row);
        }
        page.total += 1;
    }
    Ok(Json(page).into_response())
}

impl Filters {
    fn matches(&self, row: &Value) -> bool {
        self.status
            .as_ref()
            .is_none_or(|s| row["status"] == s.as_str())
            && self
                .project_id
                .as_ref()
                .is_none_or(|id| row["projectId"] == id.as_str())
            && self.team.is_none_or(|team| row["team"] == team)
            && self.q.as_ref().is_none_or(|q| {
                ["title", "body"].iter().any(|key| {
                    row[*key]
                        .as_str()
                        .is_some_and(|s| s.to_lowercase().contains(q))
                })
            })
    }
}

pub fn activity_offset(uri: &Uri) -> Outcome<usize> {
    #[derive(Default, Deserialize)]
    #[serde(default, deny_unknown_fields)]
    struct ActivityPage {
        offset: usize,
    }
    let Query(page) = Query::<ActivityPage>::try_from_uri(uri)
        .map_err(|_| Problem(400, "Invalid activity offset.".into()))?;
    Ok(page.offset)
}

#[test]
fn activity_accepts_only_a_nonnegative_offset() {
    let parse = |s: &str| activity_offset(&s.parse().unwrap());
    assert_eq!(parse("/activity").unwrap(), 0);
    assert_eq!(parse("/activity?offset=100").unwrap(), 100);
    assert!(parse("/activity?offset=-1").is_err());
    assert!(parse("/activity?revision=2").is_err());
}
