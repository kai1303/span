use super::{Account, Discovery, Selection};
use crate::store::Role;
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
const PULLS: &str = r#"query($owner:String!, $repo:String!, $requests:Boolean!, $reviews:Boolean!, $merged:Boolean!, $people:Boolean!, $flow:Boolean!, $personal:Boolean!, $engineering:Boolean!) {
  viewer { id login }
  repository(owner:$owner, name:$repo) {
    nameWithOwner
    open:pullRequests(first:50,states:[OPEN],orderBy:{field:UPDATED_AT,direction:DESC}) @include(if:$requests) {
      nodes { number title isDraft createdAt reviewRequests(first:1){totalCount} ...Personal @include(if:$personal) ...Flow @include(if:$flow) ...Engineering @include(if:$engineering) }
    }
    merged:pullRequests(first:50,states:[MERGED],orderBy:{field:UPDATED_AT,direction:DESC}) @include(if:$merged) {
      nodes { number createdAt mergedAt ...Flow @include(if:$flow) ...Engineering @include(if:$engineering)
        title @include(if:$people)
        author @include(if:$reviews) {login __typename ... on User {id @include(if:$people)}}
        reviews(first:30, states:[APPROVED,CHANGES_REQUESTED,COMMENTED,DISMISSED]) @include(if:$reviews) {
          nodes { submittedAt author {login __typename ... on User {id @include(if:$people)}} }
        }
      }
    }
  }
}
fragment Engineering on PullRequest {
  by:author { ... on User { id } }
  reviewDecision
  submissions:reviews(last:30,states:[APPROVED,CHANGES_REQUESTED,COMMENTED]) {
    pageInfo { hasPreviousPage }
    nodes { submittedAt author { ... on User { id } } }
  }
  head:commits(last:1) {
    nodes { commit { oid statusCheckRollup {
      state
      contexts(first:30) {
        pageInfo { hasNextPage }
        nodes {
          ... on CheckRun { name status conclusion }
          ... on StatusContext { context state }
        }
      }
    } } }
  }
}
fragment Personal on PullRequest {
  creator:author { login ... on User { id } }
  updatedAt reviewDecision mergeStateStatus
  commits(last:1) { nodes { commit { statusCheckRollup { state } } } }
  reviewers:reviewRequests(first:100) {
    pageInfo { hasNextPage }
    nodes { requestedReviewer { ... on User { id } } }
  }
  requestsLog:timelineItems(last:40,itemTypes:[REVIEW_REQUESTED_EVENT]) {
    nodes { ... on ReviewRequestedEvent { createdAt requestedReviewer { ... on User { id } } } }
  }
}
fragment Flow on PullRequest {
  number title isDraft createdAt mergedAt headRefOid mergeCommit {oid}
  opener:author {login}
  timelineItems(first:40,itemTypes:[READY_FOR_REVIEW_EVENT,CONVERT_TO_DRAFT_EVENT,REVIEW_REQUESTED_EVENT,REVIEW_REQUEST_REMOVED_EVENT,PULL_REQUEST_REVIEW]) {
    pageInfo {hasNextPage}
    nodes {
      __typename
      ... on ReadyForReviewEvent {createdAt}
      ... on ConvertToDraftEvent {createdAt}
      ... on ReviewRequestedEvent {createdAt}
      ... on ReviewRequestRemovedEvent {createdAt}
      ... on PullRequestReview {submittedAt state author {__typename login}}
    }
  }
}"#;

pub(in crate::sync) fn command(role: Role) -> Result<Command> {
    let mut command = Command::new("gh");
    profile(role, &mut command)?;
    Ok(command)
}

pub(super) fn profile(role: Role, command: &mut Command) -> Result<()> {
    if role == Role::Contributor {
        let home = std::env::var_os("HOME").ok_or(AUTH)?;
        let config = std::path::PathBuf::from(home).join(".config/span-ic/gh");
        if !config.join("hosts.yml").is_file() {
            return Err("Sign in to the IC GitHub profile using the command in Integrations.");
        }
        command
            .env("GH_CONFIG_DIR", config)
            .env_remove("GH_TOKEN")
            .env_remove("GITHUB_TOKEN");
    }
    Ok(())
}

pub(super) async fn verify(role: Role, expected: &str) -> Result<()> {
    // Verify the same signed-in CLI profile used by Git's credential helper.
    let mut cli = command(role)?;
    cli.env_remove("GH_TOKEN").env_remove("GITHUB_TOKEN");
    let data = request(cli, "query { viewer { id login } }", json!({})).await?;
    account(&data, expected).map(|_| ())
}

pub(in crate::sync) async fn query(role: Role, query: &str, variables: Value) -> Result<Value> {
    request(command(role)?, query, variables).await
}

async fn request(mut cli: Command, query: &str, variables: Value) -> Result<Value> {
    // The CLI owns authentication. Only fixed queries and validated variables cross stdin.
    let mut child = cli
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

pub(super) async fn discover(role: Role, expected: &str) -> Result<Discovery> {
    let data = query(role, DISCOVER, json!({})).await?;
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub personal: Option<super::personal::Queue>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub flow: Vec<super::flow::PullFlow>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub engineering: Vec<super::engineering::Activity>,
    pub first_review: Vec<i64>,
    pub merge_time: Vec<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub history: Vec<super::history::Contribution>,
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

pub(super) fn timestamp(value: &Value) -> Result<i64> {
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
    if settings.flow {
        for key in ["open", "merged"] {
            for pr in r[key]["nodes"].as_array().ok_or(INVALID)? {
                result.flow.push(super::flow::parse(pr)?);
                if settings.engineering {
                    result.engineering.push(super::engineering::activity(
                        pr,
                        data["viewer"]["id"].as_str().ok_or(INVALID)?,
                    )?);
                }
            }
        }
    }
    if settings.personal {
        result.personal = Some(super::personal::queue(
            &r["open"]["nodes"],
            data["viewer"]["id"].as_str().ok_or(INVALID)?,
        )?);
    }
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
    if settings.first_review || settings.merge_time || settings.people {
        for pr in r["merged"]["nodes"].as_array().ok_or(INVALID)? {
            result.merged += 1;
            let start = timestamp(&pr["createdAt"])?;
            let end = timestamp(&pr["mergedAt"])?;
            if end < start {
                return Err(INVALID);
            }
            if settings.people {
                if let Some(row) = super::history::contribution(pr, start, end)? {
                    result.history.push(row);
                }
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

pub(super) async fn fetch(role: Role, expected: &str, settings: &Selection) -> Result<Vec<Sample>> {
    if (settings.personal || settings.engineering) && role != Role::Contributor {
        return Err("Personal pull requests require the IC workspace.");
    }
    let mut rows = Vec::new();
    for name in &settings.repos {
        let (owner, repo) = name.split_once('/').ok_or(INVALID)?;
        let data = query(
            role,
            PULLS,
            json!({"owner":owner,"repo":repo,"engineering":settings.engineering,"personal":settings.personal,"requests":settings.requests||settings.flow||settings.personal,"flow":settings.flow,
            "people":settings.people,"reviews":settings.first_review||settings.people,
            "merged":settings.first_review||settings.merge_time||settings.people||settings.flow}),
        )
        .await?;
        account(&data, expected)?;
        rows.push(sample(&data, name, settings)?);
    }
    Ok(rows)
}
