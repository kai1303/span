use super::{Account, Discovery, Selection};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, time::timeout};

type Result<T> = std::result::Result<T, &'static str>;
const AUTH:&str="GitHub CLI could not complete the request. Check gh auth status, repository access and API limits.";
const INVALID: &str = "GitHub returned incomplete data. Retry the sync.";
const DIFFERENT: &str =
    "The active GitHub account changed. Switch back in GitHub CLI or disconnect first.";
const DISCOVER: &str = r#"query {
  viewer { id login repositories(first:100, orderBy:{field:PUSHED_AT,direction:DESC}, affiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER]) {nodes{nameWithOwner}} }
}"#;
const PULLS: &str = r#"query($owner:String!, $repo:String!, $requests:Boolean!, $reviews:Boolean!, $merged:Boolean!) {
  viewer { id login }
  repository(owner:$owner, name:$repo) {
    nameWithOwner
    open:pullRequests(first:50,states:[OPEN],orderBy:{field:UPDATED_AT,direction:DESC}) @include(if:$requests) {
      nodes { number title isDraft createdAt reviewRequests(first:1){totalCount} }
    }
    merged:pullRequests(first:50,states:[MERGED],orderBy:{field:UPDATED_AT,direction:DESC}) @include(if:$merged) {
      nodes { number createdAt mergedAt
        author @include(if:$reviews) {login}
        reviews(first:30, states:[APPROVED,CHANGES_REQUESTED,COMMENTED,DISMISSED]) @include(if:$reviews) {
          nodes { submittedAt author {login __typename} }
        }
      }
    }
  }
}"#;

pub(in crate::sync) async fn query(query: &str, variables: Value) -> Result<Value> {
    // The CLI owns authentication. Only fixed queries and validated variables cross stdin.
    let mut child = Command::new("gh")
        .args(["api", "--hostname", "github.com", "graphql", "--input", "-"])
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env_remove("GH_DEBUG")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "Install GitHub CLI and run gh auth login, then retry.")?;
    let body = json!({"query":query,"variables":variables}).to_string();
    child
        .stdin
        .take()
        .ok_or(AUTH)?
        .write_all(body.as_bytes())
        .await
        .map_err(|_| AUTH)?;
    let output = timeout(Duration::from_secs(25), child.wait_with_output())
        .await
        .map_err(|_| "GitHub timed out. Try again.")?
        .map_err(|_| AUTH)?;
    if !output.status.success() {
        return Err(AUTH);
    }
    let mut reply: Value = serde_json::from_slice(&output.stdout).map_err(|_| INVALID)?;
    if !reply["errors"].is_null() || !reply["data"].is_object() {
        return Err(INVALID);
    }
    Ok(reply["data"].take())
}

fn account(data: &Value, expected: &str) -> Result<Account> {
    let viewer = &data["viewer"];
    let id = viewer["id"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(INVALID)?;
    if !expected.is_empty() && expected != id {
        return Err(DIFFERENT);
    }
    Ok(Account {
        id: id.to_string(),
        login: viewer["login"].as_str().ok_or(INVALID)?.to_string(),
    })
}

pub(super) async fn discover(expected: &str) -> Result<Discovery> {
    let data = query(DISCOVER, json!({})).await?;
    let viewer = account(&data, expected)?;
    let repos = data["viewer"]["repositories"]["nodes"]
        .as_array()
        .ok_or(INVALID)?
        .iter()
        .filter_map(|r| r["nameWithOwner"].as_str().map(String::from))
        .collect();
    Ok(Discovery { viewer, repos })
}

#[derive(Serialize, Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct Sample {
    pub repo: String,
    pub waiting: Vec<Pull>,
    pub first_review: Vec<i64>,
    pub merge_time: Vec<i64>,
    pub merged: usize,
    pub open: usize,
}

#[derive(Serialize, Deserialize, Debug)]
pub(super) struct Pull {
    number: u64,
    title: String,
    created: i64,
    requests: u64,
}

fn timestamp(value: &Value) -> Result<i64> {
    value
        .as_str()
        .and_then(|s| s.parse::<DateTime<Utc>>().ok())
        .map(|d| d.timestamp())
        .ok_or(INVALID)
}

pub(super) fn sample(data: &Value, repo: &str, settings: &Selection) -> Result<Sample> {
    let r = &data["repository"];
    if !r["nameWithOwner"]
        .as_str()
        .is_some_and(|n| n.eq_ignore_ascii_case(repo))
    {
        return Err("Check the repository name and your GitHub permissions.");
    }
    let mut result = Sample {
        repo: repo.into(),
        ..Default::default()
    };
    if settings.requests {
        for pr in r["open"]["nodes"].as_array().ok_or(INVALID)? {
            result.open += 1;
            if pr["isDraft"].as_bool().ok_or(INVALID)? {
                continue;
            }
            let requests = pr["reviewRequests"]["totalCount"].as_u64().ok_or(INVALID)?;
            if requests > 0 {
                result.waiting.push(Pull {
                    number: pr["number"].as_u64().ok_or(INVALID)?,
                    title: pr["title"]
                        .as_str()
                        .ok_or(INVALID)?
                        .chars()
                        .take(256)
                        .collect(),
                    created: timestamp(&pr["createdAt"])?,
                    requests,
                });
            }
        }
    }
    if settings.first_review || settings.merge_time {
        for pr in r["merged"]["nodes"].as_array().ok_or(INVALID)? {
            result.merged += 1;
            let start = timestamp(&pr["createdAt"])?;
            let end = timestamp(&pr["mergedAt"])?;
            if end < start {
                return Err(INVALID);
            }
            if settings.merge_time {
                result.merge_time.push(end - start)
            }
            if settings.first_review {
                let author = pr["author"]["login"].as_str();
                let first = pr["reviews"]["nodes"]
                    .as_array()
                    .ok_or(INVALID)?
                    .iter()
                    .filter(|review| {
                        review["author"]["__typename"] == "User"
                            && review["author"]["login"].as_str() != author
                    })
                    .filter_map(|review| timestamp(&review["submittedAt"]).ok())
                    .filter(|time| *time >= start && *time <= end)
                    .min();
                if let Some(time) = first {
                    result.first_review.push(time - start)
                }
            }
        }
    }
    Ok(result)
}

pub(super) async fn fetch(expected: &str, settings: &Selection) -> Result<Vec<Sample>> {
    let mut rows = Vec::new();
    for name in &settings.repos {
        let (owner, repo) = name.split_once('/').ok_or(INVALID)?;
        let data = query(
            PULLS,
            json!({"owner":owner,"repo":repo,"requests":settings.requests,
            "reviews":settings.first_review,"merged":settings.first_review||settings.merge_time}),
        )
        .await?;
        account(&data, expected)?;
        rows.push(sample(&data, name, settings)?);
    }
    Ok(rows)
}
