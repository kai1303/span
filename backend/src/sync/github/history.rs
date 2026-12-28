// The history lives inside the selected connection's snapshot. Each new sample
// replaces matching PRs so corrected or removed reviews don't count twice.
use super::provider::{timestamp, Sample};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct User {
    pub id: String,
    pub login: String,
}
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Review {
    pub user: User,
    pub at: i64,
}
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Contribution {
    pub number: u64,
    pub title: String,
    pub merged: i64,
    pub author: User,
    pub reviews: Vec<Review>,
}

fn user(value: &Value) -> Option<User> {
    if value["__typename"] != "User" {
        return None;
    }
    Some(User {
        id: value["id"].as_str().filter(|v| !v.is_empty())?.into(),
        login: value["login"].as_str().filter(|v| !v.is_empty())?.into(),
    })
}

pub(super) fn contribution(
    pr: &Value,
    start: i64,
    merged: i64,
) -> Result<Option<Contribution>, &'static str> {
    let Some(author) = user(&pr["author"]) else {
        return Ok(None);
    };
    let invalid = "Incomplete contribution history. Retry GitHub sync.";
    let mut reviews = Vec::new();
    for row in pr["reviews"]["nodes"].as_array().ok_or(invalid)? {
        let Some(reviewer) = user(&row["author"]) else {
            continue;
        };
        if reviewer.id == author.id || row["submittedAt"].is_null() {
            continue;
        }
        let at = timestamp(&row["submittedAt"])?;
        if (start..=merged).contains(&at) {
            reviews.push(Review { user: reviewer, at });
        }
    }
    Ok(Some(Contribution {
        number: pr["number"].as_u64().ok_or(invalid)?,
        title: pr["title"]
            .as_str()
            .ok_or(invalid)?
            .chars()
            .take(256)
            .collect(),
        merged,
        author,
        reviews,
    }))
}

pub(super) fn retain(samples: &mut [Sample], mut old: Vec<Sample>, now: i64) {
    for sample in samples {
        if let Some(previous) = old
            .iter_mut()
            .find(|r| r.repo.eq_ignore_ascii_case(&sample.repo))
        {
            sample.history.append(&mut previous.history);
        }
        let mut seen = HashSet::new();
        sample
            .history
            .retain(|r| r.merged >= now - 180 * 86400 && r.merged <= now && seen.insert(r.number));
        sample.history.sort_by_key(|r| std::cmp::Reverse(r.merged));
        sample.history.truncate(250);
    }
}
