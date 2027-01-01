use super::*;
use axum::body::{to_bytes, Body};
use serde_json::{json, Value};
use std::{collections::BTreeMap, time::Instant};

#[tokio::test]
#[ignore = "isolated ClickHouse and synthetic MCP data"]
async fn automation_lifecycle() {
    Box::pin(exercise_automation()).await;
}

async fn exercise_automation() {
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
    let mut version_reads = vec![];
    let mut approvals = [vec![], vec![]];
    async fn request(
        api: &Api,
        timings: &mut BTreeMap<(&'static str, u16), Vec<u128>>,
        version: u64,
        method: &'static str,
        path: &str,
        content: String,
        expected: u16,
    ) -> Value {
        let req = Request::builder()
            .method(method)
            .uri(format!(
                "/api/v1/workspaces/personal/ai-sync/automations{}",
                path
            ))
            .header(header::HOST, "127.0.0.1:5188")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::IF_MATCH, "\"0\"")
            .header("X-Sync-Version", version.to_string())
            .body(Body::from(content))
            .unwrap();
        let start = Instant::now();
        let response = Box::pin(handle(State(api.clone()), req)).await;
        let status = response.status().as_u16();
        let body: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 500000).await.unwrap()).unwrap();
        timings
            .entry((method, expected))
            .or_insert_with(Vec::new)
            .push(start.elapsed().as_micros());
        assert_eq!(status, expected, "{body}");
        assert!(!body.to_string().contains("secret-key"));
        body
    }
    macro_rules! call {
        ($method:literal,$path:expr,$body:expr,$status:literal) => {{
            Box::pin(request(
                &api,
                &mut timings,
                version,
                $method,
                &$path,
                $body.to_string(),
                $status,
            ))
            .await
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
    let profile = json!({"name":"Analyst","instructions":"Check delivery risk","agent":"claude"});
    let mut profile_times = [vec![], vec![], vec![], vec![]];
    let test = json!({"request":{"agent":"codex","question":"Check a change","quote":"Reference","spanMcp":true},"input":"sample","output":"review".repeat(400),"status":"Completed","error":""});
    let runs = (1..=10)
        .rev()
        .map(|n| {
            let mut run = test.clone();
            run["number"] = json!(n);
            run
        })
        .collect::<Vec<_>>();
    let scenario = json!({"name":"Release gate","input":"Check PR 42","expected":"review"});
    let mut studio = json!({"memory":"release notes","knowledge":"review policy","history":runs,"scenarios":[scenario]});
    studio["history"][0]["scenario"] = json!({"name":"Release gate","expected":"review"});
    studio["history"][0]["request"]["spanMcp"] = json!(false);
    let permissions = json!({"knowledge":true,"memory":false,"workspace":false,"delegation":true});
    studio["permissions"] = permissions.clone();
    studio["versions"] = json!([{"number":1,"at":1700000000000u64,"profile":profile,"memory":"old notes","knowledge":"","scenarios":[scenario],"permissions":permissions}]);
    studio["prices"] = json!({"codex":{"input":1.0,"output":3.0}});
    studio["history"][1]["request"]["spanMcp"] = json!(false);
    studio["history"][1]["parent"] = json!(8);
    studio["history"][1]["delegate"] = json!("Reviewer");
    studio["history"][1]["elapsed"] = json!(521);
    studio["history"][1]["at"] = json!(1700000000000u64);
    studio["skill"] = json!({"agent":"claude","id":"a".repeat(64),"name":"test-skill"});
    studio["links"] = json!(["document:guide", "repo:demo/span"]);
    studio["history"][0]["request"]["skill"] =
        json!({"agent":"codex","id":"b".repeat(64),"name":"test-skill"});
    let full = json!({"profile":profile,"studio":studio});
    for i in 0..12 {
        let start = Instant::now();
        let create = if i == 0 { &profile } else { &full };
        let id = call!("POST", "/profiles", create, 201)["id"]
            .as_str()
            .unwrap()
            .to_owned();
        profile_times[0].push(start.elapsed().as_micros());
        let path = format!("/profiles/{id}");
        call!("DELETE", &path, "", 412);
        version += 1;
        if i == 0 {
            assert_eq!(
                call!("GET", &path, "", 200)["studio"],
                json!({"memory":"","knowledge":"","history":[]})
            );
            call!("POST", "/profiles", profile, 409);
            let mut invalid = full.clone();
            invalid["studio"]["skill"]["agent"] = json!("codex");
            call!("PUT", &path, invalid, 422);
            invalid = full.clone();
            invalid["studio"]["links"] = json!(["issue:a", "issue:a"]);
            call!("PUT", &path, invalid, 422);
            invalid = full.clone();
            invalid["studio"]["memory"] = json!("x".repeat(2001));
            call!("PUT", &path, invalid, 422);
            invalid = full.clone();
            invalid["studio"]["history"][0]["request"]["spanMcp"] = json!(true);
            call!("PUT", &path, invalid, 422);
            invalid = full.clone();
            invalid["studio"]["prices"]["codex"]["output"] = json!(-1);
            call!("PUT", &path, invalid, 422);
            invalid = full.clone();
            invalid["studio"]["versions"][0]["profile"]["instructions"] = json!("");
            call!("PUT", &path, invalid, 422);
            invalid = full.clone();
            invalid["studio"]["history"][1]["request"]["spanMcp"] = json!(true);
            call!("PUT", &path, invalid, 422);
            for bad in [
                json!([{"name":"A","input":"  ","expected":""}]),
                json!([{"name":"A","input":"review","expected":"","spanMcp":true}]),
                json!([scenario, scenario]),
                json!([{"name":"A","input":"review","expected":"x".repeat(201)}]),
                json!((0..11)
                    .map(|n| json!({"name":n.to_string(),"input":"a","expected":""}))
                    .collect::<Vec<_>>()),
            ] {
                let mut invalid = full.clone();
                invalid["studio"]["scenarios"] = bad;
                call!("PUT", &path, invalid, 422);
            }
            invalid = full.clone();
            invalid["studio"]["history"][0]["request"]["toolFiles"] = json!([]);
            call!("PUT", &path, invalid, 422);
            invalid = full.clone();
            invalid["studio"]["history"]
                .as_array_mut()
                .unwrap()
                .push(test.clone());
            call!("PUT", &path, invalid, 422);
            let mut bad = profile.clone();
            bad["sources"] = json!([]);
            call!("PUT", &path, bad, 422);
        }
        let mut edited = profile.clone();
        edited["name"] = json!("Updated analyst");
        let start = Instant::now();
        let update = json!({"profile":edited, "studio":studio});
        let body = if i == 1 { &edited } else { &update };
        call!("PUT", &path, body, 200);
        profile_times[1].push(start.elapsed().as_micros());
        version += 1;
        let listing = call!("GET", "", "", 200);
        assert_eq!(listing["profiles"][&id], edited);
        assert!(!listing.to_string().contains("review policy"));
        assert!(!listing.to_string().contains("Release gate"));
        assert!(!listing.to_string().contains("old notes"));
        assert!(!listing.to_string().contains("test-skill"));
        assert!(!listing.to_string().contains("repo:demo/span"));
        let start = Instant::now();
        let detail = call!("GET", &path, "", 200);
        profile_times[3].push(start.elapsed().as_micros());
        assert_eq!(detail["studio"], studio);
        assert_eq!(detail["version"], version);
        assert_eq!(detail["profile"], edited);
        let start = Instant::now();
        call!("DELETE", &path, "", 200);
        profile_times[2].push(start.elapsed().as_micros());
        version += 1;
        assert_eq!(call!("GET", "", "", 200)["profiles"], json!({}));
        call!("GET", &path, "", 404);
        assert!(store
            .stream_value::<Value>("ai-sync/v1", &format!("studio/{id}"))
            .await
            .unwrap()
            .is_none());
    }
    for (method, mut samples) in ["POST", "PUT", "DELETE", "GET"]
        .into_iter()
        .zip(profile_times)
    {
        samples.sort_unstable();
        eprintln!(
            "Profiles {method} n=12 p50/p95/max us {}/{}/{} misses={}",
            samples[5],
            samples[11],
            samples[11],
            samples.iter().filter(|t| **t >= 200000).count()
        );
    }
    let mut config = json!({"name":"Morning review","agent":"codex","frequency":"weekdays","weekday":0,"time":"08:00","enabled":false,"briefing":true,"calendarDetails":false,"instructions":"Find blockers","sources":data["available"]});
    config["layout"] = json!({"agent":[310,130]});
    for (key, bad) in [
        ("layout", json!({"unknown":[0,2]})),
        ("frequency", json!("pullRequestChanged")),
        (
            "branch",
            json!({"when":"risk","profile":profile,"mapping":["bad"]}),
        ),
        ("agent", json!("other")),
        ("branch", json!({"when":"unknown","profile":profile})),
        (
            "branch",
            json!({"when":"empty","profile":profile,"otherwise":{"name":"","agent":"codex","instructions":"Check"}}),
        ),
        ("requireApproval", json!("yes")),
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
        config["requireApproval"] = json!(i >= 3);
        if i >= 3 {
            config["branch"] = json!({"when":"risk","profile":profile,"otherwise":{"name":"Alternate","agent":"gemini","instructions":"Check release blockers"}});
        } else if i == 1 || i == 2 {
            config["branch"] = json!({"when":if i==1 {"findings"} else {"risk"},"profile":profile});
        } else {
            config.as_object_mut().unwrap().remove("branch");
        }
        if i == 1 || i >= 3 {
            config["branch"]["mapping"] = json!(["title", "kind"]);
        }
        config["enabled"] = false.into();
        let id = call!("POST", "", config, 201)["id"]
            .as_str()
            .unwrap()
            .to_string();
        let path = format!("/{id}");
        call!("DELETE", &path, "", 412);
        version += 1;
        let versions_path = format!("{path}/versions");
        let mut initial = call!("GET", &versions_path, "", 200);
        assert_eq!(initial["versions"].as_array().unwrap().len(), 1);
        assert_eq!(initial["versions"][0]["number"], 1);
        assert!(initial["versions"][0]["at"].is_number());
        assert_eq!(initial["versions"][0]["config"]["enabled"], false);
        if i == 0 {
            call!("POST", &versions_path, "", 405);
            call!("GET", "/invalid/versions", "", 404);
            call!("PUT", &path, config, 200);
            version += 1;
            assert_eq!(call!("GET", &versions_path, "", 200), initial);
            // Simulate the pre-history storage format: only the ledger contains this workflow.
            let (rev, ledger) = store
                .stream_value::<(u64, Value)>("ai-sync/v1", "")
                .await
                .unwrap()
                .unwrap();
            assert_eq!(rev, version);
            let old = BTreeMap::from([(format!("workflow/{id}"), String::new())]);
            store
                .commit_stream("ai-sync/v1", rev, &ledger, &old, &Default::default())
                .await
                .unwrap();
            version += 1;
            initial["versions"][0]["at"] = Value::Null;
            assert_eq!(call!("GET", &versions_path, "", 200), initial);
        }
        api.ai.tick(&store, i64::from(i32::MAX)).await.unwrap();
        assert_eq!(call!("GET", "", "", 200)["rules"][0]["last"], Value::Null);
        config["enabled"] = true.into();
        call!("PUT", &path, config, 200);
        version += 1;
        let start = Instant::now();
        let saved = call!("GET", &versions_path, "", 200);
        version_reads.push(start.elapsed().as_micros());
        assert_eq!(saved["versions"][0]["number"], 2);
        assert_eq!(saved["versions"][0]["config"]["enabled"], true);
        assert_eq!(saved["versions"][1], initial["versions"][0]);
        assert_eq!(saved["versions"][0]["config"]["layout"], config["layout"]);
        assert_eq!(saved["versions"][0]["config"]["branch"], config["branch"]);
        assert!(!saved.to_string().contains("approval"));
        assert!(call!("GET", "", "", 200)["rules"][0]
            .get("versions")
            .is_none());
        let next = call!("GET", "", "", 200)["rules"][0]["next"]
            .as_i64()
            .unwrap();
        let mut decision = String::new();
        if i >= 3 {
            api.ai.tick(&store, next).await.unwrap();
            version += 1;
            api.ai.tick(&store, next + 60).await.unwrap();
            let pending = call!("GET", "", "", 200);
            assert_eq!(pending["version"], version);
            let waiting = &pending["rules"][0];
            assert!(waiting["last"].is_null());
            assert_eq!(waiting["approval"]["at"], next);
            assert!(waiting["approval"].get("events").is_none());
            let token = waiting["approval"]["id"].as_str().unwrap();
            decision = format!("{path}/approvals/{token}");
            call!("POST", format!("{path}/runs"), "", 409);
            let start = Instant::now();
            call!("DELETE", &decision, "", 200);
            approvals[0].push(start.elapsed().as_micros());
            version += 1;
            call!("POST", &decision, "", 409);
            let skipped = call!("GET", "", "", 200);
            assert!(skipped["rules"][0]["last"].is_null());
            assert!(skipped["rules"][0]["approval"].is_null());
            api.ai
                .tick(&store, skipped["rules"][0]["next"].as_i64().unwrap())
                .await
                .unwrap();
            version += 1;
            call!("POST", &decision, "", 409);
            let pending = call!("GET", "", "", 200);
            let token = pending["rules"][0]["approval"]["id"].as_str().unwrap();
            decision = format!("{path}/approvals/{token}");
            if i == 3 {
                let mut paused = config.clone();
                paused["enabled"] = json!(false);
                call!("PUT", &path, paused, 200);
                version += 1;
                call!("POST", &decision, "", 409);
                assert!(call!("GET", "", "", 200)["rules"][0]["approval"].is_null());
                call!("PUT", &path, config, 200);
                version += 1;
                let next = call!("GET", "", "", 200)["rules"][0]["next"]
                    .as_i64()
                    .unwrap();
                api.ai.tick(&store, next).await.unwrap();
                version += 1;
                let fresh = call!("GET", "", "", 200);
                decision = format!(
                    "{path}/approvals/{}",
                    fresh["rules"][0]["approval"]["id"].as_str().unwrap()
                );
            }
            let start = Instant::now();
            call!("POST", &decision, "", 202);
            approvals[1].push(start.elapsed().as_micros());
        } else if i == 0 {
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
        assert_eq!(state["rules"][0]["config"]["layout"], config["layout"]);
        let trace = &state["rules"][0]["last"]["trace"];
        assert_eq!(trace[1]["step"], "First pass");
        if i == 1 || i >= 3 {
            assert_eq!(
                trace[2]["output"],
                if i == 1 { "Matched" } else { "Otherwise" }
            );
            assert_eq!(trace[3]["fields"], json!(["title", "kind"]));
            assert_eq!(trace[4]["step"], "Output");
        } else if i == 2 {
            assert_eq!(trace[2]["output"], "Kept first result");
        }
        assert_eq!(state["pending"], 0);
        let history = api.ai.read(&store).await.unwrap();
        assert_eq!(
            history["history"][0]["secondAgent"],
            if i >= 3 {
                json!("gemini")
            } else if i == 1 {
                json!("claude")
            } else {
                Value::Null
            }
        );
        if i >= 3 {
            assert_eq!(state["rules"][0]["last"]["secondProfile"], "Alternate");
            assert!(state["rules"][0]["approval"].is_null());
            call!("POST", &decision, "", 409);
        }
        if i == 0 {
            assert!(state["rules"][0]["next"].as_i64().unwrap() > next);
            api.ai.tick(&store, next).await.unwrap();
            assert_eq!(call!("GET", "", "", 200)["version"], version);
        }
        if i != 3 {
            assert_eq!(call!("GET", &versions_path, "", 200), saved);
        }
        if i == 0 {
            // Saving the paused baseline adds a new version and preserves the real run report.
            call!("PUT", &path, initial["versions"][0]["config"], 200);
            version += 1;
            let restored = call!("GET", &versions_path, "", 200);
            assert_eq!(restored["versions"][0]["number"], 3);
            assert_eq!(
                restored["versions"][0]["config"],
                initial["versions"][0]["config"]
            );
            assert_eq!(restored["versions"][1], saved["versions"][0]);
            let current = call!("GET", "", "", 200);
            assert_eq!(current["rules"][0]["last"], state["rules"][0]["last"]);
            assert!(current["rules"][0]["next"].is_null());
        }
        call!("DELETE", &path, "", 200);
        version += 1;
        call!("GET", &versions_path, "", 404);
        assert!(store
            .stream_value::<Value>("ai-sync/v1", &format!("workflow/{id}"))
            .await
            .unwrap()
            .is_none());
    }
    version_reads.sort_unstable();
    eprintln!(
        "Versions GET n=12 p50/p95/max us {}/{}/{} misses={}",
        version_reads[5],
        version_reads[11],
        version_reads[11],
        version_reads.iter().filter(|t| **t >= 200000).count()
    );
    config.as_object_mut().unwrap().remove("requireApproval");
    config.as_object_mut().unwrap().remove("branch");
    let mut gh = json!({"paused":false,"viewer":{"id":"qa"},"selection":{"repos":["demo/app"]},"samples":[{"repo":"demo/app","open":1,"waiting":[]}]});
    store
        .commit_stream(
            "github/pull-requests",
            0,
            &gh,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    let mut triggered = config.clone();
    let listing = call!("GET", "", "", 200);
    triggered["sources"] = json!([listing["available"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == "github")
        .unwrap()]);
    triggered["frequency"] = json!("pullRequestChanged");
    triggered["enabled"] = json!(true);
    triggered["requireApproval"] = json!(true);
    let eid = call!("POST", "", triggered, 201)["id"]
        .as_str()
        .unwrap()
        .to_owned();
    version += 1;
    let at = chrono::Utc::now().timestamp();
    api.ai.tick(&store, at).await.unwrap();
    assert_eq!(call!("GET", "", "", 200)["version"], version);
    gh["samples"][0]["open"] = json!(2);
    store
        .commit_stream(
            "github/pull-requests",
            1,
            &gh,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
    api.ai.tick(&store, at + 25).await.unwrap();
    version += 1;
    let pending = call!("GET", "", "", 200);
    assert!(pending["rules"][0].get("cursor").is_none());
    let token = pending["rules"][0]["approval"]["id"].as_str().unwrap();
    call!("DELETE", format!("/{eid}/approvals/{token}"), "", 200);
    version += 1;
    api.ai.tick(&store, at + 50).await.unwrap();
    assert_eq!(call!("GET", "", "", 200)["version"], version);
    call!("DELETE", format!("/{eid}"), "", 200);
    version += 1;
    gh["paused"] = json!(true);
    store
        .commit_stream(
            "github/pull-requests",
            2,
            &gh,
            &Default::default(),
            &Default::default(),
        )
        .await
        .unwrap();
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
    for (op, mut times) in ["Skip", "Approve"].into_iter().zip(approvals) {
        times.sort_unstable();
        eprintln!(
            "Approval {op} n=9 p50/p95/max us {}/{}/{} misses={}",
            times[4],
            times[8],
            times[8],
            times.iter().filter(|t| **t >= 200000).count()
        );
    }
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
