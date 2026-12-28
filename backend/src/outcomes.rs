// A short-lived, per-user worker. It never starts an HTTP listener or any integration schedules.
use crate::{
    domain::{activity::reportable_records, ownership},
    model::{NotificationRead, NotificationState, Outcome, Problem, Space},
    store::{Role, Snapshots, Store},
    sync::ai::{knowledge, ontology},
};
use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::BTreeSet, process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, time::timeout};

const STREAM: &str = "action-outcomes/v1";

#[derive(Deserialize, Serialize)]
struct Check {
    id: u64,
    field: String,
    key: String,
    state: String,
}

#[derive(Deserialize)]
struct Evaluation {
    checks: Vec<Check>,
    impacts: BTreeSet<String>,
    #[serde(default)]
    forecasts: BTreeSet<String>,
    #[serde(default)]
    observations: Vec<Value>,
    #[serde(default)]
    calibration: Value,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Report {
    checked_at: i64,
    day: u64,
    incomplete: bool,
    checks: Vec<Check>,
    #[serde(default)]
    impacts: BTreeSet<String>,
    #[serde(default)]
    forecasts: BTreeSet<String>,
    #[serde(default)]
    observations: Vec<Value>,
    #[serde(default)]
    calibration: Value,
    alerted: BTreeSet<String>,
}

impl Report {
    fn due(&self) -> BTreeSet<String> {
        self.checks
            .iter()
            .filter(|c| c.state == "Follow up")
            .map(|c| c.key.clone())
            .collect()
    }

    fn pending(&self, read: Option<&NotificationRead>) -> BTreeSet<String> {
        if let Some(read) = read {
            if matches!(read.state, Some(NotificationState::SnoozedUntil(until)) if until > self.checked_at as u64)
                || (read.updated == self.day
                    && matches!(read.state, Some(NotificationState::Dismissed)))
            {
                return BTreeSet::new();
            }
        }
        self.due()
            .union(&self.impacts)
            .chain(&self.forecasts)
            .filter(|key| !self.alerted.contains(*key))
            .cloned()
            .collect()
    }
}

pub async fn status(store: &Store) -> Outcome<Value> {
    let (_, report, _) = store.stream::<Report>(STREAM).await?;
    let results: Vec<_> = report
        .checks
        .iter()
        .map(|c| json!({"id":c.id,"field":c.field,"state":c.state}))
        .collect();
    Ok(
        json!({"checkedAt":report.checked_at, "incomplete":report.incomplete,
        "calibration":report.calibration, "forecasts":report.forecasts.len(), "impacts":report.impacts.len(), "followups":report.due().len(), "results":results}),
    )
}

fn unavailable() -> Problem {
    Problem(503, "Background outcome check unavailable.".into())
}

async fn evaluate(input: Value) -> Outcome<Evaluation> {
    let node = std::env::var_os("SPAN_NODE").unwrap_or_else(|| "node".into());
    let mut child = Command::new(node)
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../server/check-outcomes.mjs"
        ))
        .arg("--impacts")
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| unavailable())?;
    let mut pipe = child.stdin.take().ok_or_else(unavailable)?;
    let bytes = serde_json::to_vec(&input).map_err(|_| unavailable())?;
    pipe.write_all(&bytes).await.map_err(|_| unavailable())?;
    drop(pipe);
    let output = child.wait_with_output().await.map_err(|_| unavailable())?;
    if !output.status.success() {
        return Err(unavailable());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| unavailable())
}

async fn remind(role: Role, count: usize) -> Outcome<()> {
    let space = match role {
        Role::Manager => "EM",
        Role::Contributor => "IC",
    };
    let plural = if count == 1 { "" } else { "s" };
    // The notification contains only a count and a fixed workspace label.
    let script = format!(
        r#"display notification "{count} finding{plural} to review in your daily briefing." with title "Span · {space}""#
    );
    let status = Command::new("/usr/bin/osascript")
        .args(["-e", &script])
        .kill_on_drop(true)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await
        .map_err(|_| unavailable())?;
    if status.success() {
        Ok(())
    } else {
        Err(unavailable())
    }
}

async fn check(store: Store, incomplete: bool) -> Outcome<()> {
    let snapshots = Snapshots::default();
    let space = Space::Personal;
    let ((version, previous, _), snapshot) = tokio::try_join!(
        store.stream::<Report>(STREAM),
        snapshots.load(&store, space)
    )?;
    let data = &snapshot.data;
    let (knowledge_version, mut graph) =
        knowledge::outcome_input(&store, !data.items.is_empty() || !data.actions.is_empty())
            .await?;
    if incomplete && !graph.is_null() {
        graph["unavailable"] = json!(true);
    }
    let now = Local::now();
    let date = now.date_naive();
    let day = date
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_utc()
        .timestamp_millis() as u64;
    let mut report = Report {
        checked_at: now.timestamp_millis(),
        day,
        incomplete: incomplete || graph["unavailable"].as_bool().unwrap_or(false),
        ..Default::default()
    };
    if previous.day == day {
        report.alerted = previous.alerted;
    }
    if !graph.is_null() {
        let history = store.ownership_changes(space, snapshot.revision).await?;
        let changes = ownership::visible(&data.items, history);
        let visible = reportable_records(&data.items, ontology::KINDS);
        let items: Vec<_> = data
            .items
            .iter()
            .filter(|r| {
                r["kind"] == "person" || r["id"].as_str().is_some_and(|id| visible.contains(id))
            })
            .map(|r| {
                let mut row = json!({});
                for key in [
                    "kind",
                    "id",
                    "title",
                    "status",
                    "category",
                    "start",
                    "target",
                    "completedAt",
                    "minutes",
                    "time",
                    "sourceId",
                    "updated",
                    "health",
                    "owner",
                    "projectId",
                    "objectiveId",
                    "people",
                    "rationale",
                ] {
                    if let Some(value) = r.get(key) {
                        row[key] = value.clone();
                    }
                }
                for (group, key) in [
                    ("service", "dependencies"),
                    ("deployment", "serviceId"),
                    ("deployment", "fixes"),
                    ("incident", "serviceId"),
                    ("incident", "causedBy"),
                    ("incident", "environment"),
                    ("incident", "severity"),
                    ("incident", "at"),
                    ("incident", "resolvedAt"),
                    ("deployment", "environment"),
                    ("deployment", "outcome"),
                    ("deployment", "at"),
                ] {
                    if let Some(value) = r[group].get(key) {
                        row[group][key] = value.clone();
                    }
                }
                row
            })
            .collect();
        let evaluation = evaluate(
            json!({"today":date.to_string(),"now":report.checked_at, "graph":graph,
            "items":items,"history":data.actions,"changes":changes,"observations":previous.observations}),
        )
        .await?;
        report.checks = evaluation.checks;
        report.impacts = evaluation.impacts;
        report.forecasts = evaluation.forecasts;
        report.observations = evaluation.observations;
        report.calibration = evaluation.calibration;
    }
    // Discard stale results, including any pending notice, if an edit or undo raced the worker.
    if snapshots.load(&store, space).await?.revision != snapshot.revision
        || knowledge::outcome_version(&store).await? != knowledge_version
    {
        return Err(unavailable());
    }
    let pending = report.pending(data.notification_reads.get("@briefing"));
    let sent = !pending.is_empty();
    // Reserve before delivery so a restart after dispatch cannot send the same reminder twice.
    report.alerted.extend(pending.iter().cloned());
    let empty = Default::default();
    store
        .commit_stream(STREAM, version, &report, &empty, &empty)
        .await?;
    if sent
        && !store.isolated()
        && cfg!(target_os = "macos")
        && !matches!(
            timeout(Duration::from_secs(8), remind(store.role, pending.len())).await,
            Ok(Ok(()))
        )
    {
        report.alerted.retain(|k| !pending.contains(k));
        store
            .commit_stream(STREAM, version + 1, &report, &empty, &empty)
            .await?;
        return Err(unavailable());
    }
    Ok(())
}

pub async fn run(refresh: bool) -> Outcome<()> {
    // launchd serializes its jobs. Also exclude overlapping manual invocations.
    let dir = std::env::home_dir()
        .ok_or_else(unavailable)?
        .join("Library/Application Support/Workspace-EM");
    let name = if std::env::var_os("WORKSPACE_TEST_DB").is_some() {
        "test-outcomes.lock"
    } else {
        "outcomes.lock"
    };
    let lock = std::fs::File::options()
        .create(true)
        .write(true)
        .truncate(false)
        .open(dir.join(name))
        .map_err(|_| unavailable())?;
    lock.try_lock().map_err(|_| unavailable())?;
    let mut failed = false;
    for role in [Role::Manager, Role::Contributor] {
        let Ok(store) = Store::connect(role).await else {
            failed = true;
            continue;
        };
        let incomplete = refresh
            && !matches!(
                timeout(
                    Duration::from_secs(250),
                    knowledge::refresh_due(&store, Local::now().timestamp())
                )
                .await,
                Ok(Ok(()))
            );
        if !matches!(
            timeout(Duration::from_secs(60), check(store, incomplete)).await,
            Ok(Ok(()))
        ) || incomplete
        {
            failed = true;
        }
    }
    if failed {
        Err(unavailable())
    } else {
        Ok(())
    }
}

#[test]
fn reminders_group_findings_and_honor_receipts() {
    let mut report = Report {
        day: 86_400_000,
        checked_at: 90_000_000,
        ..Default::default()
    };
    for (id, key, state) in [
        (1, "a", "Follow up"),
        (2, "a", "Follow up"),
        (3, "b", "Follow up"),
        (4, "c", "Resolved"),
    ] {
        report.checks.push(Check {
            id,
            key: key.into(),
            state: state.into(),
            field: "created".into(),
        });
    }
    report.impacts.insert("a".into());
    report.forecasts.insert("a".into());
    assert_eq!(report.pending(None).len(), 2);
    report.alerted.insert("a".into());
    assert_eq!(report.pending(None), BTreeSet::from(["b".into()]));
    let mut receipt = NotificationRead {
        updated: report.day,
        reason: "briefing".into(),
        state: Some(NotificationState::Dismissed),
    };
    assert!(report.pending(Some(&receipt)).is_empty());
    receipt.updated = 0;
    assert_eq!(report.pending(Some(&receipt)).len(), 1);
    receipt.state = Some(NotificationState::SnoozedUntil(90_000_001));
    assert!(report.pending(Some(&receipt)).is_empty());
    report.checked_at += 1;
    assert_eq!(report.pending(Some(&receipt)).len(), 1);
    report.alerted.extend(report.pending(None));
    assert!(report.pending(None).is_empty());
    report.forecasts.insert("d".into());
    assert_eq!(report.pending(None), BTreeSet::from(["d".into()]));
}
