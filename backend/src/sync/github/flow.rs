// The flow feed stores timestamps and merge identities, never reviewer names or review text.
use super::provider::{timestamp, Sample};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) struct PullFlow {
    number: u64,
    title: String,
    created: i64,
    merged: Option<i64>,
    sha: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    head: Option<String>,
    draft: bool,
    waiting: bool,
    pending: Option<i64>,
    requested: Option<i64>,
    first: Option<i64>,
    approved: Option<i64>,
    changes: u32,
    partial: bool,
}

pub(super) fn parse(pr: &Value) -> Result<PullFlow, &'static str> {
    let invalid = "Incomplete pull request timeline. Retry GitHub sync.";
    let timeline = &pr["timelineItems"];
    let mut p = PullFlow {
        number: pr["number"].as_u64().ok_or(invalid)?,
        title: pr["title"]
            .as_str()
            .ok_or(invalid)?
            .chars()
            .take(256)
            .collect(),
        created: timestamp(&pr["createdAt"])?,
        merged: if pr["mergedAt"].is_null() {
            None
        } else {
            Some(timestamp(&pr["mergedAt"])?)
        },
        head: pr["headRefOid"].as_str().map(String::from),
        sha: pr["mergeCommit"]["oid"].as_str().map(String::from),
        draft: pr["isDraft"].as_bool().ok_or(invalid)?,
        partial: timeline["pageInfo"]["hasNextPage"]
            .as_bool()
            .ok_or(invalid)?,
        ..Default::default()
    };
    if p.merged.is_some_and(|m| m < p.created) {
        return Err(invalid);
    }
    p.waiting = p.merged.is_none()
        && !p.draft
        && pr["reviewRequests"]["totalCount"].as_u64().unwrap_or(0) > 0;
    let mut request = None;
    let mut in_draft = false;
    for node in timeline["nodes"].as_array().ok_or(invalid)? {
        let kind = node["__typename"].as_str().ok_or(invalid)?;
        let review = kind == "PullRequestReview";
        if review
            && (node["submittedAt"].is_null()
                || node["author"]["__typename"] != "User"
                || node["author"]["login"] == pr["opener"]["login"])
        {
            continue;
        }
        let at = timestamp(&node[if review { "submittedAt" } else { "createdAt" }])?;
        if at < p.created || p.merged.is_some_and(|end| at > end) {
            continue;
        }
        match kind {
            "ConvertToDraftEvent" => {
                in_draft = true;
                request = None;
                p.approved = None;
            }
            "ReadyForReviewEvent" => {
                in_draft = false;
                request = None;
            }
            "ReviewRequestedEvent" if !in_draft => {
                request.get_or_insert(at);
            }
            "ReviewRequestRemovedEvent" => request = None,
            "PullRequestReview" if !in_draft => {
                if p.first.is_none() {
                    p.first = Some(at);
                    p.requested = request.filter(|start| *start <= at);
                }
                request = None;
                match node["state"].as_str() {
                    Some("APPROVED") => {
                        p.approved.get_or_insert(at);
                    }
                    Some("CHANGES_REQUESTED") => {
                        p.changes += 1;
                        p.approved = None;
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }
    if p.partial {
        p.approved = None;
    } else if p.waiting {
        p.pending = request;
    }
    Ok(p)
}

// Open rows are snapshots, never carry a closed PR forward as pending.
pub(super) fn retain(fresh: &mut [Sample], old: &mut [Sample], now: i64) {
    for sample in fresh {
        if let Some(previous) = old
            .iter_mut()
            .find(|s| s.repo.eq_ignore_ascii_case(&sample.repo))
        {
            sample
                .flow
                .extend(previous.flow.drain(..).filter(|p| p.merged.is_some()));
        }
        let mut seen = HashSet::new();
        sample.flow.retain(|p| {
            seen.insert(p.number)
                && p.merged
                    .is_none_or(|at| at >= now - 180 * 86400 && at <= now)
        });
        sample
            .flow
            .sort_by_key(|p| std::cmp::Reverse(p.merged.unwrap_or(i64::MAX)));
        let open = sample
            .flow
            .iter()
            .take_while(|p| p.merged.is_none())
            .count();
        sample.flow.truncate(open + 250);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn fixture() -> Value {
        json!({"number":1,"title":"Example","opener":{"login":"me"},"createdAt":"2026-01-01T00:00:00Z","isDraft":false,"reviewRequests":{"totalCount":1},
 "timelineItems":{"pageInfo":{"hasNextPage":false},"nodes":[
 {"__typename":"ReviewRequestedEvent","createdAt":"2026-01-01T01:00:00Z"},
 {"__typename":"PullRequestReview","submittedAt":"2026-01-01T02:00:00Z","state":"APPROVED","author":{"login":"me","__typename":"User"}},
 {"__typename":"PullRequestReview","submittedAt":"2026-01-01T02:00:00Z","state":"APPROVED","author":{"login":"bot","__typename":"Bot"}},
 {"__typename":"PullRequestReview","submittedAt":"2026-01-01T03:00:00Z","state":"CHANGES_REQUESTED","author":{"login":"human","__typename":"User"}},
 {"__typename":"ReviewRequestedEvent","createdAt":"2026-01-01T04:00:00Z"}]}})
    }
    #[test]
    fn requests_and_rework() {
        let mut row = fixture();
        let p = parse(&row).unwrap();
        assert_eq!(p.first.unwrap() - p.requested.unwrap(), 7200);
        assert_eq!(p.pending.unwrap() - p.created, 14400);
        assert_eq!(p.changes, 1);
        assert!(p.approved.is_none());
        row["timelineItems"]["nodes"].as_array_mut().unwrap().push(json!({"__typename":"PullRequestReview","submittedAt":"2026-01-01T05:00:00Z","state":"APPROVED","author":{"login":"human","__typename":"User"}}));
        let p = parse(&row).unwrap();
        assert_eq!(p.approved.unwrap() - p.created, 18000);
        assert!(p.pending.is_none());
        row["timelineItems"]["pageInfo"]["hasNextPage"] = json!(true);
        assert!(parse(&row).unwrap().approved.is_none());
    }
    #[test]
    fn snapshots_do_not_resurrect_open_requests() {
        let mut old = Sample::default();
        old.flow.push(parse(&fixture()).unwrap());
        let mut fresh = [Sample::default()];
        retain(&mut fresh, &mut [old], 1);
        assert!(fresh[0].flow.is_empty());
    }
}
