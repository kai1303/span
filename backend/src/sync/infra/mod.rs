pub mod connection;
pub mod fleet;
// The worker reads the selected scope and publishes snapshots for the HTTP adapter.
mod aws;
mod cluster;
pub mod discovery;
mod logs;
mod membership;
mod metrics;
mod recovery;
mod resources;
mod routes;
mod signals;
mod traces;

use chrono::Utc;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashSet, sync::Arc, time::Duration};
use tokio::{io::AsyncReadExt, sync::RwLock, time::timeout};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Config {
    environment: String,
    namespace: String,
    context: Option<String>,
    argo_namespace: Option<String>,
    metrics_url: Option<String>,
    services: Vec<Mapping>,
    #[serde(default)]
    investigation: signals::Sources,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Mapping {
    id: String,
    name: String,
    deployment: Option<String>,
    application: Option<String>,
}
fn valid_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 63
        && !s.starts_with('-')
        && !s.ends_with('-')
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
impl Config {
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        let mut names = HashSet::new();
        let mut deployments = HashSet::new();
        let mut apps = HashSet::new();
        matches!(
            self.environment.as_str(),
            "Production" | "Staging" | "Development"
        ) && self.investigation.validate().is_ok()
            && valid_name(&self.namespace)
            && self.argo_namespace.as_deref().is_none_or(valid_name)
            && self
                .context
                .as_ref()
                .is_none_or(|c| !c.trim().is_empty() && !c.starts_with('-'))
            && (1..=100).contains(&self.services.len())
            && self.services.iter().all(|s| {
                !s.id.is_empty()
                    && s.id.len() <= 160
                    && ids.insert(&s.id)
                    && valid_name(&s.name)
                    && names.insert(&s.name)
                    && s.deployment.as_deref().is_none_or(|n| {
                        self.context.is_some() && valid_name(n) && deployments.insert(n)
                    })
                    && s.application.as_deref().is_none_or(|n| {
                        self.context.is_some()
                            && self.argo_namespace.is_some()
                            && valid_name(n)
                            && apps.insert(n)
                    })
            })
    }
    fn service(&self, name: &str) -> Option<&Mapping> {
        self.services.iter().find(|s| s.name == name)
    }
}
#[derive(Clone, Default)]
pub struct Monitor(Arc<RwLock<Value>>);
impl Monitor {
    pub async fn publish(&self, value: Value) {
        *self.0.write().await = value;
    }
    pub async fn snapshot(&self) -> Value {
        let value = self.0.read().await;
        if value.is_null() {
            json!({"status":"disabled"})
        } else {
            value.clone()
        }
    }
}

async fn collect(path: &std::ffi::OsStr) -> Option<Value> {
    let mut raw = Vec::new();
    tokio::fs::File::open(path)
        .await
        .ok()?
        .take(65537)
        .read_to_end(&mut raw)
        .await
        .ok()?;
    if raw.len() > 65536 {
        return None;
    }
    let config: Config = serde_json::from_slice(&raw).ok()?;
    if !config.valid() {
        return None;
    }
    let at = Utc::now().timestamp_millis();
    Some(observe(&config, at, cluster::workloads(&config)).await)
}
async fn observe(
    config: &Config,
    at: i64,
    workloads: impl std::future::Future<Output = Option<Vec<Value>>>,
) -> Value {
    let (workloads, argo, signals, extra) = tokio::join!(
        workloads,
        cluster::apps(config),
        metrics::read(config),
        signals::read(config, at)
    );

    let mut missing = vec![];
    let mut evidence = Vec::new();
    for (provider, values) in [
        ("Kubernetes", workloads),
        ("Argo CD", argo),
        ("VictoriaMetrics", signals),
    ] {
        if let Some(rows) = values {
            evidence.extend(rows)
        } else {
            missing.push(provider)
        }
    }
    let mut sources = vec![];
    for (name, data) in extra {
        if let Some(mut rows) = data {
            if rows.iter().any(|r| r["kind"] == "limited") {
                missing.push("Trace resource inventory");
                rows.retain(|r| r["kind"] != "limited");
            }
            sources.push(json!({"name":name,"count":rows.len()}));
            evidence.extend(rows);
        } else {
            missing.push(name);
        }
    }
    if config.investigation.unmapped_aws(config) {
        missing.push("AWS service mapping");
    }
    let (discoveries, evidence): (Vec<_>, Vec<_>) =
        evidence.into_iter().partition(|v| v["kind"] == "discovery");
    let services = config
        .services
        .iter()
        .map(|s| json!({"id":s.id,"name":s.name}))
        .collect::<Vec<_>>();
    json!({"status":"ready","at":at,"context":config.context,"namespace":config.namespace,"environment":config.environment,
        "metricsEnabled":config.metrics_url.is_some(),"sources":sources,"services":services,"missing":missing,"observations":evidence,"discoveries":discoveries})
}
