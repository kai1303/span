use super::provider::timestamp;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const INVALID: &str = "Incomplete personal pull requests. Retry GitHub sync.";

#[derive(Debug, Default, Serialize, Deserialize)]
pub(super) struct Queue {
    pulls: Vec<PersonalPull>,
    partial: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersonalPull {
    number: u64,
    title: String,
    author: Option<String>,
    mine: bool,
    draft: bool,
    updated: i64,
    requested_at: Option<i64>,
    requests: u64,
    decision: Option<String>,
    checks: Option<String>,
    merge: String,
}

// Membership comes from current direct requests. Timeline events only supply the clock.
// Retain no reviewer list, team membership, review text or provider user IDs.
pub(super) fn queue(nodes: &Value, viewer: &str) -> Result<Queue, &'static str> {
    let mut queue = Queue::default();
    for pr in nodes.as_array().ok_or(INVALID)? {
        let mine = pr["creator"]["id"].as_str() == Some(viewer);
        let draft = pr["isDraft"].as_bool().ok_or(INVALID)?;
        let reviewers = &pr["reviewers"];
        let direct = |row: &Value| row["requestedReviewer"]["id"].as_str() == Some(viewer);
        if !mine {
            if draft {
                continue;
            }
            if !reviewers["nodes"]
                .as_array()
                .ok_or(INVALID)?
                .iter()
                .any(direct)
            {
                queue.partial |= reviewers["pageInfo"]["hasNextPage"]
                    .as_bool()
                    .ok_or(INVALID)?;
                continue;
            }
        }
        let requested_at = if mine {
            None
        } else {
            pr["requestsLog"]["nodes"]
                .as_array()
                .ok_or(INVALID)?
                .iter()
                .rev()
                .find(|row| direct(row))
                .map(|row| timestamp(&row["createdAt"]))
                .transpose()?
        };
        queue.pulls.push(PersonalPull {
            number: pr["number"].as_u64().ok_or(INVALID)?,
            title: pr["title"]
                .as_str()
                .ok_or(INVALID)?
                .chars()
                .take(256)
                .collect(),
            author: pr["creator"]["login"].as_str().map(String::from),
            mine,
            draft,
            requested_at,
            updated: timestamp(&pr["updatedAt"])?,
            requests: pr["reviewRequests"]["totalCount"].as_u64().ok_or(INVALID)?,
            decision: pr["reviewDecision"].as_str().map(String::from),
            checks: pr["commits"]["nodes"][0]["commit"]["statusCheckRollup"]["state"]
                .as_str()
                .map(String::from),
            merge: pr["mergeStateStatus"].as_str().ok_or(INVALID)?.into(),
        });
    }
    Ok(queue)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn current_personal_queue_uses_ids_and_latest_direct_request() {
        let make = |id: &str, pending: bool, draft: bool| {
            json!({
                "number":12,"title":"Search","creator":{"id":id,"login":"dev"},
                "isDraft":draft,"updatedAt":"2026-01-02T00:00:00Z","reviewDecision":"CHANGES_REQUESTED",
                "mergeStateStatus":"BLOCKED","commits":{"nodes":[{"commit":{"statusCheckRollup":{"state":"FAILURE"}}}]},
                "reviewRequests":{"totalCount":1},
                "reviewers":{"pageInfo":{"hasNextPage":false},"nodes":[{"requestedReviewer":{"id":if pending {"viewer-id"} else {"other"}}}]},
                "requestsLog":{"nodes":[
                    {"requestedReviewer":{"id":"viewer-id"},"createdAt":"2025-12-30T00:00:00Z"},
                    {"requestedReviewer":{"id":"viewer-id"},"createdAt":"2026-01-01T00:00:00Z"},
                    {"requestedReviewer":{"id":"other"},"createdAt":"2026-01-01T11:00:00Z"}
                ]}
            })
        };
        let mut unknown = make("peer", true, false);
        unknown["requestsLog"]["nodes"] = json!([]);
        let mut team = make("peer", false, false);
        team["reviewers"]["nodes"] = json!([{"requestedReviewer":{}}]);
        team["reviewers"]["pageInfo"]["hasNextPage"] = json!(true);
        let result = queue(
            &json!([
                make("viewer-id", false, true),
                make("peer", true, false),
                make("peer", true, true),
                make("peer", false, false),
                team,
                unknown
            ]),
            "viewer-id",
        )
        .unwrap();
        assert_eq!(result.pulls.len(), 3);
        assert!(result.partial && result.pulls[0].mine && result.pulls[0].draft);
        assert_eq!(result.pulls[0].checks.as_deref(), Some("FAILURE"));
        assert_eq!(result.pulls[1].requested_at, Some(1767225600));
        assert!(result.pulls[2].requested_at.is_none());
        assert!(!serde_json::to_string(&result)
            .unwrap()
            .contains("viewer-id"));
    }
}
