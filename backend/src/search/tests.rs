use super::*;
use sha2::Digest;
use std::sync::atomic::Ordering;

fn graph(titles: &[&str]) -> Knowledge {
    let rows = titles
        .iter()
        .map(|title| {
            (
                title.to_string(),
                vec![],
                vec![],
                vec!["service".into(), "Operations".into()],
            )
        })
        .collect::<Vec<_>>();
    Knowledge {
        digest: format!(
            "{:x}",
            sha2::Sha256::digest(serde_json::to_vec(&rows).unwrap())
        ),
        rows: Some(rows),
    }
}

async fn ready(engine: &Search) {
    let state = engine.state("knowledge_example").await;
    for _ in 0..300 {
        let index = state.read().await;
        if index.warming.is_none() {
            assert!(index.retry.is_none());
            assert_eq!(index.embedded.len(), index.fingerprints.len());
            return;
        }
        drop(index);
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("background vector job timed out")
}

#[tokio::test]
#[ignore = "real Meilisearch and local Ollama all-minilm:22m"]
async fn prewarm_and_reuse() {
    let engine = Search::default();
    let mut snapshot = Arc::new(Snapshot::default());
    let original = graph(&["Payments", "Ledger", "Ledger", "Checkout"]);
    engine
        .prewarm("example", snapshot.clone(), Some(original.clone()))
        .await;
    let local = engine.process.get().unwrap();
    let inputs = || local.embedded_inputs.load(Ordering::Relaxed);
    ready(&engine).await;
    assert_eq!(
        inputs(),
        4,
        "background preparation should embed four entries before the first query"
    );

    let mut q = Query {
        q: "ledger".into(),
        related: true,
        knowledge: Some(Knowledge {
            digest: original.digest.clone(),
            rows: None,
        }),
        ..Default::default()
    };
    let mut filtered = q.clone();
    filtered.filters.domain = "Operations".into();
    let (a, b) = tokio::join!(
        engine.query("example", snapshot.clone(), q.clone()),
        engine.query("example", snapshot.clone(), filtered)
    );
    for result in [a, b] {
        assert!(matches!(result, Ok(Reply::Hits(_) | Reply::Indexing)));
    }
    // The two differently filtered rankings share the same model input.
    let mut found = false;
    for _ in 0..100 {
        if let Reply::Hits(page) = engine
            .query("example", snapshot.clone(), q.clone())
            .await
            .unwrap()
        {
            assert!(page["total"].as_u64().unwrap() >= 2);
            found = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(30)).await;
    }
    assert!(found);
    assert_eq!(inputs(), 5);
    Arc::make_mut(&mut snapshot).revision += 1;
    let moved = graph(&["Ledger", "New", "Payments", "Ledger"]);
    engine
        .prewarm("example", snapshot.clone(), Some(moved.clone()))
        .await;
    ready(&engine).await;
    assert_eq!(
        inputs(),
        6,
        "a move and delete must not re-embed retained nodes"
    );
    q.knowledge = Some(moved);
    let Reply::Hits(page) = engine
        .query("example", snapshot.clone(), q.clone())
        .await
        .unwrap()
    else {
        panic!("warm query should be ready")
    };
    let mut ids: Vec<_> = page["hits"]
        .as_array()
        .unwrap()
        .iter()
        .take(2)
        .map(|h| h["id"].as_str().unwrap())
        .collect();
    ids.sort();
    assert_eq!(ids, ["0", "3"]);
    assert_eq!(
        inputs(),
        6,
        "query vector should survive projection changes"
    );
    q.q = "checkout".into();
    q.related = false;
    let Reply::Hits(page) = engine.query("example", snapshot, q).await.unwrap() else {
        panic!()
    };
    assert_eq!(page["total"], 0);
}

#[tokio::test]
#[ignore = "real Meilisearch and local Ollama all-minilm:22m"]
async fn prewarm_and_reuse_priority() {
    let engine = Search::default();
    let local = engine.process.get_or_try_init(Local::start).await.unwrap();
    let idle = local.background_jobs.acquire().await.unwrap();
    let mut snapshot = Arc::new(Snapshot::default());
    engine
        .prewarm("example", snapshot.clone(), Some(graph(&["Obsolete"])))
        .await;
    Arc::make_mut(&mut snapshot).revision += 1;
    let visible = graph(&["Replacement"]);
    engine
        .prewarm("example", snapshot.clone(), Some(visible.clone()))
        .await;
    // A stalled model must not stall keyword search. The newer generation
    // supersedes the blocked job before any text reaches Ollama.
    let mut query = Query {
        q: "replacement".into(),
        knowledge: Some(visible),
        ..Default::default()
    };
    let Reply::Hits(result) = engine
        .query("example", snapshot.clone(), query.clone())
        .await
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(result["total"], 1);
    assert_eq!(local.embedded_inputs.load(Ordering::Relaxed), 0);
    query.related = true;
    assert!(matches!(
        engine.query("example", snapshot, query).await,
        Ok(Reply::Indexing)
    ));
    ready(&engine).await;
    assert_eq!(local.embedded_inputs.load(Ordering::Relaxed), 1);
    drop(idle);
}
