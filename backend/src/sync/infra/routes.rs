use super::{signals::Rows, *};
use std::collections::{BTreeMap, BTreeSet};

fn list(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}
fn scoped(c: &Config, row: &Value) -> bool {
    row["metadata"]["namespace"] == c.namespace
}
fn backend<'a>(c: &'a Config, v: &Value) -> Option<&'a Mapping> {
    if v.get("namespace").is_some_and(|n| n != &c.namespace)
        || v.get("group").is_some_and(|g| g != "")
        || v.get("kind").is_some_and(|k| k != "Service")
        || v["weight"] == 0
    {
        return None;
    }
    c.service(v["name"].as_str()?)
}

pub(super) async fn ingress(c: &Config) -> Rows {
    let context = c.context.as_deref()?;
    let (routes, slices) = tokio::join!(
        cluster::get(context, &c.namespace, "ingresses.networking.k8s.io", vec![]),
        cluster::get(
            context,
            &c.namespace,
            "endpointslices.discovery.k8s.io",
            vec![]
        )
    );
    let mut ready = BTreeMap::new();
    for s in slices.iter().flatten().filter(|s| scoped(c, s)) {
        let Some(name) = s["metadata"]["labels"]["kubernetes.io/service-name"].as_str() else {
            continue;
        };
        let n = ready.entry(name).or_insert(0usize);
        *n += list(&s["endpoints"])
            .filter(|e| e["conditions"]["ready"] != false && e["conditions"]["terminating"] != true)
            .count();
    }
    let mut rows = vec![];
    for route in routes?.iter().filter(|r| scoped(c, r)) {
        let spec = &route["spec"];
        let mut backends = BTreeSet::new();
        let paths = list(&spec["rules"])
            .flat_map(|rule| list(&rule["http"]["paths"]))
            .map(|p| &p["backend"]);
        for b in paths.chain(std::iter::once(&spec["defaultBackend"])) {
            let Some(s) = backend(c, &b["service"]) else {
                continue;
            };
            if !backends.insert(&s.id) {
                continue;
            }
            let name = route["metadata"]["name"].as_str()?;
            let n = ready.get(s.name.as_str()).copied().unwrap_or_default();
            let text = if slices.is_none() {
                "EndpointSlice data unavailable".to_owned()
            } else if n == 0 {
                "No ready endpoints".to_owned()
            } else {
                format!("Ready endpoints · {n}")
            };
            rows.push(
                json!({"service":s.id,"source":"Ingress","kind":"route","name":name,"text":text,
                "discovery":{"balancers":resources::balancers(route)},"healthy":slices.is_some() && n>0,"unhealthy":slices.is_some() && n==0}),
            );
            if slices.is_none() {
                rows.push(json!({"service":s.id,"source":"Ingress","kind":"gap","text":"Check EndpointSlice read access"}));
            }
        }
    }
    Some(rows)
}

pub(super) async fn gateway(c: &Config) -> Rows {
    let routes = cluster::get(
        c.context.as_deref()?,
        &c.namespace,
        "httproutes.gateway.networking.k8s.io",
        vec![],
    )
    .await?;
    let mut rows = vec![];
    for route in routes.iter().filter(|r| scoped(c, r)) {
        let mut seen = BTreeSet::new();
        let name = route["metadata"]["name"].as_str()?;
        let generation = route["metadata"]["generation"].as_u64();
        let accepted = list(&route["status"]["parents"]).any(|p| {
            ["Accepted", "ResolvedRefs"].iter().all(|kind| {
                list(&p["conditions"]).any(|v| {
                    generation.is_some()
                        && v["observedGeneration"].as_u64() == generation
                        && v["type"] == *kind
                        && v["status"] == "True"
                })
            })
        });
        let rejected = list(&route["status"]["parents"])
            .flat_map(|p| list(&p["conditions"]))
            .any(|v| {
                generation.is_some()
                    && v["observedGeneration"].as_u64() == generation
                    && (v["type"] == "Accepted" || v["type"] == "ResolvedRefs")
                    && v["status"] == "False"
            });
        for b in list(&route["spec"]["rules"]).flat_map(|rule| list(&rule["backendRefs"])) {
            let Some(s) = backend(c, b) else { continue };
            if !seen.insert(&s.id) {
                continue;
            }
            rows.push(json!({"service":s.id,"source":"Gateway API","kind":"route","name":name,"healthy":accepted && !rejected,"unhealthy":rejected,
                "text":if rejected{"HTTPRoute rejected or references unresolved for a parent"}else{"HTTPRoute references this service"}}));
        }
    }
    Some(rows)
}
