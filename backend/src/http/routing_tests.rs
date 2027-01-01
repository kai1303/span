use super::*;
use crate::factory::{Action, Factories};
use axum::body::{to_bytes, Body};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::time::Instant;

#[tokio::test]
#[ignore = "isolated ClickHouse routing lifecycle"]
async fn routing_lifecycle() {
    let store = Store::new_calendar_fixture().await;
    let api = services(store.clone());
    let factories = Factories::default();
    let path = "/synthetic/workshop";
    let snapshot = api.snapshots.load(&store, Space::Personal).await.unwrap();
    factories
        .get(store.role)
        .change(
            &api.factory_runtime(),
            0,
            Action::Register(path.into(), None),
            &snapshot.data,
        )
        .await
        .unwrap();
    let rule = json!({
        "role":"intake","repository": &format!("{:x}", Sha256::digest(path.as_bytes()))[..16],
        "profile":"quality","check":"auto","specKit":true,"share":25,
        "route":{"from":{"model":"gpt-6.3-astra","effort":"high"},"to":{"model":"gpt-6.3-astra","effort":"medium"}}
    });
    let mut saved = rule.clone();
    let mut version = 1;
    let mut timings = std::collections::BTreeMap::new();
    for _ in 0..12 {
        for (action, status) in [
            ("apply", 200),
            ("stale", 412),
            ("duplicate", 409),
            ("metrics", 200),
            ("remove", 200),
        ] {
            let request = if action == "metrics" {
                Request::builder()
                    .method("GET")
                    .uri("/api/v1/workspaces/personal/factory/metrics")
                    .extension(factories.clone())
                    .header(header::HOST, "127.0.0.1:5188")
                    .body(Body::empty())
                    .unwrap()
            } else {
                Request::builder().method("PUT").uri("/api/v1/workspaces/personal/factory/agents")
                .extension(factories.clone()).header(header::HOST,"127.0.0.1:5188").header(header::IF_MATCH,"\"0\"")
                .header(header::CONTENT_TYPE,"application/json").header("X-Factory-Version",if action=="stale"{version-1}else{version})
                .body(Body::from(json!({"routingApproval":{"action":if action=="remove"{"remove"}else{"apply"},"rules":[if action=="remove"{&saved}else{&rule}]}}).to_string())).unwrap()
            };
            let start = Instant::now();
            let response = Box::pin(handle(State(api.clone()), request)).await;
            let actual = response.status().as_u16();
            let body: Value =
                serde_json::from_slice(&to_bytes(response.into_body(), 500000).await.unwrap())
                    .unwrap();
            timings
                .entry(action)
                .or_insert_with(Vec::new)
                .push(start.elapsed().as_micros());
            if actual != status {
                store.drop_calendar_fixture().await;
                panic!("{action}: expected {status}, got {actual} {body}");
            }
            if action == "metrics" {
                assert_eq!(body["version"], version);
                assert!(body["sessions"].is_array());
            } else if status == 200 {
                version += 1;
                assert_eq!(body["version"], version);
                let routes = &body["factoryProfiles"]["routing"];
                if action == "remove" {
                    assert!(routes.is_null())
                } else {
                    saved = routes[0].clone();
                    let mut original = saved.clone();
                    assert!(original
                        .as_object_mut()
                        .unwrap()
                        .remove("rolloutId")
                        .unwrap()
                        .is_string());
                    assert_eq!(original, rule)
                }
            }
        }
    }
    store.drop_calendar_fixture().await;
    for (action, mut us) in timings {
        us.sort_unstable();
        let n = us.len();
        eprintln!(
            "{action} n={n} p50/p95/max us {}/{}/{} misses={}",
            us[n / 2],
            us[(n * 95).div_ceil(100) - 1],
            us[n - 1],
            us.iter().filter(|v| **v >= 200000).count()
        );
        assert!(us[n - 1] < 200000);
    }
}
