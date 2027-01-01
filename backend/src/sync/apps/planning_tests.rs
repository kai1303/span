use super::*;
use crate::sync::apps::model::{sample, Setup, APPS};
use serde_json::json;

#[test]
fn requests_are_scoped_gets_with_header_only_auth() {
    let http = Client::new();
    for (id, url, auth) in [
        (
            "asana",
            concat!(
                "https://app.asana.com/api/1.0/projects/42/tasks",
                "?completed_since=now&opt_fields=name%2Ccompleted&limit=50"
            ),
            "Bearer fixture",
        ),
        (
            "clickup",
            concat!(
                "https://api.clickup.com/api/v2/list/42/task",
                "?include_closed=false&order_by=updated&page=0"
            ),
            "fixture",
        ),
        (
            "todoist",
            "https://api.todoist.com/api/v1/tasks?limit=50&project_id=42",
            "Bearer fixture",
        ),
    ] {
        let mut options = sample();
        options.project = "42".into();
        options.fields = [false; 3];
        let req = request(id, &http, "fixture", &options)
            .unwrap()
            .build()
            .unwrap();
        assert_eq!(req.method(), "GET");
        assert_eq!(req.url().as_str(), url);
        assert_eq!(req.headers()["authorization"], auth);
    }
    let mut options = sample();
    options.project.clear();
    let req = request("todoist", &http, "fixture", &options)
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(
        req.url().as_str(),
        "https://api.todoist.com/api/v1/tasks?limit=50"
    );
}

#[test]
fn task_scope_validation() {
    for id in ["asana", "clickup", "todoist"] {
        let app = *APPS.iter().find(|a| a.id == id).unwrap();
        let mut setup: Setup = serde_json::from_value(json!({"token":"demo","options":{
            "fields":[true,true,true],"targets":["My tasks"],"project":"42"
        }}))
        .unwrap();
        assert!(setup.validate(app, None).is_ok());
        for bad in ["../tasks", "1?a", "1/2", "1 2", "https://example.org"] {
            setup.options.project = bad.into();
            assert!(setup.validate(app, None).is_err());
        }
        for special in ["", "6XGgm6PHrGgMpCFX"] {
            setup.options.project = special.into();
            assert_eq!(setup.validate(app, None).is_ok(), id == "todoist");
        }
        setup.options.project = "42".into();
        setup.options.site = "https://example.org".into();
        assert!(setup.validate(app, None).is_err());
    }
}

#[test]
fn tasks_preserve_selected_metadata_only_and_bound_the_import() {
    for (id, path, task, detail, url) in [
        (
            "asana",
            "data",
            json!({"name":"Review","assignee":{"name":"Dev"},"due_on":"2030-05-01","permalink_url":"https://app.asana.com/1/42/task/88","notes":"private"}),
            "Dev · Due 2030-05-01",
            "https://app.asana.com/1/42/task/88",
        ),
        (
            "clickup",
            "tasks",
            json!({"name":"Review","status":{"status":"in progress"},"due_date":"1704067200000","id":"abc123","description":"private"}),
            "in progress · Due 2024-01-01 00:00 UTC",
            "https://app.clickup.com/t/abc123",
        ),
        (
            "todoist",
            "results",
            json!({"content":"Review","priority":4,"due":{"date":"2030-05-01T09:00:00"},"id":"6Xabc","description":"private"}),
            "P1 · Due 2030-05-01",
            "https://app.todoist.com/app/task/6Xabc",
        ),
    ] {
        let mut options = sample();
        let response = json!({(path): vec![task.clone();101]});
        let result = rows(id, &response, &options).unwrap();
        assert_eq!(result.len(), 50);
        let first = &result[0];
        assert_eq!(first.title, "Review");
        assert_eq!(first.detail, detail);
        assert_eq!(first.url, url);
        assert!(first.body.is_empty());
        options.fields = [false, false, true];
        assert!(rows(id, &response, &options).unwrap()[0].detail.is_empty());
        options.fields = [true, true, false];
        assert!(rows(id, &response, &options).unwrap()[0].url.is_empty());
        assert!(rows(id, &json!({(path):[{}]}), &options).is_err());
        assert!(rows(id, &json!({"error":"denied"}), &options).is_err());
        let mut bad = task;
        bad["permalink_url"] = json!("https://app.asana.com.evil.example/task/1");
        bad["id"] = json!("../other");
        assert!(task_link(id, &bad).is_empty());
    }
    for (id, response) in [
        ("asana", json!({"data":[{"completed":true}]})),
        ("clickup", json!({"tasks":[{"status":{"type":"closed"}}]})),
        ("todoist", json!({"results":[{"checked":true}]})),
    ] {
        assert!(rows(id, &response, &sample()).unwrap().is_empty());
    }
}
