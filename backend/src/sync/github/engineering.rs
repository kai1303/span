// Only keep evidence needed for personal work. No review bodies, reviewer list, check output or URLs.
use super::provider::timestamp;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const INVALID: &str = "Incomplete CI or review activity. Retry GitHub sync.";

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Activity {
    number: u64,
    mine: bool,
    reviewed: Vec<i64>,
    earlier_reviews: bool,
    decision: Option<String>,
    head: Option<String>,
    state: Option<String>,
    checks: Vec<Check>,
    more_checks: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct Check {
    name: String,
    state: String,
}

pub(super) fn activity(pr: &Value, viewer: &str) -> Result<Activity, &'static str> {
    let mine = pr["by"]["id"].as_str() == Some(viewer);
    let reviews = &pr["submissions"];
    let mut reviewed = Vec::new();
    for row in reviews["nodes"].as_array().ok_or(INVALID)? {
        if !mine && row["author"]["id"].as_str() == Some(viewer) && !row["submittedAt"].is_null() {
            reviewed.push(timestamp(&row["submittedAt"])?);
        }
    }
    let commit = &pr["head"]["nodes"][0]["commit"];
    let rollup = &commit["statusCheckRollup"];
    let contexts = &rollup["contexts"];
    let mut checks = Vec::new();
    if !rollup.is_null() {
        for node in contexts["nodes"].as_array().ok_or(INVALID)? {
            let name = node["name"]
                .as_str()
                .or_else(|| node["context"].as_str())
                .ok_or(INVALID)?;
            let state = node["conclusion"]
                .as_str()
                .or_else(|| node["status"].as_str())
                .or_else(|| node["state"].as_str())
                .ok_or(INVALID)?;
            checks.push(Check {
                name: name.chars().take(160).collect(),
                state: state.into(),
            });
        }
    }
    Ok(Activity {
        number: pr["number"].as_u64().ok_or(INVALID)?,
        mine,
        reviewed,
        earlier_reviews: reviews["pageInfo"]["hasPreviousPage"]
            .as_bool()
            .ok_or(INVALID)?,
        decision: pr["reviewDecision"].as_str().map(String::from),
        head: commit["oid"].as_str().map(String::from),
        state: rollup["state"].as_str().map(String::from),
        checks,
        more_checks: !rollup.is_null()
            && contexts["pageInfo"]["hasNextPage"]
                .as_bool()
                .ok_or(INVALID)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn scopes_submitted_reviews_and_collects_both_check_kinds_without_output() {
        let mut pr = json!({"number":7,"by":{"id":"author"},"submissions":{
        "pageInfo":{"hasPreviousPage":true},"nodes":[
          {"author":{"id":"peer"},"submittedAt":"2026-01-02T00:00:00Z"},
          {"author":{"id":"viewer"},"submittedAt":"2026-01-01T00:00:00Z","body":"sensitive"}]},
        "head":{"nodes":[{"commit":{"oid":"abc","statusCheckRollup":{"state":"FAILURE","contexts":{
          "pageInfo":{"hasNextPage":true},"nodes":[{"name":"Tests","status":"COMPLETED","conclusion":"FAILURE","output":"sensitive"},{"context":"Lint","state":"SUCCESS"}]
        }}}}]}});
        let row = activity(&pr, "viewer").unwrap();
        assert_eq!(row.reviewed, vec![1767225600]);
        assert!(row.earlier_reviews && row.more_checks && !row.mine);
        assert_eq!(row.checks[0].state, "FAILURE");
        assert_eq!(row.checks[1].name, "Lint");
        let text = serde_json::to_string(&row).unwrap();
        for hidden in ["sensitive", "viewer", "peer"] {
            assert!(!text.contains(hidden));
        }
        pr["by"]["id"] = json!("viewer");
        pr["head"]["nodes"] = json!([]);
        let row = activity(&pr, "viewer").unwrap();
        assert!(row.mine && row.reviewed.is_empty() && row.state.is_none());
    }
}
