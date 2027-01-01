use super::{
    fleet::{Fleet, Settings},
    *,
};
use crate::{
    domain,
    model::{Outcome, Problem, Space},
    store::{Snapshots, Store},
};
use tokio::sync::{Mutex, Notify};

const STREAM: &str = "infrastructure-v1";
#[derive(Clone)]
pub struct Connection {
    pub monitor: Monitor,
    pub managed: bool,
    store: Store,
    snapshots: Arc<Snapshots>,
    writer: Arc<Mutex<()>>,
    wake: Arc<Notify>,
}
impl Connection {
    #[cfg(test)]
    pub fn disabled(store: Store, snapshots: Arc<Snapshots>, writer: Arc<Mutex<()>>) -> Self {
        Self {
            monitor: Monitor::default(),
            managed: false,
            store,
            snapshots,
            writer,
            wake: Arc::default(),
        }
    }

    pub fn start(store: Store, snapshots: Arc<Snapshots>, writer: Arc<Mutex<()>>) -> Self {
        let service = Self {
            monitor: Monitor(Arc::new(RwLock::new(json!({"status":"loading"})))),
            managed: std::env::var_os("SPAN_INFRA_CONFIG").is_some(),
            store,
            snapshots,
            writer,
            wake: Arc::default(),
        };
        {
            let worker = service.clone();
            tokio::spawn(async move {
                loop {
                    let result = if let Some(path) = std::env::var_os("SPAN_INFRA_CONFIG") {
                        let mut data = timeout(Duration::from_secs(25), collect(&path))
                            .await
                            .ok()
                            .flatten()
                            .unwrap_or_else(|| json!({"status":"unavailable"}));
                        worker.check(&mut data).await;
                        worker.monitor.publish(data).await;
                        Ok(())
                    } else {
                        worker.refresh().await
                    };
                    if result.is_err() {
                        worker
                            .monitor
                            .publish(json!({"status":"unavailable"}))
                            .await;
                    }
                    tokio::select! {
                        _=worker.wake.notified()=>{},
                        _=tokio::time::sleep(Duration::from_secs(60))=>{}
                    }
                }
            });
        }
        service
    }
    async fn check(&self, data: &mut Value) {
        let check = async {
            let snapshot = self.snapshots.load(&self.store, Space::Personal).await?;
            recovery::update(&self.store, &snapshot.data.items, data).await
        };
        match timeout(Duration::from_secs(12), check).await {
            Ok(Ok(rows)) => data["recovery"] = json!(rows),
            _ => data["recoveryUnavailable"] = json!(true),
        }
    }
    async fn settings(&self) -> Outcome<(u64, Fleet)> {
        let (version, settings, _) = self.store.stream::<Option<Settings>>(STREAM).await?;
        Ok((version, settings.map(Fleet::from).unwrap_or_default()))
    }
    pub async fn state(&self) -> Outcome<Value> {
        let (version, fleet) = self.settings().await?;
        self.describe(
            version,
            if self.managed {
                Fleet::default()
            } else {
                fleet
            },
        )
        .await
    }
    async fn describe(&self, version: u64, fleet: Fleet) -> Outcome<Value> {
        let snapshot = self.monitor.snapshot().await;
        let mut state = Self::summary(&snapshot);
        state["version"] = json!(version);
        state["managed"] = json!(self.managed);
        state["enabled"] = json!(self.managed || fleet.enabled);
        state["setup"] = json!(fleet.clusters.first().filter(|_| fleet.clusters.len() == 1));
        state["clusters"] = json!(fleet.clusters);
        state["reports"] = json!(snapshot["scopes"]
            .as_array()
            .into_iter()
            .flatten()
            .map(Self::summary)
            .collect::<Vec<_>>());
        Ok(state)
    }
    fn summary(snapshot: &Value) -> Value {
        let rows = snapshot["observations"].as_array().into_iter().flatten();
        let count = |kind: &str| rows.clone().filter(|r| r["kind"] == kind).count();
        let dependencies = rows
            .clone()
            .filter(|r| r["kind"] == "dependsOn")
            .filter_map(|r| Some((r["service"].as_str()?, r["to"].as_str()?)))
            .collect::<HashSet<_>>()
            .len();
        json!({
            "status": snapshot["status"],
            "at": snapshot["at"],
            "missing": snapshot["missing"],
            "sources": snapshot["sources"],
            "added": snapshot["added"],
            "services": snapshot["services"].as_array().map(Vec::len),
            "workloads": count("workload"),
            "applications": count("application"),
            "dependencies": dependencies,
            "gaps": count("gap")
        })
    }
    // The HTTP writer owns the revision lock during connection changes.
    pub async fn change(&self, version: u64, next: Option<Settings>) -> Outcome<Value> {
        if self.managed {
            return Err(Problem(
                409,
                "This connection is managed by SPAN_INFRA_CONFIG.".into(),
            ));
        }
        let (current, existing) = self.settings().await?;
        if version != current {
            return Err(Problem(
                412,
                "Infrastructure settings changed. Reopen setup.".into(),
            ));
        }
        if existing.clusters.len() > 1 && !matches!(next, Some(Settings::Fleet(_))) {
            return Err(Problem(
                409,
                "Manage individual clusters in Infrastructure.".into(),
            ));
        }
        let fleet = next.clone().map(Fleet::from).unwrap_or_default();
        fleet.validate()?;
        self.store
            .commit_stream(
                STREAM,
                version,
                &next,
                &Default::default(),
                &Default::default(),
            )
            .await?;
        self.monitor.publish(fleet.initial()).await;
        self.wake.notify_one();
        self.describe(version + 1, fleet).await
    }
    async fn refresh(&self) -> Outcome<()> {
        let (version, fleet) = {
            let _guard = self.writer.lock().await;
            let (version, fleet) = self.settings().await?;
            if !fleet.active() {
                self.monitor.publish(fleet.initial()).await;
                return Ok(());
            }
            if self.monitor.snapshot().await["status"] == "disabled" {
                self.monitor.publish(fleet.initial()).await;
            }
            (version, fleet)
        };
        let (mut report, registrations) = tokio::select! {
            _=self.wake.notified()=>{ self.wake.notify_one(); return Ok(()); },
            result=fleet.collect()=>result,
        };
        let _guard = self.writer.lock().await;
        if self.settings().await?.0 != version {
            return Ok(());
        }
        let space = Space::Personal;
        let old = self.snapshots.load(&self.store, space).await?;
        let mut next = None;
        for row in registrations {
            if old.data.items.iter().any(|r| r["id"] == row.id) {
                continue;
            }
            domain::change(
                next.get_or_insert_with(|| old.data.clone()),
                "service",
                None,
                "POST",
                json!({
                    "id":row.id,"title":row.name,"service":{"teamName":row.team,"tier":"Standard"}
                }),
            )?;
        }
        let (revision, added) = if let Some(next) = next {
            let added = next.items.len() - old.data.items.len();
            let revision = self.store.append(space, &old, &next).await?;
            self.snapshots.remember(space, revision, next).await;
            (revision, added)
        } else {
            (old.revision, 0)
        };
        report["added"] = json!(added);
        report["revision"] = json!(revision);
        // A missing checkpoint must not suppress a successful live collection.
        if membership::update(&self.store, &mut report).await.is_err() {
            report["membershipUnavailable"] = json!(true);
        }
        drop(_guard);
        self.check(&mut report).await;
        let _guard = self.writer.lock().await;
        if self.settings().await?.0 == version {
            self.monitor.publish(report).await;
        }
        Ok(())
    }
}
