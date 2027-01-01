// Keep snapshots out of the scheduler's hot path. Each changed workflow and its
// configuration history are committed in one ClickHouse block.
use super::{ledger, schedule::Config, Ledger, Outcome, Problem, Service, Store, STREAM};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const LIMIT: usize = 20;

#[derive(Serialize, Deserialize)]
struct Version {
    number: u64,
    at: Option<i64>,
    config: Config,
}

fn baseline(config: Config) -> Version {
    Version {
        number: 1,
        at: None,
        config,
    }
}

fn record(list: &mut Vec<Version>, config: &Config, at: i64) {
    if list.first().is_some_and(|v| v.config == *config) {
        return;
    }
    let number = list.first().map_or(1, |v| v.number + 1);
    list.insert(
        0,
        Version {
            number,
            at: Some(at),
            config: config.clone(),
        },
    );
    list.truncate(LIMIT);
}

impl Service {
    pub async fn workflow_versions(&self, store: &Store, id: &str) -> Outcome<Value> {
        let key = format!("workflow/{id}");
        let versions = match store.stream_value::<Vec<Version>>(STREAM, &key).await? {
            Some(saved) => saved,
            None => {
                let (_, l) = ledger(store).await?;
                let rule = l
                    .rules
                    .into_iter()
                    .find(|r| r.id == id)
                    .ok_or(Problem(404, "Automation not found.".into()))?;
                vec![baseline(rule.config)]
            }
        };
        Ok(json!({"id":id,"versions":versions}))
    }
}

pub(super) async fn save(
    store: &Store,
    version: u64,
    l: &Ledger,
    id: &str,
    previous: Option<Config>,
    at: i64,
) -> Outcome<()> {
    let key = format!("workflow/{id}");
    let mut before = BTreeMap::new();
    let mut after = BTreeMap::new();
    if let Some(rule) = l.rules.iter().find(|r| r.id == id) {
        let mut versions = match previous {
            Some(old) => store
                .stream_value::<Vec<Version>>(STREAM, &key)
                .await?
                .unwrap_or_else(|| vec![baseline(old)]),
            None => vec![],
        };
        record(&mut versions, &rule.config, at);
        after.insert(
            key,
            serde_json::to_string(&versions)
                .map_err(|_| Problem::invalid("Invalid workflow history."))?,
        );
    } else {
        before.insert(key, String::new());
    }
    store
        .commit_stream(STREAM, version, l, &before, &after)
        .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_and_monotonic() {
        let mut config: Config = serde_json::from_value(json!({
            "name":"Start", "agent":"codex", "frequency":"daily", "time":"12:00",
            "weekday":0, "instructions":"Summarize", "sources":[], "enabled":false,
            "calendarDetails":false, "briefing":true
        }))
        .unwrap();
        let mut versions = vec![baseline(config.clone())];
        record(&mut versions, &config, 1);
        assert_eq!(versions.len(), 1);
        assert_eq!(versions[0].at, None);
        for i in 1..=25 {
            config.name = format!("Workflow {i}");
            record(&mut versions, &config, i);
            record(&mut versions, &config, i);
        }
        assert_eq!(versions.len(), LIMIT);
        assert_eq!(versions[0].number, 26);
        assert_eq!(versions[0].at, Some(25));
        assert_eq!(versions.last().unwrap().number, 7);
    }
}
