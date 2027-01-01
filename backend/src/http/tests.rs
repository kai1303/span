use super::*;
use axum::{
    body::{to_bytes, Body},
    http::HeaderMap,
};
use serde_json::Value;

#[test]
fn route_boundaries() {
    assert_eq!(Resource::parse("/activity").unwrap().allowed(), "GET");
    let base = "";
    let resource = Resource::parse(&format!("{base}/tasks/ab-c_1"))
        .map(|r| r.allowed())
        .unwrap();
    assert_eq!(resource, "GET, PUT, PATCH, DELETE");
    let activity = format!("{base}/tasks/ab-c_1/activity");
    assert_eq!(Resource::parse(&activity).unwrap().allowed(), "GET");
    for suffix in [
        "/activity/extra",
        "/tasks//activity",
        "/tasks/%2F/activity",
        "/tasks/a'/activity",
        "/tasks/a/activity/",
        "/tasks/a/activity/extra",
        "/imports/id/activity",
        &format!("/tasks/{}/activity", "a".repeat(101)),
        "/imports/id",
        "/issues",
        "/tasks/",
        "/tasks/a/b",
        "/tasks/%2F",
    ] {
        assert_eq!(
            Resource::parse(&format!("{base}{suffix}")).unwrap_err().0,
            404
        );
    }
}

#[test]
fn preview_origin_is_scoped_to_the_local_proxy() {
    let mut headers = HeaderMap::new();
    headers.insert(header::HOST, "127.0.0.1:5187".parse().unwrap());
    headers.insert(header::ORIGIN, "http://127.0.0.1:5280".parse().unwrap());
    request::authorize(&headers).unwrap();
    headers.insert(header::HOST, "127.0.0.1:5188".parse().unwrap());
    assert_eq!(request::authorize(&headers).unwrap_err().0, 403);
    headers.insert(header::HOST, "127.0.0.1:5187".parse().unwrap());
    headers.insert(header::ORIGIN, "http://127.0.0.1:5281".parse().unwrap());
    assert_eq!(request::authorize(&headers).unwrap_err().0, 403);
}

#[test]
fn only_local_requests() {
    let mut headers = HeaderMap::new();
    headers.insert(header::HOST, "localhost:5186".parse().unwrap());
    headers.insert(header::ORIGIN, "http://localhost:5186".parse().unwrap());
    request::authorize(&headers).unwrap();
    headers.insert(header::HOST, "127.0.0.1:5187".parse().unwrap());
    request::authorize(&headers).unwrap();
    headers.insert("sec-fetch-site", "cross-site".parse().unwrap());
    assert_eq!(request::authorize(&headers).unwrap_err().0, 403);
    headers.remove("sec-fetch-site");
    headers.insert(header::ORIGIN, "https://example.com".parse().unwrap());
    assert_eq!(request::authorize(&headers).unwrap_err().0, 403);
    headers.remove(header::ORIGIN);
    headers.insert(header::HOST, "localhost.example.com:5186".parse().unwrap());
    assert_eq!(request::authorize(&headers).unwrap_err().0, 403);
    assert_eq!(request::require_revision(&headers).unwrap_err().0, 428);
}

#[tokio::test]
async fn list_counts_before_pagination() {
    let rows = [
        json!({"id":"a","kind":"issue","title":"First match","team":true}),
        json!({"id":"b","kind":"project","title":"MATCH","team":true}),
        json!({"id":"c","kind":"issue","body":"match","team":true}),
    ];
    let uri = "/?q=MaTcH&team=true&offset=1&limit=1".parse().unwrap();
    let response = list::list(&uri, &rows, "issue").unwrap();
    let body = to_bytes(response.into_body(), 1024).await.unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({"total":2,"items":[rows[2]]})
    );
    for url in ["/?limit=0", "/?offset=-1", "/?limit=501", "/?unknown=x"] {
        assert_eq!(
            list::list(&url.parse().unwrap(), &rows, "issue")
                .unwrap_err()
                .0,
            400
        );
    }
}

#[tokio::test]
async fn rejects_invalid_payloads() {
    for (content, body, status) in [
        ("text/plain", "{}", 415),
        ("application/json", "[]", 400),
        ("application/json", "{", 400),
    ] {
        let request = Request::builder()
            .header(header::CONTENT_TYPE, content)
            .body(Body::from(body))
            .unwrap();
        assert_eq!(request::read_json(request).await.unwrap_err().0, status);
    }
}

#[tokio::test]
async fn storage_errors_keep_diagnostics_private() {
    let response = problem(
        Problem(503, "secret connection details".into()),
        "/api/v1/workspaces/example",
    );
    assert_eq!(response.status(), 503);
    assert_eq!(
        response.headers()[header::CONTENT_TYPE],
        "application/problem+json"
    );
    let body = to_bytes(response.into_body(), 1024).await.unwrap();
    let payload: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(payload["status"], 503);
    assert_eq!(payload["instance"], "/api/v1/workspaces/example");
    assert!(!payload.to_string().contains("secret"));
}

#[tokio::test]
#[ignore = "uses a temporary ClickHouse database"]
async fn meeting_details_survive_workspace_reload() {
    let store = Store::new_calendar_fixture().await;
    let api = Api {
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        ai: Default::default(),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::new(Mutex::new(())),
    };
    let mut revision = 0;
    let mut timings = [vec![], vec![], vec![]];
    for i in 0..20 {
        let mut meeting = json!({"title":"Release review","id":format!("meeting-{i}"),"kind":"meeting",
          "category":"Review","start":"2026-12-29","time":"10:15","minutes":45,"location":"Room 1",
          "joinUrl":"https://video.example.org/session","status":"Planned","target":"","people":[],
          "body":"## Agenda\n- [ ] Plan\n\n## Notes\nNext steps","projectId":"","pinned":false,"updated":0,"team":false});
        for (j, method) in ["POST", "PUT", "GET"].iter().enumerate() {
            let mut path = "/api/v1/workspaces/personal/meetings".to_owned();
            if j > 0 {
                path.push_str(&format!("/meeting-{i}"));
                meeting["location"] = json!("Room 2");
            }
            let body = if j == 2 {
                Body::empty()
            } else {
                Body::from(meeting.to_string())
            };
            let req = axum::http::Request::builder()
                .method(*method)
                .uri(path)
                .header(header::HOST, "127.0.0.1:5188")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::IF_MATCH, format!("\"{revision}\""))
                .body(body)
                .unwrap();
            let start = std::time::Instant::now();
            let response = handle(State(api.clone()), req).await;
            let status = response.status();
            let data: Value =
                serde_json::from_slice(&to_bytes(response.into_body(), 8192).await.unwrap())
                    .unwrap();
            timings[j].push(start.elapsed().as_micros());
            assert_eq!(status.as_u16(), if j == 0 { 201 } else { 200 }, "{data}");
            if j < 2 {
                revision += 1;
            }
            for key in ["title", "location", "joinUrl", "body", "minutes", "time"] {
                assert_eq!(data[key], meeting[key]);
            }
        }
    }
    let snapshot = store.read(Space::Personal).await.unwrap();
    store.drop_calendar_fixture().await;
    assert_eq!(snapshot.data.items.len(), 20);
    assert!(snapshot
        .data
        .items
        .iter()
        .all(|row| row["location"] == "Room 2"
            && row["joinUrl"] == "https://video.example.org/session"));
    for (method, mut times) in ["POST", "PUT", "GET"].into_iter().zip(timings) {
        times.sort_unstable();
        println!(
            "meeting {method} n=20 p50/p95/max us: {} {} {}, misses: {}",
            times[9],
            times[18],
            times[19],
            times.iter().filter(|&&t| t >= 200_000).count()
        );
    }
}

#[tokio::test]
#[ignore = "isolated ClickHouse, GitHub fixture"]
async fn github_lifecycle() {
    for (role, workspace) in [
        (crate::store::Role::Manager, "personal"),
        (crate::store::Role::Contributor, "ic"),
    ] {
        github_fixture(role, workspace).await;
    }
}

async fn github_fixture(role: crate::store::Role, workspace: &str) {
    let mut store = Store::new_calendar_fixture().await;
    store.role = role;
    let make = || Api {
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        ai: Default::default(),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::default(),
    };
    let mut api = make();
    let mut elapsed = std::collections::BTreeMap::new();
    let mut version = 0;
    macro_rules! call {
        ($method:literal,$path:literal,$body:expr,$status:literal) => {{
            let req = Request::builder()
                .method($method)
                .uri(format!(
                    "/api/v1/workspaces/{workspace}/integrations/github{}",
                    $path
                ))
                .header(header::HOST, "127.0.0.1:5188")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::IF_MATCH, "\"0\"")
                .header("x-connection-version", version.to_string())
                .body(Body::from($body.to_string()))
                .unwrap();
            let start = std::time::Instant::now();
            let res = handle(State(api.clone()), req).await;
            assert_eq!(res.status().as_u16(), $status);
            let body: Value =
                serde_json::from_slice(&to_bytes(res.into_body(), 16384).await.unwrap()).unwrap();
            elapsed
                .entry(concat!($method, " ", $path, " ", stringify!($status)))
                .or_insert_with(Vec::new)
                .push(start.elapsed().as_micros());
            body
        }};
    }
    macro_rules! ready {
        () => {{
            let mut current = call!("GET", "", json!({}), 200);
            for _ in 0..100 {
                if current["busy"] == false {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
                current = call!("GET", "", json!({}), 200);
            }
            assert_eq!(current["busy"], false);
            current
        }};
    }
    let setup = |repo: &str| json!({"account":"example","selection":{"repos":[repo],"delivery":true,"insights":true,"firstReview":true,"requests":true,"mergeTime":true}});
    call!("POST", "/runs", json!({}), 409);
    call!("PUT", "", setup("invalid"), 422);
    call!("PUT", "", setup("demo/tools"), 412);
    call!("GET", "?secret=no", json!({}), 400);
    for _ in 0..12 {
        assert_eq!(ready!()["connected"], false);
        call!("POST", "/authorizations", json!({}), 202);
        assert_eq!(ready!()["discovery"]["viewer"]["id"], "example");
        call!("PUT", "", setup("demo/missing"), 202);
        assert_eq!(ready!()["connected"], false);
        call!("PUT", "", setup("demo/tools"), 202);
        assert_eq!(ready!()["connected"], true);
        call!("DELETE", "", json!({}), 412);
        version += 1;
        api = make();
        assert_eq!(
            call!("GET", "/pull-requests", json!({}), 200)["samples"][0]["repo"],
            "demo/tools"
        );
        call!("PUT", "", setup("demo/missing"), 202);
        assert_eq!(ready!()["selection"]["repos"][0], "demo/tools");
        call!("PATCH", "", json!({"paused":true}), 200);
        version += 1;
        assert_eq!(ready!()["paused"], true);
        call!("POST", "/runs", json!({}), 202);
        assert_eq!(ready!()["paused"], true);
        version += 1;
        call!("PATCH", "", json!({"paused":false}), 200);
        version += 1;
        call!("DELETE", "", json!({}), 200);
        version += 1;
        api = make();
        assert_eq!(
            call!("GET", "/pull-requests", json!({}), 200)["samples"],
            json!([])
        );
    }
    store.drop_calendar_fixture().await;
    let mut misses = 0;
    for (operation, mut times) in elapsed {
        times.sort_unstable();
        let len = times.len();
        let late = times.iter().filter(|t| **t >= 200000).count();
        misses += late;
        eprintln!(
            "GitHub {operation} n={len} p50/p95/max us: {}/{}/{} misses={late}",
            times[len / 2],
            times[(len * 95).div_ceil(100) - 1],
            times[len - 1]
        );
    }
    assert_eq!(misses, 0);
}

#[tokio::test]
#[ignore = "uses isolated ClickHouse and provider fixtures"]
async fn apps_lifecycle() {
    let store = Store::new_calendar_fixture().await;
    let make = || Api {
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        ai: Default::default(),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::default(),
    };
    let mut api = make();
    let mut samples = std::collections::BTreeMap::new();
    let mut version = 0;
    macro_rules! call {
        ($method:literal,$path:expr,$body:expr,$code:literal) => {{
            let suffix = $path;
            let req = Request::builder()
                .method($method)
                .uri(format!(
                    "/api/v1/workspaces/personal/integrations/apps{suffix}"
                ))
                .header(header::HOST, "127.0.0.1:5188")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::IF_MATCH, "\"0\"")
                .header("x-connection-version", version.to_string())
                .body(Body::from($body.to_string()))
                .unwrap();
            let start = std::time::Instant::now();
            let res = handle(State(api.clone()), req).await;
            assert_eq!(res.status().as_u16(), $code);
            let bytes = to_bytes(res.into_body(), 100000).await.unwrap();
            let body: Value = serde_json::from_slice(&bytes).unwrap();
            assert!(!body.to_string().contains("never-store-this"));
            samples
                .entry((
                    if suffix.starts_with("/feeds/") {
                        "feed"
                    } else {
                        $method
                    },
                    $code,
                ))
                .or_insert_with(Vec::new)
                .push(start.elapsed().as_micros());
            body
        }};
    }
    macro_rules! ready {
        ($id:expr) => {{
            let mut result = call!("GET", "", json!({}), 200);
            for _ in 0..80 {
                if result[$id]["busy"] == false {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
                result = call!("GET", "", json!({}), 200)
            }
            assert_eq!(result[$id]["busy"], false);
            result[$id].clone()
        }};
    }
    call!("PUT", "/unknown", json!({}), 404);
    call!(
        "PUT",
        "/grafana",
        json!({"token":"demo","options":{"site":"https://127.0.0.1","targets":["Insights"],"fields":[true,true,true]}}),
        422
    );
    call!("POST", "/linear/runs", json!({}), 409);
    for (id, target, route) in [
        ("linear", "My tasks", "tasks"),
        ("asana", "Projects", "projects"),
        ("clickup", "My tasks", "tasks"),
        ("todoist", "My tasks", "tasks"),
        ("slack", "My tasks", "tasks"),
        ("jira", "Delivery", "roadmap"),
        ("gitlab", "Projects", "projects"),
        ("confluence", "Documents", "documents"),
        ("gmail", "My tasks", "tasks"),
        ("googlemeet", "Documents", "documents"),
        ("googledrive", "Projects", "projects"),
        ("notion", "Documents", "documents"),
        ("grafana", "Insights", "insights"),
        ("sentry", "Insights", "insights"),
        ("datadog", "Insights", "insights"),
        ("pagerduty", "Team", "team"),
    ] {
        let path = format!("/{id}");
        let feed = format!("/feeds/{route}");
        let mut options = json!({"targets":[target],"fields":[true,false,true]});
        if id == "slack" {
            options["slackHistory"] = json!({"channels":["D123"],"threads":[]});
            call!("PUT", &path, json!({"token":"demo","options":options}), 422);
            options.as_object_mut().unwrap().remove("slackHistory");
        }
        if matches!(id, "jira" | "confluence") {
            options["site"] = json!("https://demo.atlassian.net");
            options["project"] = json!("ENG");
            options["email"] = json!("test@example.com")
        }
        if matches!(id, "gitlab" | "confluence" | "asana" | "clickup") {
            call!("PUT", &path, json!({"token":"demo","options":options}), 422);
            options["project"] = json!("88");
        }
        if id == "grafana" {
            options["site"] = json!("https://demo.grafana.net")
        }
        if id == "sentry" {
            options["project"] = json!("demo")
        }
        if id == "gmail" {
            call!("PUT", &path, json!({"options":options}), 422);
            options["label"] = json!("Inbox");
        }
        let token = if id.starts_with("google") || id == "gmail" {
            ""
        } else {
            "never-store-this"
        };
        assert_eq!(ready!(id)["connected"], false);
        if !token.is_empty() {
            let bad = if id == "datadog" {
                json!({"apiKey":"bad","applicationKey":"bad-app","options":options})
            } else {
                json!({"token":"bad","options":options})
            };
            call!("PUT", &path, bad, 202);
            assert_eq!(ready!(id)["connected"], false);
        }
        let setup = if id == "datadog" {
            json!({"apiKey":token,"applicationKey":"never-store-this-app","options":options})
        } else {
            json!({"token":token,"options":options})
        };
        call!("PUT", &path, setup, 202);
        assert_eq!(ready!(id)["connected"], true);
        call!("DELETE", &path, json!({}), 412);
        version = 1;
        api = make();
        assert_eq!(
            call!("GET", &feed, json!({}), 200)[id]["rows"][0]["title"],
            "Sample"
        );
        let (_, head, _) = store.stream::<Value>(&format!("apps/{id}")).await.unwrap();
        assert!(!head.to_string().contains("never-store-this"));
        if !token.is_empty() {
            let bad = if id == "datadog" {
                json!({"apiKey":"bad","applicationKey":"bad-app","options":options})
            } else {
                json!({"token":"bad","options":options})
            };
            call!("PUT", &path, bad, 202);
            assert_eq!(ready!(id)["connected"], true);
            assert_eq!(
                call!("GET", &feed, json!({}), 200)[id]["rows"][0]["title"],
                "Sample"
            );
        }
        if id == "slack" {
            let history = json!({"targets":[],"fields":[false,false,false],"slackHistory":{"channels":["C123"],"threads":[]}});
            call!("PUT", &path, json!({"options":history}), 202);
            version += 1;
            let status = ready!(id);
            assert_eq!(status["historyCount"], 2);
            assert_eq!(status["count"], 0);
            assert!(!status.to_string().contains("Payment migration"));
            assert!(call!("GET", &feed, json!({}), 200)[id].is_null());
        }
        call!("PATCH", &path, json!({"paused":true}), 200);
        version += 1;
        call!("POST", format!("{path}/runs"), json!({}), 202);
        assert_eq!(ready!(id)["paused"], true);
        version += 1;
        call!("PATCH", &path, json!({"paused":false}), 200);
        version += 1;
        call!("DELETE", &path, json!({}), 202);
        assert_eq!(ready!(id)["connected"], false);
        assert!(call!("GET", &feed, json!({}), 200)[id].is_null());
        version = 0;
    }
    store.drop_calendar_fixture().await;
    for ((action, status), mut times) in samples {
        times.sort_unstable();
        let n = times.len();
        let misses = times.iter().filter(|t| **t >= 200000).count();
        eprintln!(
            "Apps {action} {status} n={n} p50/p95/max us: {}/{}/{} misses={misses}",
            times[n / 2],
            times[(n * 95).div_ceil(100) - 1],
            times[n - 1]
        );
        assert_eq!(misses, 0)
    }
}

#[tokio::test]
#[ignore = "uses isolated ClickHouse and synthetic delivery"]
async fn outbound_lifecycle() {
    let store = Store::new_calendar_fixture().await;
    let api = Api {
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        ai: Default::default(),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::default(),
    };
    for (stream, data) in [
        (
            "github/pull-requests",
            json!({"viewer":{"id":"u"},"selection":{"repos":["demo/tools"]},"paused":false}),
        ),
        (
            "apps/gmail",
            json!({"key":"never-store-this","options":{"email":"owner@example.org"},"paused":false}),
        ),
        (
            "apps/linear",
            json!({"key":"never-store-this","options":{},"paused":false}),
        ),
        (
            "apps/slack",
            json!({"key":"never-store-this","options":{},"paused":false}),
        ),
        (
            "apps/jira",
            json!({"key":"never-store-this","options":{"site":"https://demo.atlassian.net","email":"user@example.org","project":"ENG"},"paused":false}),
        ),
        (
            "apps/googlemeet",
            json!({"key":"never-store-this","options":{},"paused":false}),
        ),
        (
            "apps/googledrive",
            json!({"key":"never-store-this","options":{},"paused":false}),
        ),
        (
            "apps/notion",
            json!({"key":"never-store-this","options":{},"paused":false}),
        ),
        (
            "apps/grafana",
            json!({"key":"never-store-this","options":{"site":"https://demo.grafana.net"},"paused":false}),
        ),
        (
            "apps/pagerduty",
            json!({"key":"never-store-this","options":{},"paused":false}),
        ),
        (
            "google-calendar",
            json!({"account":"never-store-this","calendars":[{"id":"me@example.org","summary":"Primary","primary":true}],"selected":["me@example.org"],"paused":false,"blocked":false,"next":0,"history":[]}),
        ),
    ] {
        store
            .commit_stream(stream, 0, &data, &Default::default(), &Default::default())
            .await
            .unwrap();
    }
    let mut workspace = crate::model::Workspace::default();
    for i in 0..36 {
        workspace.items.push(json!({"id":format!("row-{i}"),"kind":match i%12{2|5=>"meeting",6|7|11=>"document",8=>"deployment",9=>"incident",_=>"issue"},"deployment":{"at":1780000000000i64},"incident":{"at":1780000000000i64},"title":"Review","start":"2026-12-30","time":"09:00","minutes":30,"body":"private","updated":1}));
    }
    workspace.items.push(json!({
        "id":"exit-mail", "kind":"person", "title":"Alex Kim", "body":"private", "updated":1,
        "systemAccess":[{"title":"Slack"}],
        "offboarding":{"lastDay":"2026-12-30","completed":"","removals":[]}
    }));
    store
        .append(Space::Personal, &Default::default(), &workspace)
        .await
        .unwrap();
    let mut samples = std::collections::BTreeMap::new();
    macro_rules! call {
        ($method:literal,$suffix:expr,$body:expr,$code:literal) => {{
            let suffix = $suffix;
            let req = Request::builder()
                .method($method)
                .uri(format!("/api/v1/workspaces/personal/outbound{suffix}"))
                .header(header::HOST, "127.0.0.1:5188")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::IF_MATCH, "\"1\"")
                .body(Body::from($body.to_string()))
                .unwrap();
            let start = std::time::Instant::now();
            let response = handle(State(api.clone()), req).await;
            let status = response.status().as_u16();
            let bytes = to_bytes(response.into_body(), 100000).await.unwrap();
            let value: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(status, $code, "{value}");
            assert!(!value.to_string().contains("never-store-this"));
            samples
                .entry((
                    if suffix.is_empty() {
                        "history"
                    } else {
                        $method
                    },
                    $code,
                ))
                .or_insert_with(Vec::new)
                .push(start.elapsed().as_micros());
            value
        }};
    }
    for i in 0..36 {
        let path = format!("/row-{i}");
        let (provider, target) = [
            ("github", "demo/tools"),
            ("linear", "ENG"),
            ("googlecalendar", "me@example.org"),
            ("slack", "C12345678"),
            ("jira", "https://demo.atlassian.net/ENG"),
            ("googlemeet", "Google Meet"),
            ("googledrive", "My Drive"),
            ("notion", "11111111-2222-4333-8444-555555555555"),
            ("grafana", "https://demo.grafana.net/d/release"),
            ("pagerduty", "Q123ABC"),
            ("gmail", "draft:owner@example.org:team@example.org"),
            ("gmail", "send:owner@example.org:team@example.org"),
        ][i % 12];
        let info = call!("GET", &path, "", 200);
        if matches!(i % 12, 2 | 5) {
            assert!(info["body"].is_null())
        }
        let mut input = json!({"provider":provider,"target":target,"version":info["version"],"preview":info["preview"],"overwrite":false});
        if i % 12 == 11 {
            input["preview"]["description"] = info["body"].clone();
            call!("POST", &path, input, 422);
            input["confirmSend"] = json!("team@example.org");
        }
        if matches!(i % 12, 6..=9) {
            let mut wrong = input.clone();
            wrong["provider"] = json!("linear");
            wrong["target"] = json!("ENG");
            call!("POST", &path, wrong, 422);
        }
        let mut invalid = input.clone();
        invalid["target"] = json!("bad");
        call!("POST", &path, invalid, 422);
        let mut changed = input.clone();
        changed["preview"]["title"] = json!("different");
        call!("POST", &path, changed, 412);
        let result = call!("POST", &path, input, 202);
        assert!(result["url"].is_null());
        let mut done = false;
        for _ in 0..70 {
            let history = call!("GET", "", "", 200);
            assert!(!history.to_string().contains("private"));
            if history["jobs"] == json!([]) {
                let recent = &history["history"][0];
                assert_eq!(recent["id"], result["id"]);
                assert_eq!(recent["phase"], "sent", "{recent}");
                call!("POST", &path, input, 412);
                let published = call!("GET", &path, "", 200);
                assert_eq!(published["jobs"][0]["unchanged"], true);
                input["version"] = history["version"].clone();
                call!("POST", &path, input, 409);
                done = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert!(done);
    }
    {
        let path = "/exit-mail";
        let info = call!("GET", path, "", 200);
        assert_eq!(info["departures"].as_array().unwrap().len(), 1);
        let mail = &info["departures"][0];
        assert_eq!(mail["departure"], "letter");
        let mut input = json!({
            "provider":"gmail","target":"send:owner@example.org:recipient@example.org",
            "version":info["version"],"preview":mail["preview"],"departure":mail["departure"],
            "overwrite":false,"confirmSend":"wrong@example.org"
        });
        call!("POST", path, input, 422);
        input["confirmSend"] = json!("recipient@example.org");
        for kind in [json!("removal"), json!({"system":0})] {
            let mut obsolete = input.clone();
            obsolete["departure"] = kind;
            call!("POST", path, obsolete, 422);
        }
        let result = call!("POST", path, input, 202);
        let mut delivered = false;
        for _ in 0..70 {
            let updated = call!("GET", path, "", 200);
            let job = &updated["jobs"][0];
            assert_eq!(job["id"], result["id"]);
            assert_eq!(job["departure"], mail["departure"]);
            if job["phase"] == "sent" {
                assert_eq!(updated["jobs"].as_array().unwrap().len(), 1);
                input["version"] = updated["version"].clone();
                call!("POST", path, input, 409);
                delivered = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert!(delivered);
    }
    store.drop_calendar_fixture().await;
    let mut misses = 0;
    for (op, mut times) in samples {
        times.sort_unstable();
        let n = times.len();
        let late = times.iter().filter(|t| **t >= 200000).count();
        misses += late;
        eprintln!(
            "Outbound {op:?} n={n} p50/p95/max us: {}/{}/{} misses={late}",
            times[n / 2],
            times[(n * 95).div_ceil(100) - 1],
            times[n - 1]
        );
    }
    assert_eq!(misses, 0);
}

#[tokio::test]
#[ignore = "isolated ClickHouse, in-process MCP with synthetic provider and model responses"]
async fn ai_sync_lifecycle() {
    let store = Store::new_calendar_fixture().await;
    let api = Api {
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::default(),
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        ai: Default::default(),
    };
    let mut timings = std::collections::BTreeMap::new();
    let mut version = 0;
    macro_rules! call {
        ($method:literal,$path:expr,$input:expr,$expected:literal) => {{
            let req = Request::builder()
                .method($method)
                .uri(format!("/api/v1/workspaces/personal/ai-sync{}", $path))
                .header(header::HOST, "127.0.0.1:5188")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::IF_MATCH, "\"0\"")
                .header("X-Sync-Version", version.to_string())
                .body(Body::from($input.to_string()))
                .unwrap();
            let start = std::time::Instant::now();
            let response = handle(State(api.clone()), req).await;
            let status = response.status().as_u16();
            let bytes = to_bytes(response.into_body(), 200000).await.unwrap();
            let data: Value = serde_json::from_slice(&bytes).unwrap();
            timings
                .entry(($method, $expected))
                .or_insert_with(Vec::new)
                .push(start.elapsed().as_micros());
            assert_eq!(status, $expected, "{data}");
            assert!(!data.to_string().contains("sensitive-fixture"));
            data
        }};
    }
    assert_eq!(call!("GET", "", "", 200)["available"], json!([]));
    call!(
        "POST",
        "/runs",
        json!({"sources":[],"version":0,"gmailText":true}),
        422
    );
    let event = json!({"visibility":"default","title":"Project review","start":"2099-01-01T12:00:00Z","end":"2099-01-01T13:00:00Z",
        "details":{"description":"Discuss delivery risks. sensitive-fixture","conference":"https://example.org/secret"}});
    let checkpoint = json!({"cursor":"test","last_full":0,"last_success":0});
    store
        .commit_stream(
            "google-calendar/sensitive-fixture/primary",
            0,
            &checkpoint,
            &Default::default(),
            &std::collections::BTreeMap::from([("event".to_owned(), event.to_string())]),
        )
        .await
        .unwrap();
    for i in 0u64..8 {
        for stream in [
            "apps/gmail",
            "apps/slack",
            "apps/linear",
            "apps/jira",
            "apps/gitlab",
            "apps/notion",
            "apps/confluence",
            "apps/googlemeet",
            "apps/googledrive",
            "apps/pagerduty",
            "apps/grafana",
            "apps/sentry",
            "apps/asana",
            "apps/clickup",
            "apps/todoist",
            "apps/datadog",
            "google-calendar",
            "github/pull-requests",
        ] {
            let data = json!({"options":{"fields":[true,true,false],"label":"Inbox","email":"owner@example.org"},
                "account":"sensitive-fixture","selected":["primary"],"key":"sensitive-fixture","viewer":{"id":"sensitive-fixture"},"selection":{"repos":["demo/team"]},"paused":false,
                "rows":[{"title":format!("Review {i}"),"detail":"metadata","body":"sensitive-fixture","url":"https://example.org/"}]});
            store
                .commit_stream(stream, i, &data, &Default::default(), &Default::default())
                .await
                .unwrap();
        }
        let status = call!("GET", "", "", 200);
        let mut sources = status["available"].as_array().unwrap().clone();
        assert_eq!(sources.len(), 18);
        if i == 0 {
            call!(
                "POST",
                "/runs",
                json!({"agent":"unknown","sources":sources,"version":version,"gmailText":false}),
                422
            );
            let mut invalid = sources.clone();
            invalid[0]["binding"] = json!("stale");
            call!(
                "POST",
                "/runs",
                json!({"sources":invalid,"version":version,"gmailText":true}),
                412
            );
            call!(
                "POST",
                "/runs",
                json!({"sources":[sources[1]],"version":version,"gmailText":false,"calendarDetails":true}),
                422
            );
            call!(
                "POST",
                "/runs",
                json!({"sources":[sources[1]],"version":version,"gmailText":true}),
                422
            );
            call!(
                "POST",
                "/runs",
                json!({"sources":[sources[1],sources[1]],"version":version,"gmailText":false}),
                412
            );
        }
        let agent = ["codex", "claude", "gemini", "opencode"][i as usize % 4];
        let calendar_only = matches!(i, 5 | 6);
        if calendar_only {
            sources.retain(|s| s["id"] == "googlecalendar");
        } else if i % 2 == 1 {
            sources.truncate(1)
        }
        for attempt in 0..2 {
            call!(
                "POST",
                "/runs",
                json!({"agent":agent,"sources":sources,"version":version,"gmailText":false,"calendarDetails":i%2==0}),
                202
            );
            let mut last = Value::Null;
            for _ in 0..50 {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                last = call!("GET", "", "", 200);
                if last["stage"] == "" {
                    break;
                }
            }
            assert!(last["error"].is_null(), "{last}");
            assert_eq!(last["history"][0]["records"], sources.len(), "{last}");
            assert_eq!(last["history"][0]["agent"], agent);
            assert_eq!(last["history"][0]["calendarDetails"], i % 2 == 0);
            assert_eq!(
                last["history"][0]["added"],
                if attempt == 0 && i != 5 { 1 } else { 0 }
            );
            version += 1;
            assert_eq!(last["version"], version);
            if attempt == 0 && i != 5 {
                if calendar_only {
                    assert_eq!(last["pending"][0]["kind"], "Preparation");
                    assert_eq!(last["pending"][0]["evidence"][0]["app"], "googlecalendar");
                }
                assert_eq!(last["pending"][0]["evidence"][0]["url"], "");
                let id = last["pending"][0]["id"].as_str().unwrap();
                call!("DELETE", format!("/suggestions/{id}"), "", 200);
                version += 1;
            } else {
                assert_eq!(last["pending"], json!([]))
            }
        }
    }
    assert_eq!(store.read(Space::Personal).await.unwrap().revision, 0);
    store.drop_calendar_fixture().await;
    let mut misses = 0;
    for (op, mut times) in timings {
        times.sort_unstable();
        let n = times.len();
        let late = times.iter().filter(|t| **t >= 200000).count();
        misses += late;
        eprintln!(
            "AI sync {op:?} n={n} p50/p95/max us: {}/{}/{} misses={late}",
            times[n / 2],
            times[(95 * n).div_ceil(100) - 1],
            times[n - 1]
        );
    }
    assert_eq!(misses, 0)
}

#[tokio::test]
#[ignore = "isolated ClickHouse, synthetic failed Review and missing checkout"]
async fn retry_review_reuses_testing_through_storage() {
    let store = Store::new_calendar_fixture().await;
    let api = Api {
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        ai: Default::default(),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::new(Mutex::new(())),
    };
    let factories = crate::factory::Factories::default();
    let repo = tempfile::tempdir().unwrap();
    // The retry can be accepted, but the background job must stop before
    // launching an agent. This path is intentionally absent.
    let row = json!({"id":"retry","task":"fixture","title":"Fixture","created":1,
    "path":repo.path().join("missing"),"stage":"failed","stoppedAt":"verifying",
    "error":"Worker stopped","check":"node","base":"base","tree":"candidate",
    "patch":"x".repeat(38000),"checks":"y".repeat(12000),"summary":"","branch":"",
    "events":[],"turns":[
      {"role":"testing","attempt":0,"started":1,"elapsedMs":2,"checked":true,"checkedTree":"candidate",
       "input":"Check","output":"Passed","activity":[]},
      {"role":"review","attempt":0,"started":4,"elapsedMs":5,"input":"Review","output":"Stopped","activity":[]}
    ]});
    let stream = "factory/local-v1";
    let mut times = vec![];
    let mut version = 0;
    for _ in 0..20 {
        store
            .commit_stream(
                stream,
                version,
                &json!({"repositories":[],"runs":[row]}),
                &Default::default(),
                &Default::default(),
            )
            .await
            .unwrap();
        version += 1;
        let path = "/runs/retry/review-retries";
        let request = Request::builder()
            .method("POST")
            .uri(format!("/api/v1/workspaces/personal/factory{path}"))
            .extension(factories.clone())
            .header(header::HOST, "127.0.0.1:5188")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::IF_MATCH, "\"0\"")
            .header("X-Factory-Version", version)
            .body(Body::from(
                json!({"tree":"candidate","attempt":0}).to_string(),
            ))
            .unwrap();
        let start = std::time::Instant::now();
        let response = handle(State(api.clone()), request).await;
        let status = response.status();
        let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
        times.push(start.elapsed().as_micros());
        let board: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(status, StatusCode::ACCEPTED, "{:?}", board["detail"]);
        let run = &board["runs"][0];
        assert_eq!(run["stage"], "verifying");
        assert_eq!(run["turns"].as_array().unwrap().len(), 3);
        assert_eq!(run["turns"][2]["role"], "review");
        assert_eq!(run["turns"][0]["checked"], true);
        version += 2;
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            loop {
                let (v, data, _) = store.stream::<Value>(stream).await.unwrap();
                if v == version {
                    assert_eq!(data["runs"][0]["stage"], "failed");
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
    }
    store.drop_calendar_fixture().await;
    times.sort();
    println!("POST review-retries microseconds {times:?}");
    assert!(times.iter().all(|t| *t < 200_000));
}

#[tokio::test]
#[ignore = "isolated ClickHouse Factory metrics read benchmark"]
async fn factory_metrics_check_timing_through_storage() {
    let store = Store::new_calendar_fixture().await;
    let api = Api {
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        ai: Default::default(),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::new(Mutex::new(())),
    };
    let turns = json!([{"role":"testing","attempt":0,"started":1,"elapsedMs":100,"input":"test","output":"passed","activity":[],
    "evidence":{"tree":"candidate","generation":1,"plan":[],"results":[
        {"id":"npm","status":"passed","tree":"candidate","generation":1,"elapsedMs":97,"retries":0,"detail":"private runner log","execution":{"setupMs":7,"dependenciesCached":true,"regression":false,"coveredBy":null}},
        {"id":"design","status":"passed","tree":"candidate","generation":1,"elapsedMs":0,"retries":0,"detail":"private runner log","execution":{"setupMs":0,"dependenciesCached":null,"regression":false,"coveredBy":"npm"}}
    ]}}]);
    let runs=(0..12).map(|i|json!({"id":format!("demo-{i}"),"task":"sample","title":"Synthetic","created":1,"path":"/tmp/fixture","stage":"review","check":"auto","base":"base","tree":"candidate","patch":"x".repeat(38000),"checks":"y".repeat(12000),"summary":"","branch":"","error":"","events":[],
        "turns":turns})).collect::<Vec<_>>();
    store
        .commit_stream(
            "factory/local-v1",
            0,
            &json!({"repositories":[],"runs":runs}),
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    let factories = crate::factory::Factories::default();
    let mut times = vec![];
    for _ in 0..20 {
        let request = Request::builder()
            .uri("/api/v1/workspaces/personal/factory/metrics")
            .extension(factories.clone())
            .header(header::HOST, "127.0.0.1:5188")
            .body(Body::empty())
            .unwrap();
        let start = std::time::Instant::now();
        let response = handle(State(api.clone()), request).await;
        let status = response.status();
        let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
        times.push(start.elapsed().as_micros());
        assert_eq!(status, StatusCode::OK);
        let data: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(data["sessions"].as_array().unwrap().len(), 12);
        assert_eq!(
            data["sessions"][0]["turns"][0]["checks"][1]["coveredBy"],
            "npm"
        );
        assert!(!data.to_string().contains("private runner log"));
    }
    store.drop_calendar_fixture().await;
    times.sort();
    println!("GET Factory metrics microseconds {times:?}");
    assert!(times.iter().all(|t| *t < 200000));
}

#[tokio::test]
#[ignore = "isolated ClickHouse reviewer settings and reload benchmark"]
async fn factory_reviewer_settings_through_storage() {
    let store = Store::new_calendar_fixture().await;
    let api = Api {
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        ai: Default::default(),
        outbound: crate::sync::outbound::Service::start(store.clone()),
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::new(Mutex::new(())),
    };

    let factories = crate::factory::Factories::default();
    let mut samples = [vec![], vec![]];
    let mut version = 0;
    for i in 0..20 {
        let (provider, model) = if i % 2 == 0 {
            ("claude", "opus")
        } else {
            ("codex", "gpt-5.6-luna")
        };
        let profile =
            json!({"provider":provider,"model":model,"instructions":"Check the public API."});
        for (slot, (method, path, body)) in [
            (
                "PUT",
                "/agents",
                Body::from(json!({"changes":{"review":profile},"factoryProfiles":{"workspace":if i%2==0 {"fast"} else {"quality"},"workers":{"fast":"local"},"models":{"fast":{"coding":{"model":"builder","effort":"medium"},"testing":{"model":"tester","effort":"low"}}},"customRepairs":2}}).to_string()),
            ),
            ("GET", "", Body::empty()),
        ]
        .into_iter()
        .enumerate()
        {
            let request = Request::builder()
                .method(method)
                .uri(format!("/api/v1/workspaces/personal/factory{path}"))
                .extension(factories.clone())
                .header(header::HOST, "127.0.0.1:5188")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::IF_MATCH, "\"0\"")
                .header("X-Factory-Version", version)
                .body(body)
                .unwrap();
            let start = std::time::Instant::now();
            let response = handle(State(api.clone()), request).await;
            let status = response.status();
            let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
            samples[slot].push(start.elapsed().as_micros());
            let board: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(status, StatusCode::OK, "{:?}", board["detail"]);
            assert_eq!(board["profiles"]["review"]["provider"], provider);
            assert_eq!(board["profiles"]["review"]["model"], model);
            assert_eq!(board["factoryProfiles"]["workspace"],if i%2==0 {"fast"} else {"quality"});
            assert_eq!(board["factoryProfiles"]["customRepairs"],2);
            assert_eq!(board["factoryProfiles"]["models"]["fast"]["testing"]["model"],"tester");
            version = board["version"].as_u64().unwrap();
        }
    }
    store.drop_calendar_fixture().await;
    for (mut times, method) in samples.into_iter().zip(["PUT agents", "GET factory"]) {
        times.sort();
        println!("{method} microseconds {times:?}");
        assert!(times.iter().all(|t| *t < 200_000));
    }
}
