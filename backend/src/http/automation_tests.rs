use super::*;
use axum::body::{to_bytes, Body};
use serde_json::{json, Value};
use std::{collections::BTreeMap, time::Instant};

#[tokio::test]
#[ignore = "isolated ClickHouse and synthetic MCP data"]
async fn automation_lifecycle() {
    let store = Store::new_calendar_fixture().await;
    let api = Api {
        store: store.clone(),
        snapshots: Arc::default(),
        writer: Arc::default(),
        ai: Default::default(),
        calendar: crate::sync::Service::start(store.clone()),
        github: crate::sync::github::Service::start(store.clone()),
        apps: crate::sync::apps::Service::start(store.clone()),
        outbound: crate::sync::outbound::Service::start(store.clone()),
    };
    let mut timings = BTreeMap::new();
    let mut version = 0;
    macro_rules! call {
        ($method:literal,$path:expr,$body:expr,$status:literal) => {{
            let req = Request::builder()
                .method($method)
                .uri(format!(
                    "/api/v1/workspaces/personal/ai-sync/automations{}",
                    $path
                ))
                .header(header::HOST, "127.0.0.1:5188")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::IF_MATCH, "\"0\"")
                .header("X-Sync-Version", version.to_string())
                .body(Body::from($body.to_string()))
                .unwrap();
            let start = Instant::now();
            let response = handle(State(api.clone()), req).await;
            let status = response.status().as_u16();
            let body: Value =
                serde_json::from_slice(&to_bytes(response.into_body(), 500000).await.unwrap())
                    .unwrap();
            timings
                .entry(($method, $status))
                .or_insert_with(Vec::new)
                .push(start.elapsed().as_micros());
            assert_eq!(status, $status, "{body}");
            assert!(!body.to_string().contains("secret-key"));
            body
        }};
    }
    let source = json!({"paused":false,"options":{"fields":[true,true,false]},"key":"secret-key","rows":[{"title":"Review release","url":"","detail":"PR","body":"Pending decision"}]});
    store
        .commit_stream(
            "apps/slack",
            0,
            &source,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    let data = call!("GET", "", "", 200);
    assert_eq!(data["rules"], json!([]));
    let mut config = json!({"name":"Morning review","agent":"codex","frequency":"weekdays","weekday":0,"time":"08:00","enabled":false,"briefing":true,"calendarDetails":false,"instructions":"Find blockers","sources":data["available"]});
    for (key, bad) in [
        ("agent", json!("other")),
        ("gmailText", json!(true)),
        ("time", json!("27:78")),
        ("frequency", json!("meeting")),
        ("sources", json!([])),
        ("calendarDetails", json!(true)),
    ] {
        let mut invalid = config.clone();
        invalid[key] = bad;
        call!("POST", "", invalid, 422);
    }
    for i in 0..12 {
        config["enabled"] = false.into();
        let id = call!("POST", "", config, 201)["id"]
            .as_str()
            .unwrap()
            .to_string();
        let path = format!("/{id}");
        call!("DELETE", &path, "", 412);
        version += 1;
        api.ai.tick(&store, i64::from(i32::MAX)).await.unwrap();
        assert_eq!(call!("GET", "", "", 200)["rules"][0]["last"], Value::Null);
        config["enabled"] = true.into();
        call!("PUT", &path, config, 200);
        version += 1;
        let next = call!("GET", "", "", 200)["rules"][0]["next"]
            .as_i64()
            .unwrap();
        if i == 0 {
            api.ai.tick(&store, next).await.unwrap();
        } else {
            call!("POST", format!("{path}/runs"), "", 202);
        }
        let mut state = Value::Null;
        for _ in 0..50 {
            state = call!("GET", "", "", 200);
            if state["active"].is_null() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        version += 2;
        assert_eq!(state["version"], version);
        assert_eq!(state["rules"][0]["last"]["items"][0]["kind"], "Action");
        assert_eq!(state["pending"], 0);
        if i == 0 {
            assert!(state["rules"][0]["next"].as_i64().unwrap() > next);
            api.ai.tick(&store, next).await.unwrap();
            assert_eq!(call!("GET", "", "", 200)["version"], version);
        }
        call!("DELETE", &path, "", 200);
        version += 1;
    }
    let now = chrono::Utc::now();
    let event = json!({"visibility":"default","title":"Delivery review","start":(now+chrono::Duration::minutes(25)).to_rfc3339(),"details":{"description":"Discuss delivery risks."}});
    store
        .commit_stream(
            "google-calendar/secret-key/test",
            0,
            &json!({"cursor":"demo","last_full":0,"last_success":0}),
            &Default::default(),
            &BTreeMap::from([("event".to_owned(), event.to_string())]),
        )
        .await
        .unwrap();
    store
        .commit_stream(
            "google-calendar",
            0,
            &json!({"account":"secret-key","selected":["test"],"paused":false}),
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    let data = call!("GET", "", "", 200);
    let calendar = data["available"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == "googlecalendar")
        .unwrap();
    config["sources"] = json!([calendar]);
    config["calendarDetails"] = true.into();
    config["briefing"] = false.into();
    config["frequency"] = "meeting".into();
    call!("POST", "", config, 201);
    version += 1;
    api.ai.tick(&store, now.timestamp()).await.unwrap();
    for _ in 0..50 {
        if call!("GET", "", "", 200)["active"].is_null() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    version += 2;
    let state = api.ai.read(&store).await.unwrap();
    assert_eq!(state["pending"][0]["kind"], "Preparation");
    assert_eq!(state["history"][0]["automation"], "Morning review");
    api.ai.tick(&store, now.timestamp() + 30).await.unwrap();
    assert_eq!(call!("GET", "", "", 200)["version"], version);
    store
        .commit_stream(
            "google-calendar",
            1,
            &json!({"paused":true}),
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    api.ai.tick(&store, now.timestamp() + 60).await.unwrap();
    assert_eq!(
        call!("GET", "", "", 200)["rules"][0]["config"]["enabled"],
        false
    );
    assert_eq!(store.read(Space::Personal).await.unwrap().revision, 0);
    store.drop_calendar_fixture().await;
    for (op, mut times) in timings {
        times.sort_unstable();
        let n = times.len();
        eprintln!(
            "Automation {op:?} n={n} p50/p95/max us {}/{}/{} misses={}",
            times[n / 2],
            times[(n * 95).div_ceil(100) - 1],
            times[n - 1],
            times.iter().filter(|t| **t >= 200000).count()
        );
        assert!(times[n - 1] < 200000);
    }
}
