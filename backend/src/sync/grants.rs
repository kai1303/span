use super::oauth;
use crate::domain::provisioning::Grant;
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Value};
use std::time::Duration;

type Result<T> = std::result::Result<T, &'static str>;
const READ: &str = "Could not check membership. Review the account, destination and permissions.";
const WRITE: &str = "The result is unknown. Check membership before making another request.";
const REJECTED: &str =
    "The provider declined access. Review the destination, account and permissions.";
const DIFFERENT: &str = "Another level of access already exists. Review it at the provider.";
const KEY: &str = "No access token available. Check the dedicated Span entry in Keychain Access.";

async fn request(req: RequestBuilder, write: bool, missing: bool) -> Result<Value> {
    let failure = if write { WRITE } else { READ };
    #[cfg(test)]
    if tests::MOCK.try_with(|_| ()).is_ok() {
        return tests::reply(req);
    }
    let response = req.send().await.map_err(|_| failure)?;
    let status = response.status();
    if missing && status.as_u16() == 404 {
        return Ok(Value::Null);
    }
    if status.is_client_error() {
        return Err(REJECTED);
    }
    if !status.is_success() {
        return Err(failure);
    }
    if status.as_u16() == 204 && write {
        return Ok(Value::Null);
    }
    response.json().await.map_err(|_| failure)
}

async fn github(http: &Client, key: &str, grant: &Grant, check: bool) -> Result<&'static str> {
    let b = &grant.binding;
    let (org, team) = b.target.split_once('/').ok_or(READ)?;
    let base = format!("https://api.github.com/orgs/{org}/teams/{team}");
    let url = format!("{base}/memberships/{}", b.account);
    let user = request(
        http.get(format!("https://api.github.com/users/{}", b.account))
            .bearer_auth(key),
        false,
        false,
    )
    .await?;
    if user["type"] != "User"
        || !user["login"]
            .as_str()
            .is_some_and(|s| s.eq_ignore_ascii_case(&b.account))
    {
        return Err(READ);
    }
    let mut member = request(http.get(&url).bearer_auth(key), false, true).await?;
    if member.is_null() {
        let info = request(http.get(&base).bearer_auth(key), false, false).await?;
        if info["slug"] != team || info["organization"]["login"] != org {
            return Err(READ);
        }
        if check {
            return Ok("Absent");
        }
        member = request(
            http.put(&url)
                .bearer_auth(key)
                .json(&json!({"role":"member"})),
            true,
            false,
        )
        .await?;
    }
    if member["role"] != "member" {
        return Err(DIFFERENT);
    }
    match member["state"].as_str() {
        Some("active") => Ok("Granted"),
        Some("pending") => Ok("Invited"),
        _ => Err(WRITE),
    }
}
async fn gitlab(http: &Client, key: &str, grant: &Grant, check: bool) -> Result<&'static str> {
    let b = &grant.binding;
    let id = b.account.parse::<u64>().map_err(|_| READ)?;
    let level = match grant.level.as_str() {
        "Guest" => 10,
        "Reporter" => 20,
        "Developer" => 30,
        _ => return Err(READ),
    };
    let url = format!("https://gitlab.com/api/v4/projects/{}/members", b.target);
    let mut member = request(
        http.get(format!("{url}/all/{id}"))
            .header("PRIVATE-TOKEN", key),
        false,
        true,
    )
    .await?;
    if member.is_null() {
        let project = request(
            http.get(format!("https://gitlab.com/api/v4/projects/{}", b.target))
                .header("PRIVATE-TOKEN", key),
            false,
            false,
        )
        .await?;
        if project["id"].as_u64().map(|v| v.to_string()).as_ref() != Some(&b.target) {
            return Err(READ);
        }
        if check {
            return Ok("Absent");
        }
        member = request(
            http.post(&url)
                .header("PRIVATE-TOKEN", key)
                .json(&json!({"user_id":id,"access_level":level})),
            true,
            false,
        )
        .await?;
        if member.get("queued_users").is_some() {
            return Ok("Invited");
        }
    }
    if member["id"] != id || member["state"] != "active" {
        return Err(WRITE);
    }
    if member["access_level"] != level {
        return Err(DIFFERENT);
    }
    Ok("Granted")
}
async fn slack(http: &Client, key: &str, grant: &Grant, check: bool) -> Result<&'static str> {
    let b = &grant.binding;
    let mut cursor = String::new();
    for _ in 0..50 {
        let page = request(
            http.get("https://slack.com/api/conversations.members")
                .bearer_auth(key)
                .query(&[
                    ("channel", b.target.as_str()),
                    ("limit", "200"),
                    ("cursor", &cursor),
                ]),
            false,
            false,
        )
        .await?;
        if page["ok"] != true {
            return Err(READ);
        }
        if page["members"]
            .as_array()
            .ok_or(READ)?
            .iter()
            .any(|id| id == &b.account)
        {
            return Ok("Granted");
        }
        cursor = page["response_metadata"]["next_cursor"]
            .as_str()
            .unwrap_or("")
            .to_owned();
        if cursor.is_empty() {
            if check {
                return Ok("Absent");
            }
            let result = request(
                http.post("https://slack.com/api/conversations.invite")
                    .bearer_auth(key)
                    .json(&json!({"channel":b.target,"users":b.account})),
                true,
                false,
            )
            .await?;
            if result["ok"] == true && result["channel"]["id"] == b.target {
                return Ok("Granted");
            }
            return Err(if result["ok"] == false {
                REJECTED
            } else {
                WRITE
            });
        }
    }
    Err(READ)
}

async fn run(grant: &Grant, key: &str, check: bool) -> Result<&'static str> {
    let http = Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| READ)?;
    match grant.binding.provider.as_str() {
        "GitHub" => github(&http, key, grant, check).await,
        "GitLab" => gitlab(&http, key, grant, check).await,
        "Slack" => slack(&http, key, grant, check).await,
        _ => Err(READ),
    }
}
async fn revoke(grant: &Grant, key: &str) -> Result<&'static str> {
    if run(grant, key, true).await? != "Granted" {
        return Err("Membership changed. Check it again before removal.");
    }
    let http = Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| READ)?;
    let b = &grant.binding;
    match b.provider.as_str() {
        "GitHub" => {
            let (org, team) = b.target.split_once('/').ok_or(READ)?;
            let url = format!(
                "https://api.github.com/orgs/{org}/teams/{team}/memberships/{}",
                b.account
            );
            request(http.delete(url).bearer_auth(key), true, false).await?;
        }
        "GitLab" => {
            let url = format!(
                "https://gitlab.com/api/v4/projects/{}/members/{}",
                b.target, b.account
            );
            let direct = request(http.get(&url).header("PRIVATE-TOKEN", key), false, true).await?;
            let level = match grant.level.as_str() {
                "Guest" => 10,
                "Reporter" => 20,
                "Developer" => 30,
                _ => return Err(READ),
            };
            if direct["id"].as_u64().map(|id| id.to_string()).as_ref() != Some(&b.account)
                || direct["access_level"] != level
            {
                return Err("Check direct and inherited GitLab access with the project owner.");
            }
            request(
                http.delete(url)
                    .query(&[
                        ("skip_subresources", "true"),
                        ("unassign_issuables", "false"),
                    ])
                    .header("PRIVATE-TOKEN", key),
                true,
                false,
            )
            .await?;
        }
        "Slack" => {
            let result = request(
                http.post("https://slack.com/api/conversations.kick")
                    .bearer_auth(key)
                    .json(&json!({"channel":b.target,"user":b.account})),
                true,
                false,
            )
            .await?;
            if result["ok"] != true {
                return Err(REJECTED);
            }
        }
        _ => return Err(READ),
    }
    match run(grant, key, true).await {
        Ok("Absent") => Ok("Removed"),
        _ => Err("Could not confirm removal. Recheck the provider and any inherited access."),
    }
}
pub async fn submit(grant: &Grant, check: bool, removing: bool) -> Result<&'static str> {
    let id = format!("span-access-{}", grant.binding.provider.to_lowercase());
    // Never begin a delayed write after the outstanding job has expired.
    let key = tokio::time::timeout(
        Duration::from_secs(30),
        oauth::read_key(id, oauth::Access::Manual),
    )
    .await
    .map_err(|_| KEY)?
    .map_err(|_| KEY)?;
    tokio::time::timeout(Duration::from_secs(30), async {
        if removing {
            revoke(grant, &key).await
        } else {
            run(grant, &key, check).await
        }
    })
    .await
    .map_err(|_| WRITE)?
}
#[cfg(test)]
#[path = "grant_tests.rs"]
mod tests;
