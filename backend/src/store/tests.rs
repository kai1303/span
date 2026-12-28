use super::*;
use serde_json::{json, Value};

#[test]
fn database_override_is_only_for_isolated_tests() {
    assert!(test_database("workspace_test_run_01").is_ok());
    for bad in [
        "workspace_em",
        "workspace_test_",
        "workspace_test_a.b",
        "workspace_test_a;",
    ] {
        assert!(test_database(bad).is_err());
    }
}

#[test]
fn legacy_metadata_and_latest_tombstone_are_preserved() {
    let state = rows::decode(
        br#"
        {"id":"a","version":2,"value":"{\"id\":\"a\",\"updated\":1}"}
        {"id":"@meta","version":3,"value":"{\"descriptions\":{\"a\":\"note\"}}"}
        {"id":"b","version":4,"value":"{\"id\":\"b\",\"updated\":2}"}
        {"id":"c","version":5,"value":""}
    "#,
    )
    .unwrap();
    assert_eq!(state.revision, 5);
    assert_eq!(state.data.items.len(), 2);
    assert_eq!(state.data.items[0]["id"], "b");
    assert_eq!(state.data.descriptions["a"], "note");
    assert_eq!(state.data.read_at, 0);
    assert!(rows::decode(b"truncated").is_err());
}

#[test]
fn batch_only_contains_changes_and_uses_one_revision() {
    let old = Workspace {
        items: vec![json!({"id":"a"}), json!({"id":"b"})],
        ..Workspace::default()
    };
    let mut next = old.clone();
    next.items[1] = json!({"id":"c","kind":"task","title":"a\nb","projectId":"p"});
    next.read_at = 12;
    let body = rows::encode(&old, &next, 4).unwrap();
    let rows: Vec<Value> = serde_json::Deserializer::from_slice(&body)
        .into_iter()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(rows.len(), 3);
    assert!(rows.iter().all(|r| r["revision"] == 4));
    assert_eq!(rows[0]["project_id"], "p");
    assert_eq!(rows[1]["id"], "b");
    assert_eq!(rows[1]["deleted"], 1);
    assert_eq!(rows[2]["id"], "@meta");
    assert!(rows::encode(&next, &next, 5).unwrap().is_empty());
    next.items.push(json!({"id":"c"}));
    assert!(rows::encode(&old, &next, 5).is_err());
}

#[tokio::test]
#[ignore = "requires the local ClickHouse service"]
async fn isolated_round_trip() {
    let database = format!("workspace_test_{}", uuid::Uuid::new_v4().simple());
    let store = Store {
        role: Role::Manager,
        database: test_database(&database).unwrap(),
        client: ClickHouse::local().unwrap(),
    };
    store.initialize().await.unwrap();
    let cache = Snapshots::default();
    let initial = cache.load(&store, Space::Personal).await.unwrap();
    let mut next = initial.data.clone();
    next.items
        .push(json!({"id":"a","kind":"task","updated":1,"title":"abc"}));
    next.read_at = 1;
    let revision = store
        .append(Space::Personal, &initial, &next)
        .await
        .unwrap();
    let updated = cache.load(&store, Space::Personal).await.unwrap();
    let cached = cache.load(&store, Space::Personal).await.unwrap();
    assert!(std::sync::Arc::ptr_eq(&updated, &cached));
    let unchanged = store
        .append(Space::Personal, &updated, &next)
        .await
        .unwrap();
    store
        .append(Space::Personal, &updated, &initial.data)
        .await
        .unwrap();
    let deleted = cache.load(&store, Space::Personal).await.unwrap();
    let example = cache.load(&store, Space::Example).await.unwrap();
    store
        .client
        .query(&format!("DROP DATABASE {database} SYNC"), vec![])
        .await
        .unwrap();
    assert_eq!(revision, 1);
    assert_eq!(unchanged, revision);
    assert_eq!(updated.data.items, next.items);
    assert_eq!(updated.data.read_at, 1);
    assert_eq!(deleted.revision, 2);
    assert!(deleted.data.items.is_empty());
    assert_eq!(example.revision, 0);
}

#[tokio::test]
#[ignore = "requires the local ClickHouse service"]
async fn isolated_activity_reads_only_current_lifetime_and_latest_changes() {
    let database = format!("workspace_test_{}", uuid::Uuid::new_v4().simple());
    let store = Store {
        role: Role::Manager,
        database: test_database(&database).unwrap(),
        client: ClickHouse::local().unwrap(),
    };
    store.initialize().await.unwrap();
    let space = Space::Example;
    let table = store.table(space);
    let mut batch = Vec::new();
    let mut previous = Workspace::default();
    for revision in 1..=105 {
        let mut next = Workspace::default();
        if revision != 2 {
            let title = revision.min(103);
            next.items.push(
                json!({"id":"a","kind":"issue","title":title.to_string(),"comments":[revision]}),
            );
        }
        batch.extend(rows::encode(&previous, &next, revision).unwrap());
        previous = next;
    }
    store
        .client
        .query(&format!("INSERT INTO {table} FORMAT JSONEachRow"), batch)
        .await
        .unwrap();
    let first = store.activity(space, "a", 4).await;
    let latest = store.activity(space, "a", 105).await;
    let personal = store.activity(Space::Personal, "a", 105).await;
    store
        .client
        .query(&format!("DROP DATABASE {database} SYNC"), vec![])
        .await
        .unwrap();

    let first = serde_json::to_value(first.unwrap()).unwrap();
    assert_eq!(first.as_array().unwrap().len(), 2);
    assert_eq!(first[0]["revision"], 3);
    assert_eq!(first[0]["created"], true);
    assert!(first[0]["at"].as_i64().unwrap() > 1_000_000_000_000);
    assert_eq!(first[1]["fields"], json!(["title"]));
    let latest = serde_json::to_value(latest.unwrap()).unwrap();
    assert_eq!(latest.as_array().unwrap().len(), 100);
    assert_eq!(latest[0]["revision"], 4);
    assert_eq!(latest[0]["created"], false);
    assert_eq!(latest[99]["revision"], 103);
    assert!(personal.unwrap().is_empty());
}
