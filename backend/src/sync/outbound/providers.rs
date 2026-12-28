#[path = "drive.rs"]
mod drive;
#[path = "gmail.rs"]
mod gmail;
#[path = "jira.rs"]
mod jira;
#[path = "meet.rs"]
mod meet;
#[path = "notion.rs"]
mod notion;
#[path = "operations.rs"]
mod operations;
#[path = "slack.rs"]
mod slack;
use super::model::{Choices, Job, Link, Preview, Provider};
use crate::store::Role;
use crate::sync::{google, oauth};
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Value};
use std::{process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, time::timeout};

#[derive(Debug)]
pub enum Failure {
    Rejected(&'static str),
    Changed(String),
    Uncertain,
}
use Failure::{Rejected, Uncertain};
type Result<T> = std::result::Result<T, Failure>;
const PERMISSION: &str = "Access denied. Check your account, destination and write permissions.";
const VERIFY: &str = "Could not verify the destination. Check the external item and try again.";
const CALENDAR: &str = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const LINEAR: &str = "https://api.linear.app/graphql";
pub struct Ready {
    issue_type: Option<String>,
    account: String,
    destination: String,
    token: String,
}

fn required<'a>(v: &'a Value, path: &str) -> Result<&'a str> {
    v.pointer(path)
        .and_then(Value::as_str)
        .filter(|x| !x.is_empty())
        .ok_or(Rejected(VERIFY))
}
fn check_stamp(job: &Job, stamp: &str) -> Result<()> {
    if job.expected() != Some(stamp) {
        return Err(Failure::Changed(stamp.into()));
    }
    Ok(())
}
fn ambiguous(write: bool) -> Failure {
    if write {
        Uncertain
    } else {
        Rejected(VERIFY)
    }
}
#[cfg(test)]
#[path = "transport_tests.rs"]
mod transport_tests;
async fn request(req: RequestBuilder, write: bool) -> Result<Value> {
    #[cfg(test)]
    if transport_tests::mocked() {
        return transport_tests::reply(req, write);
    }
    let response = req.send().await.map_err(|_| ambiguous(write))?;
    let status = response.status().as_u16();
    match status {
        200..=299 => {}
        401 | 403 => return Err(Rejected(PERMISSION)),
        400 | 404 | 422 => {
            return Err(Rejected(
                "The provider rejected this request. Check your destination and selected fields.",
            ))
        }
        412 => {
            return Err(Rejected(
                "Calendar changed during publishing. Check the event and try again.",
            ))
        }
        429 => return Err(Rejected("Provider rate limit reached. Try again later.")),
        _ => return Err(ambiguous(write)),
    }
    let reply: Value = response.json().await.map_err(|_| ambiguous(write))?;
    graphql_errors(&reply, write)?;
    Ok(reply)
}
fn graphql_errors(reply: &Value, write: bool) -> Result<()> {
    if reply["errors"].as_array().is_some_and(|e| !e.is_empty()) {
        if write
            && !reply["data"].is_null()
            && reply["data"]
                .as_object()
                .is_some_and(|m| m.values().any(|v| !v.is_null()))
        {
            return Err(Uncertain);
        }
        return Err(Rejected(
            "Issue request rejected. Check the team or repository and your permissions.",
        ));
    }
    Ok(())
}
async fn gh(role: Role, query: &str, variables: Value, write: bool) -> Result<Value> {
    let mut child = super::super::github::provider::command(role)
        .map_err(Rejected)?
        .args(["api", "--hostname", "github.com", "graphql", "--input", "-"])
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env_remove("GH_DEBUG")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| Rejected("Install GitHub CLI and sign in."))?;
    let input = json!({"query":query,"variables":variables});
    child
        .stdin
        .take()
        .ok_or(Rejected(VERIFY))?
        .write_all(input.to_string().as_bytes())
        .await
        .map_err(|_| ambiguous(write))?;
    let output = timeout(Duration::from_secs(25), child.wait_with_output())
        .await
        .map_err(|_| ambiguous(write))?
        .map_err(|_| ambiguous(write))?;
    let reply: Value = serde_json::from_slice(&output.stdout).map_err(|_| ambiguous(write))?;
    graphql_errors(&reply, write)?;
    if !output.status.success() {
        return Err(ambiguous(write));
    }
    Ok(reply)
}
async fn credential(id: String) -> Result<String> {
    #[cfg(test)]
    if transport_tests::mocked() {
        return Ok("synthetic".into());
    }
    timeout(
        Duration::from_secs(45),
        oauth::read_key(id, oauth::Access::Manual),
    )
    .await
    .ok()
    .and_then(|v| v.ok())
    .ok_or(Rejected("Allow the app credential in Keychain and retry."))
}
pub async fn prepare(
    role: Role,
    http: &Client,
    job: &Job,
    choices: Choices,
    access: Option<String>,
) -> Result<Ready> {
    match job.provider {
        Provider::Gmail => gmail::prepare(http, job, access.ok_or(Rejected(PERMISSION))?).await,
        Provider::GoogleDrive => {
            drive::prepare(http, job, access.ok_or(Rejected(PERMISSION))?).await
        }
        Provider::Notion => notion::prepare(http, job, credential(choices.notion_key).await?).await,
        Provider::Grafana => {
            operations::grafana(http, job, credential(choices.grafana_key).await?).await
        }
        Provider::PagerDuty => {
            operations::pagerduty(http, job, credential(choices.pagerduty_key).await?).await
        }
        Provider::Slack => slack::prepare(http, job, credential(choices.slack_key).await?).await,
        Provider::Jira => {
            jira::prepare(
                http,
                job,
                credential(choices.jira_key).await?,
                choices.jira_email,
            )
            .await
        }
        Provider::GoogleMeet => Ok(Ready {
            issue_type: None,
            destination: job.target.clone(),
            token: access.ok_or(Rejected(PERMISSION))?,
            account: String::new(),
        }),
        Provider::Github => {
            let (owner, name) = job.target.split_once('/').ok_or(Rejected(VERIFY))?;
            let v=gh(role, "query($owner:String!,$name:String!){viewer{id} repository(owner:$owner,name:$name){id nameWithOwner hasIssuesEnabled isArchived}}",json!({"owner":owner,"name":name}),false).await?;
            let repo = &v["data"]["repository"];
            if required(&v, "/data/viewer/id")? != choices.github_user
                || !required(repo, "/nameWithOwner")?.eq_ignore_ascii_case(&job.target)
                || repo["hasIssuesEnabled"] != true
                || repo["isArchived"] != false
            {
                return Err(Rejected(
                    "Check your GitHub account and repository issue settings.",
                ));
            }
            let destination = required(repo, "/id")?.to_owned();
            if let Some(link) = &job.link {
                let v = gh(
                    role,
                    "query($id:ID!){node(id:$id){... on Issue{updatedAt repository{id}}}}",
                    json!({"id":link.id}),
                    false,
                )
                .await?;
                if destination != link.destination
                    || required(&v, "/data/node/repository/id")? != destination
                {
                    return Err(Rejected(VERIFY));
                }
                check_stamp(job, required(&v, "/data/node/updatedAt")?)?;
            }
            Ok(Ready {
                issue_type: None,
                account: String::new(),
                destination,
                token: String::new(),
            })
        }
        Provider::Linear => {
            let key = credential(choices.linear_key).await?;
            let req = |q: &str, v: Value| {
                http.post(LINEAR)
                    .header("Authorization", &key)
                    .json(&json!({"query":q,"variables":v}))
            };
            let v = request(
                req(
                    "query($key:String!){teams(first:2,filter:{key:{eq:$key}}){nodes{id key}}}",
                    json!({"key":job.target}),
                ),
                false,
            )
            .await?;
            let teams = v["data"]["teams"]["nodes"]
                .as_array()
                .ok_or(Rejected(VERIFY))?;
            if teams.len() != 1 || teams[0]["key"] != job.target {
                return Err(Rejected(
                    "Linear team key not found. Enter the team prefix, such as ENG.",
                ));
            }
            let destination = required(&teams[0], "/id")?.to_owned();
            if let Some(link) = &job.link {
                let v = request(
                    req(
                        "query($id:String!){issue(id:$id){updatedAt team{id}}}",
                        json!({"id":link.id}),
                    ),
                    false,
                )
                .await?;
                if destination != link.destination
                    || required(&v, "/data/issue/team/id")? != destination
                {
                    return Err(Rejected(VERIFY));
                }
                check_stamp(job, required(&v, "/data/issue/updatedAt")?)?;
            }
            Ok(Ready {
                issue_type: None,
                account: String::new(),
                destination,
                token: key,
            })
        }
        Provider::GoogleCalendar => {
            let token = access.ok_or(Rejected(PERMISSION))?;
            let calendars = google::discover(http, &token)
                .await
                .map_err(|_| Rejected(VERIFY))?;
            if !calendars
                .iter()
                .any(|cal| cal.primary && cal.id == job.target)
            {
                return Err(Rejected(
                    "Choose the Google account matching the selected primary calendar.",
                ));
            }
            if let Some(link) = &job.link {
                if link.destination != job.target
                    || !link.id.bytes().all(|c| c.is_ascii_alphanumeric())
                {
                    return Err(Rejected(VERIFY));
                }
                let v = request(
                    http.get(format!("{CALENDAR}/{}", link.id))
                        .bearer_auth(&token),
                    false,
                )
                .await?;
                if v["status"] == "cancelled"
                    || v["attendees"].as_array().is_some_and(|a| !a.is_empty())
                    || !v["recurrence"].is_null()
                {
                    return Err(Rejected(
                        "This event is cancelled, recurring or has guests. Edit it in Calendar.",
                    ));
                }
                check_stamp(job, required(&v, "/etag")?)?;
            }
            Ok(Ready {
                issue_type: None,
                account: String::new(),
                destination: job.target.clone(),
                token,
            })
        }
    }
}
fn issue_input(preview: &Preview, github: bool) -> Value {
    let mut input = json!({"title":preview.title});
    if let Some(text) = &preview.description {
        input[if github { "body" } else { "description" }] = json!(text);
    }
    input
}
fn linear_mutation(
    preview: &Preview,
    id: &str,
    destination: &str,
    old_link: &Option<Link>,
) -> Value {
    let mut input = issue_input(preview, false);
    let (query, variables) = if let Some(old) = old_link {
        ("mutation($id:String!,$input:IssueUpdateInput!){result:issueUpdate(id:$id,input:$input){success issue{id url updatedAt}}}",json!({"id":old.id,"input":input}))
    } else {
        input["teamId"] = json!(destination);
        input["id"] = json!(id);
        ("mutation($input:IssueCreateInput!){result:issueCreate(input:$input){success issue{id url updatedAt}}}",json!({"input":input}))
    };
    json!({"query":query,"variables":variables})
}
fn event_input(preview: &Preview) -> Value {
    json!({"summary":preview.title,"start":{"dateTime":preview.start},"end":{"dateTime":preview.end}})
}
fn link(value: &Value, destination: String, calendar: bool) -> Result<Link> {
    let field = |k: &str| {
        value[k]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(String::from)
            .ok_or(Uncertain)
    };
    let url = field(if calendar { "htmlLink" } else { "url" })?;
    if !url::Url::parse(&url)
        .is_ok_and(|u| u.scheme() == "https" && u.username().is_empty() && u.password().is_none())
    {
        return Err(Uncertain);
    }
    Ok(Link {
        id: field("id")?,
        url,
        stamp: field(if calendar { "etag" } else { "updatedAt" })?,
        destination,
    })
}
pub async fn deliver(
    role: Role,
    http: &Client,
    job: &Job,
    preview: Preview,
    ready: Ready,
) -> Result<Link> {
    let Ready {
        destination,
        token,
        account,
        issue_type,
    } = ready;
    match job.provider {
        Provider::Gmail => gmail::deliver(http, job, preview, token).await,
        Provider::GoogleDrive => drive::deliver(http, job, preview, token, destination).await,
        Provider::Notion => notion::deliver(http, job, preview, token, destination).await,
        Provider::Grafana => operations::annotate(http, job, preview, token, destination).await,
        Provider::PagerDuty => {
            operations::note(http, job, preview, token, account, destination).await
        }
        Provider::Slack => slack::deliver(http, job, preview, token, account, destination).await,
        Provider::Jira => {
            jira::deliver(http, job, preview, token, account, destination, issue_type).await
        }
        Provider::GoogleMeet => meet::create(http, token).await,
        Provider::Github => {
            let mut input = issue_input(&preview, true);
            let query = if let Some(old) = &job.link {
                input["id"] = json!(old.id);
                "mutation($input:UpdateIssueInput!){result:updateIssue(input:$input){issue{id url updatedAt}}}"
            } else {
                input["repositoryId"] = json!(destination);
                "mutation($input:CreateIssueInput!){result:createIssue(input:$input){issue{id url updatedAt}}}"
            };
            let v = gh(role, query, json!({"input":input}), true).await?;
            link(&v["data"]["result"]["issue"], destination, false)
        }
        Provider::Linear => {
            let payload = linear_mutation(&preview, &job.id, &destination, &job.link);
            let v = request(
                http.post(LINEAR)
                    .header("Authorization", token)
                    .json(&payload),
                true,
            )
            .await?;
            if v["data"]["result"]["success"] != true {
                return Err(Uncertain);
            }
            link(&v["data"]["result"]["issue"], destination, false)
        }
        Provider::GoogleCalendar => {
            let mut payload = event_input(&preview);
            let req = if let Some(old) = &job.link {
                http.patch(format!("{CALENDAR}/{}", old.id))
                    .header("If-Match", job.expected().ok_or(Rejected(VERIFY))?)
            } else {
                payload["id"] = json!(job.id.replace('-', ""));
                payload["visibility"] = json!("private");
                http.post(CALENDAR)
            };
            let v = request(
                req.bearer_auth(token)
                    .query(&[("sendUpdates", "none")])
                    .json(&payload),
                true,
            )
            .await?;
            link(&v, destination, true)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn linear_create_and_linked_updates() {
        let preview = Preview::build(
            &json!({"kind":"issue","title":"Review","body":"private"}),
            false,
        )
        .unwrap();
        let create = linear_mutation(&preview, "new-id", "team", &None);
        assert_eq!(
            create["variables"],
            json!({"input":{"title":"Review","teamId":"team","id":"new-id"}})
        );
        assert!(create["query"].as_str().unwrap().contains("issueCreate("));
        let old=link(&json!({"id":"existing","url":"https://linear.app/demo/issue/ENG-5","updatedAt":"stamp"}),"team".into(),false).unwrap();
        let update = linear_mutation(&preview, "next-id", "team", &Some(old));
        assert_eq!(
            update["variables"],
            json!({"id":"existing","input":{"title":"Review"}})
        );
        assert!(update["query"].as_str().unwrap().contains("issueUpdate("));
    }
    #[test]
    fn only_explicitly_selected_fields() {
        let row = json!({"kind":"issue","title":"Review","body":"optional","people":["private"],"comments":["private"]});
        let preview = Preview::build(&row, false).unwrap();
        for github in [true, false] {
            assert_eq!(issue_input(&preview, github), json!({"title":"Review"}));
        }
        let full = Preview::build(&row, true).unwrap();
        assert_eq!(
            issue_input(&full, true),
            json!({"title":"Review","body":"optional"})
        );
        assert_eq!(
            issue_input(&full, false),
            json!({"title":"Review","description":"optional"})
        );
        let row = json!({"kind":"meeting","title":"Review","body":"private","people":["private"],"start":"2026-12-30","time":"08:15","minutes":30});
        assert!(Preview::build(&row, true).is_err());
        let p = Preview::build(&row, false).unwrap();
        assert_eq!(
            event_input(&p),
            json!({"summary":"Review","start":{"dateTime":p.start},"end":{"dateTime":p.end}})
        );
    }
    #[test]
    fn partial_mutations_have_unknown_outcomes() {
        assert!(matches!(
            graphql_errors(&json!({"data":{"result":{}},"errors":[{}]}), true),
            Err(Uncertain)
        ));
        assert!(link(
            &json!({"id":"1","url":"javascript:void(0)","updatedAt":"now"}),
            "team".into(),
            false
        )
        .is_err());
    }
}
