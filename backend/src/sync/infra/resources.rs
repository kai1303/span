// Project only typed identifiers. Never forward full annotations, span attributes or pod specs.
use super::*;
use std::collections::HashMap;

pub(super) fn identifier(s: &str) -> Option<&str> {
    (!s.is_empty()
        && s.len() <= 120
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
        && s.parse::<std::net::IpAddr>().is_err())
    .then_some(s)
}

pub(super) fn metadata(service: &Mapping, object: &Value, source: &str, rows: &mut Vec<Value>) {
    let annotations = &object["metadata"]["annotations"];
    let mut data = json!({});
    for (key, field) in [
        ("microservice", "microservice"),
        ("cache", "cache"),
        ("external-dependency", "external"),
        ("slo", "slo"),
        ("sla", "sla"),
        ("error-budget", "budget"),
        ("on-call-rotation", "rotation"),
        ("incident-id", "incident"),
        ("postmortem", "postmortem"),
        ("confirmed-root-cause", "cause"),
    ] {
        if let Some(value) = annotations[format!("span.dev/{key}")]
            .as_str()
            .and_then(identifier)
        {
            data[field] = json!(value);
        }
    }
    let labels = &object["metadata"]["labels"];
    if data["microservice"].is_null() && labels["app.kubernetes.io/component"] == "microservice" {
        if let Some(name) = labels["app.kubernetes.io/name"]
            .as_str()
            .and_then(identifier)
        {
            data["microservice"] = json!(name);
        }
    }
    for (key, field) in [("publishes-to", "publishes"), ("consumes-from", "consumes")] {
        if let Some(list) = annotations[format!("span.dev/{key}")].as_str() {
            let names = list
                .split(',')
                .map(str::trim)
                .filter_map(identifier)
                .take(16)
                .collect::<Vec<_>>();
            if !names.is_empty() {
                data[field] = json!(names);
            }
        }
    }
    if data != json!({}) {
        rows.push(json!({"service":service.id,"source":source,"kind":"discovery","text":"Declared resource metadata","discovery":data}));
    }
}

pub(super) fn balancers(object: &Value) -> Vec<&str> {
    object["status"]["loadBalancer"]["ingress"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| identifier(v["hostname"].as_str()?))
        .take(8)
        .collect()
}

fn controller<'a>(object: &'a Value, kind: &str) -> Option<&'a str> {
    object["metadata"]["ownerReferences"]
        .as_array()?
        .iter()
        .find(|v| v["controller"] == true && v["kind"] == kind)?["uid"]
        .as_str()
        .filter(|s| !s.is_empty())
}

fn active(c: &Config, v: &Value) -> bool {
    v["metadata"]["namespace"] == c.namespace && v["metadata"]["deletionTimestamp"].is_null()
}

fn project(
    c: &Config,
    deployments: &[Option<&Value>],
    sets: &[Value],
    pods: &[Value],
    rows: &mut Vec<Value>,
) -> bool {
    let owners: HashMap<_, _> = sets
        .iter()
        .filter(|v| active(c, v))
        .filter_map(|v| Some((v["metadata"]["uid"].as_str()?, controller(v, "Deployment")?)))
        .collect();
    let mut services = HashMap::new();
    for (s, d) in c.services.iter().zip(deployments) {
        if let Some(uid) = d
            .filter(|v| active(c, v))
            .and_then(|v| v["metadata"]["uid"].as_str())
            .filter(|u| !u.is_empty())
        {
            services.entry(uid).or_insert_with(Vec::new).push(s);
        }
    }
    let mut count = 0;
    for p in pods.iter().filter(|p| {
        active(c, p) && !matches!(p["status"]["phase"].as_str(), Some("Succeeded" | "Failed"))
    }) {
        let Some(mapped) = controller(p, "ReplicaSet")
            .and_then(|uid| owners.get(uid))
            .and_then(|uid| services.get(uid))
        else {
            continue;
        };
        let Some(pod) = p["metadata"]["name"].as_str().and_then(identifier) else {
            continue;
        };
        let node = p["spec"]["nodeName"].as_str().and_then(identifier);
        let containers = p["spec"]["containers"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| identifier(v["name"].as_str()?))
            .take(16)
            .collect::<Vec<_>>();
        for s in mapped {
            if count >= 500 {
                return false;
            }
            count += 1;
            rows.push(json!({"service":s.id,"source":"Kubernetes","kind":"discovery","text":"Deployment replica",
                "discovery":{"pod":pod,"node":node,"containers":containers}}));
        }
    }
    true
}

// Automatic namespace inventory only. Exact-name file mappings do not grant list access.
pub(super) async fn replicas(
    c: &Config,
    deployments: &[Option<&Value>],
    rows: &mut Vec<Value>,
) -> bool {
    if !deployments
        .iter()
        .flatten()
        .any(|d| d["metadata"]["uid"].is_string())
    {
        return true;
    }
    let Some(context) = c.context.as_deref() else {
        return false;
    };
    let result = timeout(Duration::from_secs(6), async {
        tokio::join!(
            cluster::get(context, &c.namespace, "replicasets.apps", vec![]),
            cluster::get(context, &c.namespace, "pods", vec![])
        )
    })
    .await;
    match result {
        Ok((Some(sets), Some(pods))) => project(c, deployments, &sets, &pods, rows),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_controller_owned_scoped_replicas_and_safe_identifiers() {
        let c:Config=serde_json::from_value(json!({"namespace":"shop","environment":"Production","services":[{"name":"front","id":"a"}]})).unwrap();
        let d = json!({"metadata":{"uid":"dep","namespace":"shop","annotations":{"span.dev/cache":"redis://user:secret@host","span.dev/publishes-to":"orders, billing","span.dev/on-call-rotation":"payments"}}});
        let rs = json!({"metadata":{"uid":"rs","namespace":"shop","ownerReferences":[{"controller":true,"kind":"Deployment","uid":"dep"}]}});
        let pod = |ns: &str, uid: &str| json!({"metadata":{"name":"front-123","namespace":ns,"ownerReferences":[{"controller":true,"uid":uid,"kind":"ReplicaSet"}]},"spec":{"nodeName":"worker-1","containers":[{"name":"api","env":[{"value":"secret"}]}]}});
        let mut rows = vec![];
        metadata(&c.services[0], &d, "Kubernetes", &mut rows);
        assert!(project(
            &c,
            &[Some(&d)],
            &[rs],
            &[pod("shop", "rs"), pod("other", "rs"), pod("shop", "other")],
            &mut rows
        ));
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows[0]["discovery"],
            json!({"publishes":["orders","billing"],"rotation":"payments"})
        );
        assert_eq!(
            rows[1]["discovery"],
            json!({"pod":"front-123","node":"worker-1","containers":["api"]})
        );
    }
}
