use super::model::{row, Options, Row};
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Value};
pub type Result<T> = std::result::Result<T, &'static str>;
pub const INVALID: &str = "Unexpected response from the provider. The previous snapshot was kept.";
pub const AUTH: &str = "Access denied. Check the account, token and read permissions.";
pub async fn read(req: RequestBuilder) -> Result<Value> {
    let mut r = req
        .send()
        .await
        .map_err(|_| "Provider unreachable. Check your network or site URL.")?;
    match r.status().as_u16() {
        200 => {}
        401 | 403 => return Err(AUTH),
        429 => return Err("Provider rate limit reached. Wait before syncing again."),
        404 => return Err("Resource unavailable. Check the site and permissions."),
        400..=499 => {
            return Err("The provider rejected this request. Check the app configuration.")
        }
        _ => return Err("Provider unavailable. Try again later."),
    }
    let mut data = Vec::new();
    while let Some(bytes) = r.chunk().await.map_err(|_| INVALID)? {
        if data.len() + bytes.len() > 8 * 1024 * 1024 {
            return Err("The provider returned too much data. Narrow the selection.");
        }
        data.extend_from_slice(&bytes);
    }
    serde_json::from_slice(&data).map_err(|_| INVALID)
}
pub fn str_at<'a>(v: &'a Value, path: &str) -> &'a str {
    v.pointer(path).and_then(Value::as_str).unwrap_or_default()
}
pub fn list<'a>(v: &'a Value, path: &str) -> Result<&'a [Value]> {
    v.pointer(path)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .ok_or(INVALID)
}
pub fn date(value: &str) -> String {
    value.get(..10).unwrap_or_default().to_string()
}
pub fn flag(yes: bool, text: &str) -> String {
    if yes {
        text.to_owned()
    } else {
        String::new()
    }
}
pub async fn fetch(id: &str, http: &Client, token: &str, o: &mut Options) -> Result<Vec<Row>> {
    match id {
        "gmail" => super::gmail::fetch(http, token, o).await,
        "asana" | "clickup" | "todoist" => super::planning::fetch(id, http, token, o).await,
        "linear" => linear(http, token, o).await,
        "slack" => slack(http, token, o).await,
        "gitlab" => super::engineering::gitlab(http, token, o).await,
        "confluence" => super::engineering::confluence(http, token, o).await,
        "jira" => jira(http, token, o, false).await,
        "notion" => notion(http, token, o).await,
        "grafana" => super::operations::grafana(http, token, o).await,
        "sentry" => super::operations::sentry(http, token, o).await,
        "datadog" => super::operations::datadog(http, token, o).await,
        "pagerduty" => super::operations::pagerduty(http, token, o).await,
        "googledrive" => super::workspace::drive(http, token, o).await,
        "googlemeet" => super::workspace::meet(http, token, o).await,
        _ => Err(INVALID),
    }
}
async fn linear(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let query = r#"query Workspace($issue:Boolean!, $project:Boolean!, $cycle:Boolean!){
      viewer { assignedIssues(first:40,orderBy:updatedAt){ nodes {
        identifier title url
        state @include(if:$issue){name} assignee @include(if:$issue){name}
        project @include(if:$project){name lastUpdate{body}}
        cycle @include(if:$cycle){number progress}
      } } }
    }"#;
    let [issue, project, cycle] = o.fields;
    let v = read(
        http.post("https://api.linear.app/graphql")
            .header("Authorization", key)
            .json(
                &json!({"query":query,"variables":{"issue":issue,"project":project,"cycle":cycle}}),
            ),
    )
    .await?;
    if !v["errors"].is_null() {
        return Err(
            "Linear could not read the assigned issues. Check your API key and team permissions.",
        );
    }
    linear_rows(&v, o)
}
fn linear_rows(v: &Value, o: &Options) -> Result<Vec<Row>> {
    let [issue, project, cycle] = o.fields;
    let mut rows = vec![];
    for n in list(v, "/data/viewer/assignedIssues/nodes")? {
        let mut tags = vec![
            flag(issue, str_at(n, "/state/name")),
            flag(issue, str_at(n, "/assignee/name")),
            flag(project, str_at(n, "/project/name")),
        ];
        if let (true, Some(progress)) = (cycle, n["cycle"]["progress"].as_f64()) {
            tags.push(format!(
                "Cycle {} · {:.0}%",
                n["cycle"]["number"],
                progress * 100.0
            ))
        }
        let mut r = row(
            &format!("{} {}", str_at(n, "/identifier"), str_at(n, "/title")),
            tags,
            str_at(n, "/url"),
        );
        if project {
            r.body = str_at(n, "/project/lastUpdate/body")
                .chars()
                .take(3000)
                .collect()
        }
        rows.push(r);
    }
    Ok(rows)
}
async fn slack(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let auth = read(
        http.post("https://slack.com/api/auth.test")
            .bearer_auth(key),
    )
    .await?;
    let user = auth["user_id"]
        .as_str()
        .filter(|_| auth["ok"] == true)
        .ok_or(AUTH)?;
    let query = format!("<@{user}>");
    let v = read(
        http.get("https://slack.com/api/search.messages")
            .bearer_auth(key)
            .query(&[
                ("query", query.as_str()),
                ("count", "40"),
                ("sort", "timestamp"),
                ("sort_dir", "desc"),
            ]),
    )
    .await?;
    if v["ok"] != true {
        return Err("Slack requires a user token with search:read permission.");
    }
    slack_rows(&v, o)
}
fn slack_rows(v: &Value, o: &Options) -> Result<Vec<Row>> {
    let [mentions, links, reminders] = o.fields;
    Ok(list(v, "/messages/matches")?
        .iter()
        .map(|m| {
            let channel = str_at(m, "/channel/name");
            let mut r = row(
                if mentions {
                    str_at(m, "/text")
                } else {
                    "Slack mention"
                },
                vec![
                    channel.into(),
                    str_at(m, "/username").into(),
                    flag(reminders, "Follow up"),
                ],
                if links { str_at(m, "/permalink") } else { "" },
            );
            if mentions {
                r.body = str_at(m, "/text").chars().take(4000).collect()
            }
            r
        })
        .collect())
}
pub async fn jira(http: &Client, key: &str, o: &Options, detailed: bool) -> Result<Vec<Row>> {
    let fields = read(
        http.get(format!("{}/rest/api/3/field", o.site))
            .basic_auth(&o.email, Some(key)),
    )
    .await?;
    let sprint = list(&fields, "")?
        .iter()
        .find(|f| str_at(f, "/schema/custom").ends_with(":gh-sprint") || f["name"] == "Sprint")
        .and_then(|f| f["id"].as_str())
        .ok_or("Jira sprint field unavailable. Check Jira Software access.")?;
    let jql = format!(
        r#"project = "{}" AND sprint in openSprints() ORDER BY updated DESC"#,
        o.project
    );
    let mut requested = vec!["summary", "status", "priority", "issuelinks", sprint];
    if detailed {
        requested.extend(["description", "duedate"]);
    }
    let v = read(
        http.post(format!("{}/rest/api/3/search/jql", o.site))
            .basic_auth(&o.email, Some(key))
            .json(&json!({"jql":jql,"fields":requested,"maxResults":50})),
    )
    .await?;
    jira_rows(&v, o, sprint)
}
fn jira_rows(v: &Value, o: &Options, sprint: &str) -> Result<Vec<Row>> {
    let [scope, blockers, carry] = o.fields;
    let mut rows = vec![];
    for i in list(v, "/issues")? {
        let key = i["key"].as_str().ok_or(INVALID)?;
        let f = &i["fields"];
        let s = f[sprint].as_array().map(Vec::as_slice).unwrap_or_default();
        let active = s
            .iter()
            .find(|s| s["state"] == "active")
            .map(|s| str_at(s, "/name"))
            .unwrap_or("Active sprint");
        let previous = s.iter().any(|s| s["state"] == "closed");
        let blocked = str_at(f, "/priority/name").eq_ignore_ascii_case("blocker")
            || f["issuelinks"].as_array().is_some_and(|links| {
                links.iter().any(|l| {
                    !l["inwardIssue"].is_null()
                        && str_at(l, "/type/inward").eq_ignore_ascii_case("is blocked by")
                        && str_at(l, "/inwardIssue/fields/status/statusCategory/key") != "done"
                })
            });
        if !scope && !(blockers && blocked) && !(carry && previous) {
            continue;
        }
        let mut issue = row(
            &format!("{key} {}", str_at(f, "/summary")),
            vec![
                flag(scope, active),
                str_at(f, "/duedate").into(),
                str_at(f, "/status/name").into(),
                flag(blockers && blocked, "Blocked"),
                flag(carry && previous, "Carryover"),
            ],
            &format!("{}/browse/{key}", o.site),
        );
        issue.body = super::engineering::adf(&f["description"]);
        rows.push(issue);
    }
    Ok(rows)
}
async fn notion(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let auth =
        move |req: RequestBuilder| req.bearer_auth(key).header("Notion-Version", "2025-09-03");
    let v = read(
        auth(http.post("https://api.notion.com/v1/search")).json(&json!({
            "page_size": 50,
            "filter": {"property":"object","value":"page"},
            "sort": {"direction":"descending","timestamp":"last_edited_time"}
        })),
    )
    .await?;
    notion_rows(&v, o, move |id| async move {
        // Stay below Notion's average three requests per second, including search.
        // read() stops the sync on 429; never retry or follow pagination here.
        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        read(auth(http.get(format!(
            "https://api.notion.com/v1/blocks/{id}/children"
        ))))
        .await
    })
    .await
}

fn removed(item: &Value) -> bool {
    item["archived"] == true || item["in_trash"] == true || item["deleted"] == true
}

fn notion_text(page: uuid::Uuid, data: &Value) -> Result<String> {
    let mut lines = Vec::new();
    for block in list(data, "/results")?.iter().take(100) {
        let kind = str_at(block, "/type");
        if block["object"] != "block"
            || removed(block)
            || uuid::Uuid::parse_str(str_at(block, "/parent/page_id")).ok() != Some(page)
            || !matches!(
                kind,
                "paragraph"
                    | "heading_1"
                    | "heading_2"
                    | "heading_3"
                    | "bulleted_list_item"
                    | "numbered_list_item"
                    | "to_do"
                    | "toggle"
                    | "quote"
                    | "callout"
            )
        {
            continue;
        }
        if let Some(parts) = block[kind]["rich_text"].as_array() {
            let text: String = parts
                .iter()
                .map(|part| str_at(part, "/plain_text"))
                .collect();
            if !text.trim().is_empty() {
                lines.push(text.trim().to_owned());
            }
        }
    }
    let excerpt: String = lines.join("\n").chars().take(1400).collect();
    Ok(excerpt.trim_end().into())
}

async fn notion_rows<F>(
    v: &Value,
    o: &Options,
    mut children: impl FnMut(uuid::Uuid) -> F + Send,
) -> Result<Vec<Row>>
where
    F: std::future::Future<Output = Result<Value>> + Send,
{
    let [titles, links, edited] = o.fields;
    let mut rows = Vec::new();
    let mut fetched = std::collections::HashSet::new();
    for page in list(v, "/results")?.iter().take(50) {
        if page["object"] != "page" || removed(page) {
            continue;
        }
        let title: String = page["properties"]
            .as_object()
            .into_iter()
            .flat_map(|m| m.values())
            .filter_map(|p| p["title"].as_array())
            .flatten()
            .map(|p| str_at(p, "/plain_text"))
            .collect();
        let mut r = row(
            if !titles {
                "Notion page"
            } else if title.is_empty() {
                "Untitled"
            } else {
                &title
            },
            vec![flag(edited, &date(str_at(page, "/last_edited_time")))],
            if links { str_at(page, "/url") } else { "" },
        );
        let raw = str_at(page, "/id");
        let id = uuid::Uuid::parse_str(raw)
            .ok()
            .filter(|id| matches!(raw.len(), 32 | 36) && !id.is_nil());
        if id.is_none() || super::model::notion_link(&r.url) != id {
            r.url.clear();
        }
        if o.notion_page_text == Some(true) && fetched.len() < 6 {
            if let Some(id) = id.filter(|id| fetched.insert(*id)) {
                r.body = notion_text(id, &children(id).await?)?;
            }
        }
        rows.push(r);
    }
    Ok(rows)
}

#[tokio::test]
async fn notion_pages_keep_metadata_and_bound_shared_top_level_reads() {
    let mut options: Options = serde_json::from_value(json!({
        "fields":[true,true,true], "targets":["Documents"]
    }))
    .unwrap();
    let mut pages = vec![
        json!({"object":"page","id":"../bad"}),
        json!({"object":"page","id":uuid::Uuid::from_u128(99).to_string(),"archived":true}),
        json!({"object":"page","id":uuid::Uuid::from_u128(98).to_string(),"in_trash":true}),
        json!({"object":"database","id":uuid::Uuid::from_u128(97).to_string()}),
    ];
    for n in 1..=49 {
        let id = uuid::Uuid::from_u128(n);
        pages.push(json!({
            "object":"page", "id":id.to_string(),
            "url":format!("https://www.notion.so/Plan-{}", id.simple()),
            "last_edited_time":"2026-12-01T00:00:00Z"
        }));
    }
    let search = json!({"results":pages});
    let metadata = notion_rows(&search, &options, |_| async { panic!("not enabled") })
        .await
        .unwrap();
    assert_eq!(metadata.len(), 47);
    assert!(metadata.iter().all(|row| row.body.is_empty()));
    options.notion_page_text = Some(true);
    let mut calls = vec![];
    let rows = notion_rows(&search, &options, |id| {
        calls.push(id.as_u128());
        async move {
            let block = json!({
                "object":"block","type":"paragraph","parent":{"page_id":id.to_string()},
                "paragraph":{"rich_text":[{"plain_text":"  Payment migration "},
                    {"plain_text":"depends on Ledger.  ","href":"ignored"}],
                    "children":[{"plain_text":"nested"}]}
            });
            let mut wrong = block.clone();
            wrong["parent"] = json!({"page_id":uuid::Uuid::from_u128(99).to_string()});
            let mut nested = block.clone();
            nested["parent"] = json!({"block_id":id.to_string()});
            let mut archived = block.clone();
            archived["archived"] = json!(true);
            let mut unsupported = block.clone();
            unsupported["type"] = json!("child_page");
            let mut long = block.clone();
            long["paragraph"]["rich_text"] = json!([{"plain_text":"界".repeat(1600)}]);
            Ok(json!({"results":[wrong,nested,archived,unsupported,block,long]}))
        }
    })
    .await
    .unwrap();
    assert_eq!(calls, [1, 2, 3, 4, 5, 6]);
    assert_eq!(rows.len(), metadata.len());
    assert_eq!(rows[1].detail, "2026-12-01");
    assert_eq!(rows[1].url, metadata[1].url);
    assert!(!rows[1].url.is_empty());
    assert!(rows[1]
        .body
        .starts_with("Payment migration depends on Ledger.\n界"));
    assert_eq!(rows[1].body.chars().count(), 1400);
    assert!(rows[0].body.is_empty() && rows[7].body.is_empty());
    let mut denied = 0;
    assert!(notion_rows(&search, &options, |_| {
        denied += 1;
        async { Err(AUTH) }
    })
    .await
    .is_err());
    assert_eq!(denied, 1);
}

#[test]
fn issue_updates_and_mention_permissions() {
    let mut o = super::model::sample();
    let result=linear_rows(&json!({"data":{"viewer":{"assignedIssues":{"nodes":[{"identifier":"ENG-2","title":"Docs","cycle":{"number":2,"progress":0.25},"project":{"lastUpdate":{"body":"Release"}}}]}}}}),&o).unwrap();
    assert_eq!(result[0].body, "Release");
    assert!(result[0].detail.contains("25%"));
    let messages =
        json!({"messages":{"matches":[{"text":"Review this","permalink":"https://example.org"}]}});
    let r = slack_rows(&messages, &o).unwrap();
    assert_eq!(r[0].body, "Review this");
    o.fields = [false, false, true];
    let r = slack_rows(&messages, &o).unwrap();
    assert!(r[0].url.is_empty() && r[0].body.is_empty());
    assert!(slack_rows(&json!({"ok":false}), &o).is_err());
}
#[tokio::test]
async fn jira_scope_and_notion_title() {
    let o = super::model::sample();
    let r=jira_rows(&json!({"issues":[{"key":"ENG-1","fields":{"summary":"UI","priority":{"name":"Blocker"},"customfield_7":[{"state":"closed"},{"state":"active","name":"Sprint 4"}]}}]}),&o,"customfield_7").unwrap();
    assert!(
        r[0].detail.contains("Carryover")
            && r[0].detail.contains("Blocked")
            && r[0].detail.contains("Sprint 4")
    );
    let data = json!({"results":[{
        "object":"page","properties":{"Page Name":{"title":[{"plain_text":"A"},{"plain_text":"B"}]}}
    }]});
    let r = notion_rows(&data, &o, |_| async { panic!("metadata only") })
        .await
        .unwrap();
    assert_eq!(r[0].title, "AB");
}
