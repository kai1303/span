// The original stream contained one Setup or null. Read it in place and upgrade on write.
use super::{
    discovery::{discover, Registration, Setup},
    *,
};
use crate::model::{Outcome, Problem};
use serde::Serialize;

#[derive(Deserialize, Serialize, Clone)]
#[serde(untagged)]
pub enum Settings {
    Fleet(Fleet),
    Single(Setup),
}

#[derive(Deserialize, Serialize, Clone, Default)]
#[serde(deny_unknown_fields)]
pub struct Fleet {
    pub enabled: bool,
    pub clusters: Vec<Setup>,
}

impl From<Settings> for Fleet {
    fn from(value: Settings) -> Self {
        match value {
            Settings::Fleet(f) => f,
            Settings::Single(s) => Self {
                enabled: true,
                clusters: vec![s],
            },
        }
    }
}

impl Fleet {
    pub fn validate(&self) -> Outcome<()> {
        if self.clusters.len() > 8 {
            return Err(Problem::invalid(
                "Connect up to eight cluster and namespace pairs.",
            ));
        }
        let mut scopes = HashSet::new();
        let mut endpoints = HashSet::new();
        for setup in &self.clusters {
            setup.validate()?;
            if !scopes.insert((&setup.context, &setup.namespace)) {
                return Err(Problem::invalid(
                    "This context and namespace are already connected.",
                ));
            }
            for base in setup.endpoints() {
                let mut url =
                    url::Url::parse(base).map_err(|_| Problem::invalid("Check telemetry URLs."))?;
                if matches!(url.host_str(), Some("localhost" | "[::1]")) {
                    let _ = url.set_host(Some("127.0.0.1"));
                }
                if !endpoints.insert((
                    &setup.namespace,
                    url.as_str().trim_end_matches('/').to_owned(),
                )) {
                    return Err(Problem::invalid(
                        "Use separate telemetry endpoints for clusters with the same namespace.",
                    ));
                }
            }
        }
        Ok(())
    }
    pub fn active(&self) -> bool {
        self.enabled && self.clusters.iter().any(|s| !s.paused)
    }
    pub fn initial(&self) -> Value {
        let scopes = self
            .clusters
            .iter()
            .map(|s| {
                json!({
                    "context":s.context,"namespace":s.namespace,"environment":s.environment,
                    "status":if self.enabled && !s.paused {"loading"} else {"disabled"}
                })
            })
            .collect::<Vec<_>>();
        json!({"enabled":self.enabled,"status":if self.active() {"loading"} else {"disabled"},"scopes":scopes})
    }
    pub async fn collect(&self) -> (Value, Vec<Registration>) {
        let mut report = self.initial();
        let mut registrations = vec![];
        let mut jobs = tokio::task::JoinSet::new();
        for (i, s) in self.clusters.iter().enumerate().filter(|(_, s)| !s.paused) {
            let setup = s.clone();
            report["scopes"][i]["status"] = json!("unavailable");
            jobs.spawn(async move {
                (
                    i,
                    timeout(Duration::from_secs(30), discover(&setup))
                        .await
                        .ok()
                        .flatten(),
                )
            });
        }
        while let Some(result) = jobs.join_next().await {
            if let Ok((i, Some((snapshot, rows)))) = result {
                report["scopes"][i] = snapshot;
                registrations.extend(rows);
            }
        }
        let scopes = report["scopes"].as_array().unwrap();
        if scopes.len() == 1 {
            // Preserve the original snapshot contract for single-scope clients.
            let mut single = scopes[0].clone();
            single["enabled"] = json!(true);
            single["scopes"] = report["scopes"].take();
            return (single, registrations);
        }
        let at = scopes.iter().filter_map(|s| s["at"].as_i64()).max();
        report["status"] = json!(if at.is_some() { "ready" } else { "unavailable" });
        report["at"] = json!(at);
        (report, registrations)
    }
}
