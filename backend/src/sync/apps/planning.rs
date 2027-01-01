use super::{
    model::{row, Options, Row},
    providers::{date, list, read, str_at, Result, INVALID},
};
use reqwest::{Client, RequestBuilder};
use serde_json::Value;

const LIMIT: usize = 50;

pub async fn fetch(id: &str, http: &Client, token: &str, o: &Options) -> Result<Vec<Row>> {
    let response = read(request(id, http, token, o)?).await?;
    rows(id, &response, o)
}

fn request(id: &str, http: &Client, token: &str, o: &Options) -> Result<RequestBuilder> {
    let project = &o.project;
    let [context, due, links] = o.fields;
    match id {
        "asana" => {
            let mut fields = vec!["name", "completed"];
            if context {
                fields.push("assignee.name");
            }
            if due {
                fields.push("due_on");
            }
            if links {
                fields.push("permalink_url");
            }
            Ok(http
                .get(format!(
                    "https://app.asana.com/api/1.0/projects/{project}/tasks"
                ))
                .bearer_auth(token)
                .query(&[
                    ("completed_since", "now"),
                    ("opt_fields", fields.join(",").as_str()),
                ])
                .query(&[("limit", LIMIT)]))
        }
        "clickup" => Ok(http
            .get(format!(
                "https://api.clickup.com/api/v2/list/{project}/task"
            ))
            .header("Authorization", token)
            .query(&[
                ("include_closed", "false"),
                ("order_by", "updated"),
                ("page", "0"),
            ])),
        "todoist" => {
            let req = http
                .get("https://api.todoist.com/api/v1/tasks")
                .bearer_auth(token)
                .query(&[("limit", LIMIT)]);
            Ok(if project.is_empty() {
                req
            } else {
                req.query(&[("project_id", project)])
            })
        }
        _ => Err(INVALID),
    }
}

fn rows(id: &str, v: &Value, o: &Options) -> Result<Vec<Row>> {
    let (path, title_key) = match id {
        "asana" => ("/data", "/name"),
        "clickup" => ("/tasks", "/name"),
        "todoist" => ("/results", "/content"),
        _ => return Err(INVALID),
    };
    let [context, due, links] = o.fields;
    let mut rows = Vec::new();
    for task in list(v, path)?.iter().take(LIMIT) {
        if task["completed"] == true
            || task["checked"] == true
            || task["is_deleted"] == true
            || task["status"]["type"] == "closed"
        {
            continue;
        }
        let title = str_at(task, title_key).trim();
        if title.is_empty() {
            return Err(INVALID);
        }
        let mut detail = vec![];
        if context {
            detail.push(match id {
                "asana" => str_at(task, "/assignee/name").into(),
                "clickup" => str_at(task, "/status/status").into(),
                _ => match task["priority"].as_u64() {
                    Some(p @ 1..=4) => format!("P{}", 5 - p),
                    _ => String::new(),
                },
            });
        }
        if due {
            let day = match id {
                "asana" => date(str_at(task, "/due_on")),
                "clickup" => str_at(task, "/due_date")
                    .parse::<i64>()
                    .ok()
                    .and_then(chrono::DateTime::from_timestamp_millis)
                    .map(|t| t.format("%Y-%m-%d %H:%M UTC").to_string())
                    .unwrap_or_default(),
                _ => date(str_at(task, "/due/date")),
            };
            if !day.is_empty() {
                detail.push(format!("Due {day}"));
            }
        }
        let link = if links {
            task_link(id, task)
        } else {
            String::new()
        };
        rows.push(row(title, detail, &link));
    }
    Ok(rows)
}

fn task_link(id: &str, task: &Value) -> String {
    if id == "asana" {
        let link = str_at(task, "/permalink_url");
        // row() additionally rejects credentials, non-HTTPS URLs and oversized links.
        return if link.starts_with("https://app.asana.com/") && !link.contains(['?', '#']) {
            link.into()
        } else {
            String::new()
        };
    }
    let key = str_at(task, "/id");
    if key.is_empty() || key.len() > 64 || !key.bytes().all(|c| c.is_ascii_alphanumeric()) {
        return String::new();
    }
    match id {
        "clickup" => format!("https://app.clickup.com/t/{key}"),
        "todoist" => format!("https://app.todoist.com/app/task/{key}"),
        _ => String::new(),
    }
}

#[cfg(test)]
#[path = "planning_tests.rs"]
mod tests;
