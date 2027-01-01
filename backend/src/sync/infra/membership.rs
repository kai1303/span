// Retain only catalog IDs for matching saved incidents during a discovery outage.
// These IDs are never service observations or evidence of recovery.
use super::*;
use crate::{model::Outcome, store::Store};
use std::collections::{BTreeMap, BTreeSet};

const STREAM: &str = "infrastructure-membership/v1";
type Membership = BTreeMap<String, BTreeSet<String>>;

fn reconcile(report: &mut Value, previous: &Membership) -> Membership {
    let mut next = Membership::new();
    for scope in report["scopes"].as_array_mut().into_iter().flatten() {
        let key = json!([scope["context"], scope["namespace"], scope["environment"]]).to_string();
        if scope["status"] == "ready" {
            let ids = scope["services"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|row| row["id"].as_str().map(str::to_owned))
                .collect();
            next.insert(key, ids);
        } else if let Some(ids) = previous.get(&key) {
            if scope["status"] == "unavailable" {
                scope["lastKnownServiceIds"] = json!(ids);
            }
            next.insert(key, ids.clone());
        }
    }
    next
}

pub(super) async fn update(store: &Store, report: &mut Value) -> Outcome<()> {
    let (version, previous, _) = store.stream::<Membership>(STREAM).await?;
    let next = reconcile(report, &previous);
    if next != previous {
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
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_exact_failed_scope_receives_the_last_successful_catalog_ids() {
        let mut live = json!({"scopes":[{
            "context":"east","namespace":"shop","environment":"Production","status":"ready",
            "services":[{"id":"a","name":"checkout"}], "observations":[{"unhealthy":true}]
        }]});
        let previous = reconcile(&mut live, &Membership::new());
        let mut failed = json!({"scopes":[
            {"context":"west","namespace":"shop","environment":"Production","status":"unavailable"},
            {"context":"east","namespace":"other","environment":"Production","status":"unavailable"},
            {"context":"east","namespace":"shop","environment":"Staging","status":"unavailable"},
            {"context":"east","namespace":"shop","environment":"Production","status":"unavailable"}
        ]});
        assert_eq!(reconcile(&mut failed, &previous), previous);
        let scopes = failed["scopes"].as_array().unwrap();
        assert!(scopes[..3]
            .iter()
            .all(|s| s.get("lastKnownServiceIds").is_none()));
        assert_eq!(scopes[3]["lastKnownServiceIds"], json!(["a"]));
        assert!(scopes[3].get("observations").is_none() && scopes[3].get("services").is_none());
        live["scopes"][0]["services"] = json!([]);
        let empty = reconcile(&mut live, &previous);
        reconcile(&mut failed, &empty);
        assert_eq!(failed["scopes"][3]["lastKnownServiceIds"], json!([]));
    }
}
