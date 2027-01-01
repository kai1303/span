use super::*;
use axum::body::{to_bytes, Body};
use serde_json::{json, Value};
use std::{collections::BTreeMap, time::Instant};

struct Lifecycle {
    api: Api,
    timings: BTreeMap<(&'static str, String, u16), Vec<u128>>,
    version: u64,
    revision: u64,
}

impl Lifecycle {
    async fn call(
        &mut self,
        method: &'static str,
        path: &str,
        payload: impl ToString,
        expected: u16,
    ) -> Value {
        let payload = payload.to_string();
        let dismiss = path.starts_with("/knowledge/claims/")
            && payload == json!({"approve":false}).to_string();
        let mut req = Request::builder()
            .method(method)
            .uri(format!("/api/v1/workspaces/personal/ai-sync{path}"))
            .header(header::HOST, "127.0.0.1:5188")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::IF_MATCH, format!("\"{}\"", self.revision))
            .header("X-Sync-Version", self.version.to_string())
            .body(Body::from(payload))
            .unwrap();
        if dismiss {
            req.headers_mut().insert(
                "X-Span-Action",
                "Conflicts/0123456789abcdef0123456789abcdef"
                    .parse()
                    .unwrap(),
            );
        }
        let start = Instant::now();
        let response = Box::pin(handle(State(self.api.clone()), req)).await;
        let status = response.status().as_u16();
        let body: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 500000).await.unwrap()).unwrap();
        self.timings
            .entry((
                method,
                if path.starts_with("/knowledge/ontology/") {
                    "ontology".to_owned()
                } else if method == "PATCH" {
                    "claim".to_owned()
                } else {
                    path.to_string()
                },
                expected,
            ))
            .or_default()
            .push(start.elapsed().as_micros());
        assert_eq!(status, expected, "{body}");
        assert!(!body.to_string().contains("secret-key"));
        assert!(!body.to_string().contains("private-text"));
        body
    }

    async fn idle(&mut self) -> Value {
        let mut state = Value::Null;
        for _ in 0..100 {
            state = self.call("GET", "", "", 200).await;
            if state["stage"] == "" {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert_eq!(state["stage"], "");
        assert_eq!(state["error"], Value::Null);
        state
    }
}

fn claim_path(c: &Value) -> String {
    format!("/knowledge/claims/{}", c["id"].as_str().unwrap())
}

#[tokio::test]
#[ignore = "isolated ClickHouse with synthetic MCP inputs and agent responses"]
async fn knowledge_lifecycle() {
    let store = Store::new_calendar_fixture().await;
    let mut client = Lifecycle {
        api: services(store.clone()),
        timings: BTreeMap::new(),
        version: 0,
        revision: 1,
    };
    // Poll each phase separately so their debug stack frames never overlap.
    Box::pin(knowledge_lifecycle_cases(&store, &mut client)).await;
    Box::pin(page_lifecycle_cases(&store, &mut client)).await;
    store.drop_calendar_fixture().await;
    for (op, mut t) in client.timings {
        t.sort_unstable();
        let n = t.len();
        eprintln!(
            "Knowledge {op:?} n={n} p50/p95/max us {}/{}/{} misses={}",
            t[n / 2],
            t[(n * 95).div_ceil(100) - 1],
            t[n - 1],
            t.iter().filter(|x| **x >= 200000).count()
        );
        assert!(t[n - 1] < 200000);
    }
}

async fn knowledge_lifecycle_cases(store: &Store, client: &mut Lifecycle) {
    macro_rules! call {
        ($method:literal,$path:expr,$body:expr,$status:literal) => {{
            Box::pin(client.call($method, $path, &$body, $status)).await
        }};
    }
    let quote = "Payment migration depends on Ledger.";
    let data = crate::model::Workspace {
        items: vec![
            json!({"id":"doc","title":"Plan","kind":"document","body":quote}),
            json!({"id":"m","title":"Payment migration","kind":"project"}),
            json!({"id":"ledger","title":"Ledger","kind":"service"}),
            json!({"id":"private","title":"Feedback","kind":"growth"}),
            json!({"id":"hidden","title":"Private","kind":"document","sourceId":"private","body":"private-text"}),
        ],
        ..Default::default()
    };
    store
        .append(Space::Personal, &Default::default(), &data)
        .await
        .unwrap();
    let mut app = json!({"key":"secret-key","paused":false,"options":{"fields":[true,true,false]},"rows":[{"title":"Sync","body":quote,"url":"","detail":"Public"}]});
    for name in ["apps/googlemeet", "apps/slack"] {
        store
            .commit_stream(name, 0, &app, &Default::default(), &Default::default())
            .await
            .unwrap();
    }
    let state = call!("GET", "", "", 200);
    let sources = &state["knowledge"]["available"];
    assert_eq!(sources.as_array().unwrap().len(), 2);
    let plan = json!({"schedule":true,"selection":{"agent":"codex","sources":sources,"documents":["doc"]}});
    let mut hidden = plan.clone();
    hidden["selection"]["documents"] = json!(["hidden"]);
    call!("POST", "/knowledge/runs", hidden, 422);
    let mut stale = plan.clone();
    stale["selection"]["sources"][0]["binding"] = json!("old");
    call!("POST", "/knowledge/runs", stale, 422);
    call!("POST", "/knowledge/runs", plan, 202);
    let state = client.idle().await;
    assert_eq!(state["knowledge"]["last"]["added"], 3, "{state}");
    assert_eq!(state["pending"], json!([]));
    assert_eq!(call!("GET", "/knowledge", "", 200), json!([]));
    let claims = state["knowledge"]["claims"].as_array().unwrap();
    let yes = json!({"approve":true});
    call!("PATCH", &claim_path(&claims[0]), yes, 412);
    client.version = state["version"].as_u64().unwrap();
    for claim in claims {
        call!("PATCH", &claim_path(claim), yes, 200);
        client.version += 1;
    }
    for _ in 0..10 {
        let links = call!("GET", "/knowledge", "", 200);
        assert_eq!(links.as_array().unwrap().len(), 3);
        assert!(links
            .as_array()
            .unwrap()
            .iter()
            .all(|c| c["subjectId"] == "m" && c["objectId"] == "ledger"));
    }
    let due = state["knowledge"]["next"].as_i64().unwrap();
    client.api.ai.tick(store, due).await.unwrap();
    let state = client.idle().await;
    assert_eq!(state["knowledge"]["last"]["processed"], 0);
    assert_eq!(state["version"], client.version + 2);
    client.version += 2;
    call!("DELETE", "/knowledge/schedule", "", 200);
    client.version += 1;
    assert!(call!("GET", "", "", 200)["knowledge"]["next"].is_null());
    let snapshot = store.read(Space::Personal).await.unwrap();
    assert_eq!(snapshot.revision, 1);
    let mut changed = snapshot.data.clone();
    changed.items.iter_mut().find(|r| r["id"] == "doc").unwrap()["body"] =
        json!("No dependencies.");
    client.revision = store
        .append(Space::Personal, &snapshot, &changed)
        .await
        .unwrap();
    assert_eq!(
        call!("GET", "/knowledge", "", 200)
            .as_array()
            .unwrap()
            .len(),
        2
    );
    app["paused"] = true.into();
    store
        .commit_stream(
            "apps/slack",
            1,
            &app,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    let remaining = call!("GET", "/knowledge", "", 200);
    assert_eq!(remaining.as_array().unwrap().len(), 1);
    assert_eq!(remaining[0]["app"], "googlemeet");
    for i in 0usize..10 {
        call!(
            "PATCH",
            &claim_path(&remaining[0]),
            json!({"approve":false}),
            200
        );
        assert_eq!(call!("GET", "/knowledge", "", 200), json!([]));
        client.version += 1;
        let action = call!("GET", "", "", 200)["knowledge"]["actions"][i].clone();
        assert_eq!(action["record"], remaining[0]["id"]);
        assert!(action.get("quote").is_none());
        assert_eq!(action["before"], "Approved");
        let restore = json!({"id":action["id"]});
        call!("POST", "/knowledge/restorations", restore, 200);
        client.version += 1;
        assert_eq!(call!("GET", "/knowledge", "", 200), remaining);
        call!("POST", "/knowledge/restorations", restore, 409);
    }
    call!(
        "PATCH",
        &claim_path(&remaining[0]),
        json!({"approve":false}),
        200
    );
    client.version += 1;
    let plan =
        json!({"schedule":true,"selection":{"agent":"codex","sources":[],"documents":["doc"]}});
    for _ in 0..10 {
        call!("POST", "/knowledge/runs", plan, 202);
        let state = client.idle().await;
        client.version = state["version"].as_u64().unwrap();
        call!("DELETE", "/knowledge/schedule", "", 200);
        client.version += 1;
    }
    let expired = call!("GET", "", "", 200)["knowledge"]["actions"][10].clone();
    assert!(expired["record"].is_null() && expired["label"].is_null());
    call!(
        "POST",
        "/knowledge/restorations",
        json!({"id":expired["id"]}),
        409
    );
    let snapshot = store.read(Space::Personal).await.unwrap();
    let mut changed = snapshot.data.clone();
    changed.items.iter_mut().find(|r| r["id"] == "doc").unwrap()["body"] =
        json!("Platform Team stewards Ledger.");
    client.revision = store
        .append(Space::Personal, &snapshot, &changed)
        .await
        .unwrap();
    call!("POST", "/knowledge/runs", plan, 202);
    let state = client.idle().await;
    let draft = &state["knowledge"]["ontology"][0];
    assert_eq!(draft["status"], "pending", "{state}");
    assert_eq!(state["knowledge"]["claims"], json!([]));
    let definition = format!("/knowledge/ontology/{}", draft["id"].as_str().unwrap());
    let link = claim_path(&draft["examples"][0]);
    let certify = json!({"status":"certified","description":"Provides ongoing maintenance","aliases":["looks after"]});
    call!("PATCH", &definition, certify, 412);
    client.version = state["version"].as_u64().unwrap();
    call!("PATCH", &link, yes, 422);
    call!(
        "PATCH",
        &definition,
        json!({"status":"certified","description":"test","aliases":["depends on"]}),
        422
    );
    for i in 0..5 {
        call!("PATCH", &definition, certify, 200);
        client.version += 1;
        assert_eq!(call!("GET", "/knowledge", "", 200), json!([]));
        call!("PATCH", &link, yes, 200);
        client.version += 1;
        let active = call!("GET", "/knowledge", "", 200);
        assert_eq!(active[0]["pattern"]["verb"], "stewards");
        assert_eq!(active[0]["definition"]["version"], i * 2 + 1);
        assert_eq!(active[0]["objectId"], "ledger");
        assert!(active[0]["subjectId"].is_null());
        call!("PATCH", &definition, json!({"status":"dismissed"}), 200);
        client.version += 1;
        assert_eq!(call!("GET", "/knowledge", "", 200), json!([]));
    }
    let mut rerun = plan.clone();
    rerun["rediscover"] = json!(true);
    call!("POST", "/knowledge/runs", rerun, 202);
    let state = client.idle().await;
    client.version = state["version"].as_u64().unwrap();
    assert_eq!(state["knowledge"]["last"]["processed"], 1);
    assert_eq!(
        state["knowledge"]["ontology"][0]["history"]
            .as_array()
            .unwrap()
            .len(),
        10
    );
    assert_eq!(state["knowledge"]["claims"], json!([]));
    let snapshot = store.read(Space::Personal).await.unwrap();
    let mut changed = snapshot.data.clone();
    changed.items.iter_mut().find(|r| r["id"] == "doc").unwrap()["body"] =
        json!("Source replaced.");
    client.revision = store
        .append(Space::Personal, &snapshot, &changed)
        .await
        .unwrap();
    call!("PATCH", &definition, certify, 422);
    assert_eq!(
        call!("GET", "", "", 200)["knowledge"]["ontology"][0]["examples"],
        json!([])
    );
    // One scheduled run, two providers. No review requests in the automatic path.
    let quote = "Payment migration integrates with Ledger.";
    app["paused"] = false.into();
    app["rows"][0]["body"] = json!(quote);
    store
        .commit_stream(
            "apps/googlemeet",
            1,
            &app,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    let snapshot = store.read(Space::Personal).await.unwrap();
    let mut changed = snapshot.data.clone();
    changed.items.iter_mut().find(|r| r["id"] == "doc").unwrap()["body"] = json!(quote);
    changed
        .items
        .push(json!({"id":"long","title":"Backlog","kind":"document","body":"x".repeat(18000)}));
    client.revision = store
        .append(Space::Personal, &snapshot, &changed)
        .await
        .unwrap();
    let available = call!("GET", "", "", 200)["knowledge"]["available"].clone();
    let automatic = json!({"schedule":true,"automatic":true,"selection":{"agent":"codex","documents":["doc","long"],"sources":available}});
    call!("POST", "/knowledge/runs", automatic, 202);
    let state = client.idle().await;
    assert_eq!(state["knowledge"]["last"]["remaining"], true, "{state}");
    let due = state["knowledge"]["next"].as_i64().unwrap();
    assert!(due - state["knowledge"]["last"]["at"].as_i64().unwrap() <= 60);
    client.api.ai.tick(store, due).await.unwrap();
    let state = client.idle().await;
    client.version = state["version"].as_u64().unwrap();
    assert_eq!(state["knowledge"]["last"]["remaining"], false);
    let active = call!("GET", "/knowledge", "", 200);
    for _ in 0..10 {
        assert_eq!(call!("GET", "/knowledge/timeline", "", 200), active);
    }
    assert_eq!(active.as_array().unwrap().len(), 2, "{state}");
    assert!(active
        .as_array()
        .unwrap()
        .iter()
        .all(|c| c["automatic"] == true
            && c["definition"]["automatic"] == true
            && c["objectId"] == "ledger"
            && c["subjectId"] == "m"));
    let snapshot = store.read(Space::Personal).await.unwrap();
    assert_eq!(client.revision, snapshot.revision);
    let mut changed = snapshot.data.clone();
    changed.items.iter_mut().find(|r| r["id"] == "doc").unwrap()["body"] = json!("Changed.");
    client.revision = store
        .append(Space::Personal, &snapshot, &changed)
        .await
        .unwrap();
    assert_eq!(call!("GET", "/knowledge", "", 200), json!([]));
}

async fn page_lifecycle_cases(store: &Store, client: &mut Lifecycle) {
    // Page imports are independent of the existing scheduled document selection.
    use crate::sync::apps::page_fixture;
    let yes = json!({"approve":true});
    let empty = Default::default();
    for id in ["notion", "confluence"] {
        let mut app = page_fixture(id);
        let mut unsafe_row = app["rows"][0].clone();
        unsafe_row["url"] =
            json!("https://other.atlassian.net/wiki/pages/viewpage.action?pageId=7");
        unsafe_row["title"] = json!("private-text");
        app["rows"].as_array_mut().unwrap().push(unsafe_row);
        store
            .commit_stream(&format!("apps/{id}"), 0, &app, &empty, &empty)
            .await
            .unwrap();
    }
    let state = client.call("GET", "", "", 200).await;
    let knowledge = &state["knowledge"];
    assert_eq!(
        knowledge["selection"]["sources"].as_array().unwrap().len(),
        1
    );
    let pages = knowledge["available"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| matches!(s["id"].as_str(), Some("notion" | "confluence")))
        .collect::<Vec<_>>();
    assert_eq!(pages.len(), 2);
    let plan =
        json!({"schedule":false,"selection":{"agent":"codex","documents":[],"sources":pages}});
    let mut invalid = plan.clone();
    invalid["selection"]["sources"] = json!([pages[0], pages[0]]);
    client.call("POST", "/knowledge/runs", &invalid, 422).await;
    invalid["selection"]["sources"] = json!([pages[0]]);
    invalid["selection"]["sources"][0]["scope"] = json!("different space");
    client.call("POST", "/knowledge/runs", &invalid, 422).await;
    client.call("POST", "/knowledge/runs", &plan, 202).await;
    let state = client.idle().await;
    client.version = state["version"].as_u64().unwrap();
    assert_eq!(state["knowledge"]["last"]["processed"], 2);
    let claims = state["knowledge"]["claims"].as_array().unwrap();
    assert_eq!(claims.len(), 2);
    assert_eq!(client.call("GET", "/knowledge", "", 200).await, json!([]));
    for claim in claims {
        let id = claim["app"].as_str().unwrap();
        assert_eq!(claim["approved"], false);
        assert_eq!(claim["title"], "Delivery spec");
        assert_eq!(claim["quote"], "Payment migration depends on Ledger.");
        assert_eq!(claim["url"], page_fixture(id)["rows"][0]["url"]);
        client.call("PATCH", &claim_path(claim), &yes, 200).await;
        client.version += 1;
    }
    let approved = client.call("GET", "/knowledge", "", 200).await;
    assert_eq!(approved.as_array().unwrap().len(), 2);
    assert_eq!(approved[0]["subjectId"], "m");
    assert_eq!(approved[0]["objectId"], "ledger");
    let dismissed = claims.iter().find(|c| c["app"] == "notion").unwrap();
    client
        .call(
            "PATCH",
            &claim_path(dismissed),
            json!({"approve":false}),
            200,
        )
        .await;
    client.version += 1;
    client.call("POST", "/knowledge/runs", &plan, 202).await;
    let state = client.idle().await;
    client.version = state["version"].as_u64().unwrap();
    assert_eq!(state["knowledge"]["last"]["processed"], 0);
    assert_eq!(state["knowledge"]["claims"].as_array().unwrap().len(), 1);
    let remaining = client.call("GET", "/knowledge", "", 200).await;
    assert_eq!(remaining[0]["app"], "confluence");
    // A retained snapshot must not keep a claim visible after access is lost.
    for (i, (pointer, value)) in [
        ("/error", json!("Access denied")),
        ("/rows/0/body", json!("No dependencies.")),
        ("/rows", json!([])),
        ("/options/fields/1", json!(false)),
        ("/options/fields/2", json!(false)),
        ("/options/project", json!("43")),
        ("/key", json!("another-account")),
        ("/paused", json!(true)),
        ("/options", Value::Null),
    ]
    .into_iter()
    .enumerate()
    {
        let mut changed = page_fixture("confluence");
        *changed.pointer_mut(pointer).unwrap() = value;
        store
            .commit_stream("apps/confluence", i as u64 + 1, &changed, &empty, &empty)
            .await
            .unwrap();
        assert_eq!(client.call("GET", "/knowledge", "", 200).await, json!([]));
    }
    let mut disabled = page_fixture("notion");
    disabled["options"]["notionPageText"] = json!(false);
    store
        .commit_stream("apps/notion", 1, &disabled, &empty, &empty)
        .await
        .unwrap();
    let notion_only = json!({
        "schedule":false,"selection":{"agent":"codex","documents":[],"sources":[pages[0]]}
    });
    assert_eq!(pages[0]["id"], "notion");
    client
        .call("POST", "/knowledge/runs", &notion_only, 422)
        .await;
}

#[tokio::test]
#[ignore = "Brave with the built frontend, temporary ClickHouse, synthetic extraction and no external model"]
async fn knowledge_browser() {
    let store = Store::new_calendar_fixture().await;
    let quote = "Payment migration depends on Ledger.";
    let mut items = vec![];
    for (kind, id, title, body) in [
        ("document", "plan", "Delivery plan", quote),
        ("document", "checklist", "Migration checklist for the international billing service and downstream payment infrastructure", "Checklist"),
        ("project", "migration", "Payment migration", ""),
        ("service", "ledger", "Ledger", ""),
    ] {
        items.push(json!({"id":id,"kind":kind,"title":title,"body":body,"updated":1000,"team":false,"projectId":"","pinned":false,"status":"In Progress","start":"","target":""}));
    }
    store
        .append(
            Space::Personal,
            &Default::default(),
            &crate::model::Workspace {
                items,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    for (app, title, quote) in [
        (
            "slack",
            "Release",
            "The API rollout is blocked by security sign-off until Monday.",
        ),
        (
            "googlemeet",
            "Weekly sync",
            "Mina committed to documenting the rollback steps before Friday.",
        ),
    ] {
        let mut data = json!({"key":"synthetic","paused":false,"options":{"fields":[true,true,false],"targets":[]},"rows":[{"title":title,"body":quote,"url":"","detail":"engineering"}],"synced":123,"next":9999999999_i64,"error":null});
        if app == "slack" {
            data["rows"].as_array_mut().unwrap().push(json!({"title":"Ownership","body":"Platform Team stewards Ledger.","url":"","detail":"engineering"}));
        }
        store
            .commit_stream(
                &format!("apps/{app}"),
                0,
                &data,
                &Default::default(),
                &Default::default(),
            )
            .await
            .unwrap();
    }
    for id in ["notion", "confluence"] {
        let mut app = crate::sync::apps::page_fixture(id);
        app["next"] = json!(9999999999_i64);
        store
            .commit_stream(
                &format!("apps/{id}"),
                0,
                &app,
                &Default::default(),
                &Default::default(),
            )
            .await
            .unwrap();
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let api = services(store.clone());
    let monitor = crate::sync::infra::connection::Connection::disabled(
        store.clone(),
        api.snapshots.clone(),
        api.writer.clone(),
    );
    let app = Router::new()
        .fallback(handle)
        .with_state(api)
        .layer(axum::Extension(crate::factory::Factories::default()))
        .layer(axum::Extension(monitor));
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let result = tokio::process::Command::new("node")
        .current_dir(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .parent()
                .unwrap(),
        )
        .arg("tests/knowledge-browser.mjs")
        .arg(addr.to_string())
        .status()
        .await;
    server.abort();
    store.drop_calendar_fixture().await;
    assert!(result.unwrap().success());
}

#[tokio::test]
#[ignore = "isolated ClickHouse with deferred connections and synthetic documents"]
async fn knowledge_future_sources() {
    use crate::sync::ai::knowledge::Change;
    let store = Store::new_calendar_fixture().await;
    let api = services(store.clone());
    let plan = json!({"agent":"codex","sources":[],"documents":[],"allDocuments":true,"waiting":["slack","googlemeet"]});
    let run = |selection: Value, schedule: bool| {
        Change::Run(
            serde_json::from_value(
                json!({"selection":selection,"automatic":true,"schedule":schedule}),
            )
            .unwrap(),
        )
    };
    for (field, value) in [
        ("waiting", json!(["gmail"])),
        ("waiting", json!(["notion"])),
        ("waiting", json!(["confluence"])),
        ("waiting", json!(["slack", "slack"])),
        ("documents", json!(["doc"])),
    ] {
        let mut invalid = plan.clone();
        invalid[field] = value;
        assert!(api
            .ai
            .knowledge(&store, 0, run(invalid, true))
            .await
            .is_err());
    }
    assert!(api
        .ai
        .knowledge(&store, 0, run(plan.clone(), false))
        .await
        .is_err());
    api.ai.knowledge(&store, 0, run(plan, true)).await.unwrap();
    macro_rules! idle {
        () => {{
            let mut state = Value::Null;
            for _ in 0..120 {
                state = api.ai.read(&store).await.unwrap();
                if state["stage"] == "" {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            assert_eq!(state["stage"], "");
            state["knowledge"].take()
        }};
    }
    let mut k = idle!();
    assert_eq!(k["last"]["processed"], 0);
    assert_eq!(k["selection"]["waiting"].as_array().unwrap().len(), 2);
    let quote = "Payment migration depends on Ledger.";
    let mut data = crate::model::Workspace::default();
    data.items.extend([
        json!({"id":"g","kind":"growth"}),
        json!({"id":"d","kind":"document","sourceId":"g","title":"Hidden","body":"private-text"}),
    ]);
    for i in 0..24 {
        data.items
            .push(json!({"id":format!("doc{i}"),"title":"Note","kind":"document","body":quote}));
    }
    store
        .append(Space::Personal, &Default::default(), &data)
        .await
        .unwrap();
    let mut app = json!({"key":"first","paused":false,"options":{"fields":[true,true,false]},"rows":[{"title":"Sync","body":quote,"url":"","detail":"Public"}]});
    store
        .commit_stream(
            "apps/slack",
            0,
            &app,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    api.ai
        .tick(&store, k["next"].as_i64().unwrap())
        .await
        .unwrap();
    k = idle!();
    assert_eq!(k["selection"]["waiting"], json!(["googlemeet"]));
    assert_eq!(k["selection"]["sources"][0]["id"], "slack");
    let pinned = k["selection"]["sources"][0].clone();
    assert_eq!(k["last"]["processed"], 12);
    assert_eq!(k["last"]["remaining"], true);
    store
        .commit_stream(
            "apps/googlemeet",
            0,
            &app,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    for n in [12, 2, 0] {
        api.ai
            .tick(&store, k["next"].as_i64().unwrap())
            .await
            .unwrap();
        k = idle!();
        assert_eq!(k["last"]["processed"], n);
        assert_eq!(k["selection"]["sources"].as_array().unwrap().len(), 2);
        assert!(k["selection"]["waiting"].is_null());
        assert!(!k.to_string().contains("private-text"));
    }
    app["key"] = json!("changed");
    store
        .commit_stream(
            "apps/slack",
            1,
            &app,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    api.ai
        .tick(&store, k["next"].as_i64().unwrap())
        .await
        .unwrap();
    k = idle!();
    assert!(k["last"]["error"].is_string());
    assert!(k["next"].is_null());
    assert_eq!(k["selection"]["sources"][0], pinned);
    store.drop_calendar_fixture().await;
}

#[tokio::test]
#[ignore = "isolated ClickHouse and the built-in entity extractor"]
async fn knowledge_builtin_sources() {
    use crate::sync::ai::knowledge::Change;
    let store = Store::new_calendar_fixture().await;
    let api = services(store.clone());
    let quote = "Platform Team maintains Ledger Repository.";
    let mut app = json!({"key":"synthetic","paused":false,"options":{"fields":[true,true,false]},"rows":[{"title":"Sync","body":quote,"url":"","detail":"engineering"}]});
    for name in ["apps/googlemeet", "apps/slack"] {
        store
            .commit_stream(name, 0, &app, &Default::default(), &Default::default())
            .await
            .unwrap();
    }
    let mut data = crate::model::Workspace::default();
    data.items
        .push(json!({"id":"d","kind":"document","title":"Service catalog","body":quote}));
    store
        .append(Space::Personal, &Default::default(), &data)
        .await
        .unwrap();
    let state = api.ai.read(&store).await.unwrap();
    let plan = json!({"schedule":true,"automatic":true,"selection":{"agent":"codex","sources":state["knowledge"]["available"],"documents":["d"]}});
    api.ai
        .knowledge(
            &store,
            0,
            Change::Run(serde_json::from_value(plan).unwrap()),
        )
        .await
        .unwrap();
    for _ in 0..100 {
        if api.ai.read(&store).await.unwrap()["stage"] == "" {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    let links = api.ai.approved(&store).await.unwrap();
    assert_eq!(links.as_array().unwrap().len(), 3);
    for c in links.as_array().unwrap() {
        assert_eq!(c["automatic"], true);
        assert_eq!(c["definition"]["builtin"], "maintains");
        assert_eq!(c["pattern"]["to"], "repository");
    }
    // With the document gone, two providers remain. An edited meeting
    // removes corroboration immediately, even before the next scheduled pass.
    let snapshot = store.read(Space::Personal).await.unwrap();
    assert_eq!(snapshot.data.items.len(), 1);
    data.items.clear();
    store
        .append(Space::Personal, &snapshot, &data)
        .await
        .unwrap();
    assert_eq!(
        api.ai
            .approved(&store)
            .await
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        2
    );
    app["rows"][0]["body"] = json!("Revised");
    store
        .commit_stream(
            "apps/googlemeet",
            1,
            &app,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    assert_eq!(api.ai.approved(&store).await.unwrap(), json!([]));
    let state = api.ai.read(&store).await.unwrap();
    assert_eq!(state["knowledge"]["claims"][0]["approved"], false);

    // Repeat the scheduled worker against the real ledger. New dates and a
    // verified alias must affect both current answers and the approved timeline.
    for (name, v, subject) in [
        ("apps/slack", 1, "PayEdge"),
        ("apps/googlemeet", 2, "Billing API"),
    ] {
        app["rows"] = json!([
            {"title":"A","body":"From 2020-01-01, Platform Team is part of Operations.","url":"","detail":"one"},
            {"title":"B","body":"From 2021-01-01, Platform Team is part of Engineering.","url":"","detail":"two"},
            {"title":"C","body":"Billing API is also known as PayEdge.","url":"","detail":"three"},
            {"title":"D","body":format!("{subject} runs on Staging."),"url":"","detail":"four"}
        ]);
        store
            .commit_stream(name, v, &app, &Default::default(), &Default::default())
            .await
            .unwrap();
    }
    let plan = json!({"schedule":true,"automatic":true,"selection":{"agent":"codex","sources":state["knowledge"]["available"],"allDocuments":true,"documents":[]}});
    api.ai
        .knowledge(
            &store,
            state["version"].as_u64().unwrap(),
            Change::Run(serde_json::from_value(plan).unwrap()),
        )
        .await
        .unwrap();
    for _ in 0..100 {
        if api.ai.read(&store).await.unwrap()["stage"] == "" {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    let active = api.ai.approved(&store).await.unwrap();
    assert_eq!(active.as_array().unwrap().len(), 6);
    assert!(active
        .as_array()
        .unwrap()
        .iter()
        .any(|c| c["canonicalSubject"] == "Billing API" && c["subject"] == "PayEdge"));
    let all = api.ai.evidence(&store, true).await.unwrap();
    assert_eq!(all.as_array().unwrap().len(), 8);
    assert_eq!(
        all.as_array()
            .unwrap()
            .iter()
            .filter(|c| c["temporalStatus"] == "past" && c["validUntil"] == "2021-01-01")
            .count(),
        2
    );
    app["rows"][2]["body"] = json!("Revised");
    store
        .commit_stream(
            "apps/googlemeet",
            3,
            &app,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    assert_eq!(
        api.ai
            .approved(&store)
            .await
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        api.ai
            .evidence(&store, true)
            .await
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        4
    );
    store.drop_calendar_fixture().await;
}
