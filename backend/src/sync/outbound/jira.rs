use super::super::model::jira_parts;
use super::*;

fn task_type(project: &Value) -> Result<&str> {
    project["issueTypes"]
        .as_array()
        .and_then(|types| {
            types
                .iter()
                .find(|t| t["name"] == "Task" && t["subtask"] != true)
        })
        .and_then(|t| t["id"].as_str())
        .filter(|id| !id.is_empty())
        .ok_or(Rejected(
            "The selected Jira project needs a standard Task issue type.",
        ))
}
fn fields(preview: &Preview) -> Value {
    let mut fields = json!({"summary":preview.title});
    if let Some(text) = &preview.description {
        let content: Vec<_> = text
            .split('\n')
            .map(|line| {
                let line = line.trim_end_matches('\r');
                if line.is_empty() {
                    json!({"type":"paragraph","content":[]})
                } else {
                    json!({"type":"paragraph","content":[{"type":"text","text":line}]})
                }
            })
            .collect();
        fields["description"] = json!({"type":"doc","version":1,"content":content});
    }
    fields
}
fn issue_id(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit())
}
pub(super) async fn prepare(
    http: &Client,
    job: &Job,
    token: String,
    account: String,
) -> Result<Ready> {
    let (site, project) = jira_parts(&job.target).ok_or(Rejected(VERIFY))?;
    let get = |path: &str| {
        http.get(format!("{site}/rest/api/3/{path}"))
            .basic_auth(&account, Some(&token))
    };
    let meta = request(get(&format!("project/{project}")), false).await?;
    if meta["key"] != project {
        return Err(Rejected(VERIFY));
    }
    let destination = required(&meta, "/id")?.to_owned();
    if let Some(link) = &job.link {
        if link.destination != destination || !issue_id(&link.id) {
            return Err(Rejected(VERIFY));
        }
        let issue = request(
            get(&format!("issue/{}?fields=project,updated", link.id)),
            false,
        )
        .await?;
        if issue["id"] != link.id || issue["fields"]["project"]["id"] != destination {
            return Err(Rejected(VERIFY));
        }
        check_stamp(job, required(&issue, "/fields/updated")?)?;
    } else {
        let types = request(
            get(&format!(
                "issue/createmeta/{project}/issuetypes?maxResults=100"
            )),
            false,
        )
        .await?;
        let kind = task_type(&types)?;
        return Ok(Ready {
            account,
            token,
            destination,
            issue_type: Some(kind.into()),
        });
    }
    Ok(Ready {
        account,
        token,
        destination,
        issue_type: None,
    })
}
pub(super) async fn deliver(
    http: &Client,
    job: &Job,
    preview: Preview,
    token: String,
    account: String,
    destination: String,
    kind: Option<String>,
) -> Result<Link> {
    let (site, project) = jira_parts(&job.target).ok_or(Rejected(VERIFY))?;
    let endpoint = format!("{site}/rest/api/3/issue");
    let mut input = fields(&preview);
    let request_builder = if let Some(link) = &job.link {
        http.put(format!("{endpoint}/{}?returnIssue=true", link.id))
    } else {
        input["project"] = json!({"id":destination});
        input["issuetype"] = json!({"id":kind.ok_or(Rejected(VERIFY))?});
        http.post(&endpoint)
    };
    let saved = request(
        request_builder
            .basic_auth(&account, Some(&token))
            .json(&json!({"fields":input})),
        true,
    )
    .await?;
    let id = required(&saved, "/id").map_err(|_| Uncertain)?;
    if !issue_id(id) || job.link.as_ref().is_some_and(|l| l.id != id) {
        return Err(Uncertain);
    }
    let issue = request(
        http.get(format!("{endpoint}/{id}?fields=updated,project,summary"))
            .basic_auth(&account, Some(&token)),
        false,
    )
    .await
    .map_err(|_| Uncertain)?;
    let key = required(&issue, "/key").map_err(|_| Uncertain)?;
    if issue["id"] != id
        || issue["fields"]["project"]["id"] != destination
        || issue["fields"]["summary"] != preview.title
        || !key
            .strip_prefix(&format!("{project}-"))
            .is_some_and(issue_id)
    {
        return Err(Uncertain);
    }
    Ok(Link {
        id: id.into(),
        url: format!("{site}/browse/{key}"),
        stamp: required(&issue, "/fields/updated")
            .map_err(|_| Uncertain)?
            .into(),
        destination,
    })
}
#[test]
fn task_and_description_format() {
    assert!(task_type(&json!({"issueTypes":[{"name":"Task","id":"1","subtask":true}]})).is_err());
    assert_eq!(
        task_type(&json!({"issueTypes":[{"name":"Task","id":"1","subtask":false}]})).unwrap(),
        "1"
    );
    let row = json!({"kind":"issue","title":"Review","body":"First\n\nThird"});
    assert_eq!(
        fields(&Preview::build(&row, false).unwrap()),
        json!({"summary":"Review"})
    );
    let input = fields(&Preview::build(&row, true).unwrap());
    assert_eq!(input["description"]["type"], "doc");
    assert_eq!(
        input["description"]["content"][2]["content"][0]["text"],
        "Third"
    );
}
