// The monitor is the only writer. Checkpoints contain no log bodies, trace payloads or credentials.
use super::*;
use crate::{
    domain::activity::reportable_records,
    model::{Outcome, Problem},
    store::Store,
    sync::{ai::knowledge, apps::model::Snapshot},
};
use std::process::Stdio;
use tokio::{io::AsyncWriteExt, process::Command};

const STREAM: &str = "incident-recovery/v1";

fn unavailable() -> Problem {
    Problem(503, "Incident checks unavailable.".into())
}

async fn evaluate(input: Value) -> Outcome<Vec<Value>> {
    let mut child = Command::new(std::env::var_os("SPAN_NODE").unwrap_or_else(|| "node".into()))
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../server/check-incidents.mjs"
        ))
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| unavailable())?;
    let mut pipe = child.stdin.take().ok_or_else(unavailable)?;
    pipe.write_all(&serde_json::to_vec(&input).map_err(|_| unavailable())?)
        .await
        .map_err(|_| unavailable())?;
    drop(pipe);
    let output = child.wait_with_output().await.map_err(|_| unavailable())?;
    if !output.status.success() {
        return Err(unavailable());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| unavailable())
}

pub(super) async fn update(
    store: &Store,
    records: &[Value],
    snapshot: &Value,
) -> Outcome<Vec<Value>> {
    let now = Utc::now().timestamp_millis();
    let (version, previous, _) = store.stream::<Vec<Value>>(STREAM).await?;
    let open = records.iter().any(|r| {
        r["incident"]["at"].as_i64().is_some_and(|at| at <= now)
            && r["incident"]["resolvedAt"]
                .as_i64()
                .is_none_or(|at| at > now)
    });
    let next = if open {
        let visible =
            reportable_records(records, &["incident", "deployment", "service", "document"]);
        let items = records
            .iter()
            .filter(|r| r["id"].as_str().is_some_and(|id| visible.contains(id)))
            .map(|r| {
                let mut item = json!({"id":r["id"],"kind":r["kind"],"title":"","body":""});
                for key in ["incident", "deployment", "service"] {
                    if let Some(v) = r.get(key) {
                        item[key] = v.clone()
                    }
                }
                item
            })
            .collect::<Vec<_>>();
        let ((_, graph), (_, feed, _)) = tokio::try_join!(
            knowledge::outcome_input(store, true),
            store.stream::<Snapshot>("apps/grafana")
        )?;
        if graph["unavailable"] == true {
            return Err(unavailable());
        }
        let grafana = feed.options.filter(|o| o.targets.iter().any(|d| d == "Insights")).map(|_| {
            let rows = feed.rows.iter().map(|r| json!({"detail":r.detail,"title":""})).collect::<Vec<_>>();
            json!({"rows":rows,"synced":feed.synced,"paused":feed.paused,"error":feed.error.is_some()})
        });
        let input = json!({"items":items, "now":now, "claims":graph["timeline"],
            "snapshot":snapshot, "grafana":grafana, "previous":previous});
        evaluate(input).await?
    } else {
        vec![]
    };
    if previous != next {
        store
            .commit_stream(
                STREAM,
                version,
                &next,
                &Default::default(),
                &Default::default(),
            )
            .await?;
    }
    Ok(next)
}
