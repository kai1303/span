// Watch local snapshots only. The fingerprint is a wake-up signal, never agent evidence.
use super::{
    schedule::{Config, Frequency},
    Store,
};
use crate::{
    domain::activity::reportable_records,
    model::{Outcome, Problem, Space},
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

impl Frequency {
    pub(super) fn event(self) -> bool {
        matches!(
            self,
            Self::IssueChanged
                | Self::PullRequestChanged
                | Self::IncidentChanged
                | Self::DeploymentChanged
        )
    }
}

fn digest(mut records: Vec<String>) -> String {
    records.sort_unstable();
    format!("{:x}", Sha256::digest(json!(records).to_string()))
}
fn workspace(items: &[Value], kind: &str) -> String {
    let allowed = reportable_records(items, &[kind]);
    digest(
        items
            .iter()
            .filter(|r| r["id"].as_str().is_some_and(|id| allowed.contains(id)))
            .map(|r| json!([r["id"], r["updated"], r["status"]]).to_string())
            .collect(),
    )
}

pub(super) async fn cursor(store: &Store, config: &Config) -> Outcome<Option<String>> {
    if !config.enabled || !config.frequency.event() {
        return Ok(None);
    }
    let kind = match config.frequency {
        Frequency::IssueChanged => "issue",
        Frequency::IncidentChanged => "incident",
        Frequency::DeploymentChanged => "deployment",
        Frequency::PullRequestChanged => {
            let mut heads = store.stream_heads(&["github/pull-requests".into()]).await?;
            let head = heads
                .remove("github/pull-requests")
                .ok_or_else(|| Problem::invalid("Connect GitHub first."))?;
            if head["paused"] != false || !head["error"].is_null() {
                return Err(Problem::invalid("Resume GitHub sync first."));
            }
            let samples = head["samples"]
                .as_array()
                .ok_or_else(|| Problem::invalid("Sync GitHub before enabling the trigger."))?;
            return Ok(Some(digest(
                samples
                    .iter()
                    .map(|s| {
                        json!([
                            s["repo"],
                            s["open"],
                            s["merged"],
                            s["waiting"],
                            s["personal"],
                            s["flow"],
                            s["history"],
                            s["engineering"]
                        ])
                        .to_string()
                    })
                    .collect(),
            )));
        }
        _ => return Ok(None),
    };
    Ok(Some(workspace(
        &store.read(Space::Personal).await?.data.items,
        kind,
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_changes_only() {
        let rows = vec![
            json!({"id":"i","kind":"issue","updated":1}),
            json!({"id":"d","kind":"deployment","updated":2}),
        ];
        let mut changed = rows.clone();
        changed[0]["updated"] = json!(2);
        assert_ne!(workspace(&rows, "issue"), workspace(&changed, "issue"));
        assert_eq!(
            workspace(&rows, "deployment"),
            workspace(&changed, "deployment")
        );
        assert_eq!(workspace(&rows, "incident"), workspace(&[], "incident"));
    }
}
