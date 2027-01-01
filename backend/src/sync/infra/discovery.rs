// The operator selects a context and a namespace. Register only Kubernetes Services,
// using selector matches to enrich them without creating records for arbitrary pods.
use super::*;
use crate::model::{Outcome, Problem};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

#[derive(Deserialize, Serialize, Clone)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Setup {
    pub context: String,
    pub namespace: String,
    pub environment: String,
    argo_namespace: Option<String>,
    metrics_url: Option<String>,
    pub paused: bool,
    register_services: bool,
    #[serde(default)]
    investigation: signals::Sources,
}
impl Setup {
    pub fn endpoints(&self) -> impl Iterator<Item = &str> {
        self.metrics_url
            .as_deref()
            .into_iter()
            .chain(self.investigation.endpoints())
    }
    pub fn validate(&self) -> Outcome<()> {
        self.investigation.validate()?;
        if !self.register_services
            || !valid_name(&self.namespace)
            || !matches!(
                self.environment.as_str(),
                "Production" | "Staging" | "Development"
            )
            || self.context.trim().is_empty()
            || self.context.trim() != self.context
            || self.context.starts_with('-')
            || self.context.len() > 256
            || self.context.chars().any(char::is_control)
            || self
                .argo_namespace
                .as_deref()
                .is_some_and(|n| !valid_name(n))
        {
            return Err(Problem::invalid(
                "Check the context, namespace, environment and registration consent.",
            ));
        }
        if let Some(base) = &self.metrics_url {
            let invalid = || {
                Problem::invalid("Use a loopback metrics URL or the exact SPAN_METRICS_URL set on the API. Credentials and query strings are not allowed.")
            };
            let url = url::Url::parse(base).map_err(|_| invalid())?;
            let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"))
                && matches!(url.port(), Some(8428 | 8481 | 9090));
            let allowed = std::env::var("SPAN_METRICS_URL").as_deref() == Ok(base.as_str())
                && url.scheme() == "https";
            if base.len() > 512
                || !matches!(url.scheme(), "http" | "https")
                || (!local && !allowed)
                || url.query().is_some()
                || url.fragment().is_some()
                || !url.username().is_empty()
                || url.password().is_some()
            {
                return Err(invalid());
            }
        }
        Ok(())
    }
}
pub struct Registration {
    pub id: String,
    pub name: String,
    pub team: String,
}
fn selected<'a>(service: &Value, deployments: &'a [Value]) -> Option<&'a Value> {
    let selector = service["spec"]["selector"]
        .as_object()
        .filter(|map| !map.is_empty())?;
    let mut found = deployments.iter().filter(|d| {
        let labels = &d["spec"]["template"]["metadata"]["labels"];
        selector
            .iter()
            .all(|(k, v)| v.is_string() && labels[k] == *v)
    });
    let first = found.next()?;
    found.next().is_none().then_some(first)
}
fn unique<'a>(values: impl Iterator<Item = &'a str>) -> Option<String> {
    let set = values.collect::<BTreeSet<_>>();
    (set.len() == 1).then(|| set.first().unwrap().to_string())
}
fn owner(service: &Value, deployment: Option<&Value>) -> String {
    let team = unique(std::iter::once(service).chain(deployment).flat_map(|v| {
        let labels = &v["metadata"]["labels"];
        ["span.dev/team", "team", "owner"]
            .into_iter()
            .filter_map(move |key| labels[key].as_str())
    }));
    team.filter(|s| {
        !s.is_empty()
            && s.len() <= 63
            && s.as_bytes()[0].is_ascii_alphanumeric()
            && s.as_bytes()[s.len() - 1].is_ascii_alphanumeric()
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b))
    })
    .unwrap_or_else(|| "Unassigned".into())
}
fn application(service: &Value, deployment: Option<&Value>) -> Option<String> {
    unique(std::iter::once(service).chain(deployment).flat_map(|v| {
        let meta = &v["metadata"];
        [
            meta["labels"]["argocd.argoproj.io/instance"].as_str(),
            meta["annotations"]["argocd.argoproj.io/tracking-id"]
                .as_str()
                .and_then(|s| s.split_once(':').map(|(n, _)| n)),
        ]
        .into_iter()
        .flatten()
    }))
    .filter(|s| valid_name(s))
}

pub async fn discover(setup: &Setup) -> Option<(Value, Vec<Registration>)> {
    setup.validate().ok()?;
    let at = Utc::now().timestamp_millis();
    let ns = &setup.namespace;
    let (services, deployments) = tokio::join!(
        cluster::get(&setup.context, ns, "services", vec![]),
        cluster::get(&setup.context, ns, "deployments.apps", vec![])
    );
    let services = services?;
    let deployments = deployments?;
    let scoped = |v: &Value| v["metadata"]["namespace"] == *ns;
    let workloads = deployments.into_iter().filter(scoped).collect::<Vec<_>>();
    let aliases = services
        .iter()
        .filter(|s| scoped(s) && s["spec"]["type"] == "ExternalName")
        .filter_map(|s| {
            Some((
                s["metadata"]["name"].as_str()?,
                resources::identifier(s["spec"]["externalName"].as_str()?)?,
            ))
        })
        .collect();
    let mut mappings = vec![];
    let mut registrations = vec![];
    let mut rows = vec![];
    let mut selected_workloads = vec![];
    for service in services
        .iter()
        .filter(|s| scoped(s) && s["spec"]["type"] != "ExternalName")
    {
        let name = service["metadata"]["name"].as_str()?;
        if !valid_name(name) || name == "kubernetes" {
            continue;
        }
        if mappings.len() == 100 {
            return None;
        }
        let key = serde_json::to_vec(&(&setup.context, ns, name)).ok()?;
        let id = format!("k8s-{}", &format!("{:x}", Sha256::digest(key))[..24]);
        let dep = selected(service, &workloads);
        let mapping = Mapping {
            id: id.clone(),
            name: name.into(),
            deployment: dep
                .and_then(|d| d["metadata"]["name"].as_str())
                .map(str::to_owned),
            application: setup
                .argo_namespace
                .as_ref()
                .and_then(|_| application(service, dep)),
        };
        registrations.push(Registration {
            id,
            name: name.into(),
            team: owner(service, dep),
        });
        resources::metadata(&mapping, service, "Kubernetes", &mut rows);
        if service["spec"]["type"] == "LoadBalancer" {
            let hosts = resources::balancers(service);
            if !hosts.is_empty() {
                rows.push(json!({"service":mapping.id,"source":"Kubernetes","kind":"discovery","text":"LoadBalancer service","discovery":{"balancers":hosts}}));
            }
        }
        mappings.push(mapping);
        selected_workloads.push(dep);
    }
    let c = Config {
        context: Some(setup.context.clone()),
        namespace: ns.clone(),
        environment: setup.environment.clone(),
        argo_namespace: setup.argo_namespace.clone(),
        metrics_url: setup.metrics_url.clone(),
        services: mappings,
        investigation: setup.investigation.clone(),
    };
    let complete = resources::replicas(&c, &selected_workloads, &mut rows).await;
    for (service, workload) in c.services.iter().zip(selected_workloads) {
        if let Some(deployment) = workload {
            cluster::project(&c, service, deployment, &aliases, &mut rows);
        } else {
            rows.push(json!({"kind":"gap","service":service.id,"source":"Kubernetes","text":"No unique Deployment selector match"}));
        }
    }
    let mut report = observe(&c, at, async { Some(rows) }).await;
    if !complete {
        report["missing"]
            .as_array_mut()?
            .push(json!("Pod and ReplicaSet inventory"));
    }
    if c.argo_namespace.is_some()
        && !c.services.is_empty()
        && c.services.iter().all(|s| s.application.is_none())
    {
        report["missing"]
            .as_array_mut()?
            .push(json!("Argo CD tracking metadata"));
    }
    Some((report, registrations))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_explicit_scope_consent_and_safe_metrics_location() {
        let settings = json!({"context":"test", "namespace":"shop","environment":"Staging","paused":false,"registerServices":true,"metricsUrl":"http://127.0.0.1:8428"});
        let valid = |value| {
            serde_json::from_value::<Setup>(value)
                .unwrap()
                .validate()
                .is_ok()
        };
        assert!(valid(settings.clone()));
        for (field, value) in [
            ("context", json!(" --all")),
            ("namespace", json!("")),
            ("argoNamespace", json!("--help")),
            ("registerServices", json!(false)),
            ("metricsUrl", json!("http://127.0.0.1:5187")),
            ("metricsUrl", json!("http://u:password@localhost:8428")),
            ("metricsUrl", json!("http://localhost:8428?token=abc")),
        ] {
            let mut changed = settings.clone();
            changed[field] = value;
            assert!(!valid(changed));
        }
    }
    #[test]
    fn matches_all_selector_labels_and_requires_unambiguous_ownership() {
        let mut svc = json!({"spec":{"selector":{"app":"checkout","role":"api"}}});
        let dep = json!({"metadata":{"labels":{"span.dev/team":"Payments"},"annotations":{"argocd.argoproj.io/tracking-id":"shop:apps/Deployment:shop/checkout"}},"spec":{"template":{"metadata":{"labels":{"app":"checkout","role":"api","version":"a"}}}}});
        let other =
            json!({"spec":{"template":{"metadata":{"labels":{"app":"checkout","role":"worker"}}}}});
        let list = [dep.clone(), other];
        let found = selected(&svc, &list);
        assert_eq!(found, Some(&dep));
        assert_eq!(owner(&svc, found), "Payments");
        assert_eq!(application(&svc, found).as_deref(), Some("shop"));
        assert!(selected(&svc, &[dep.clone(), dep.clone()]).is_none());
        assert_eq!(owner(&svc, None), "Unassigned");
        svc["metadata"] = json!({"labels":{"owner":"Payments","team":"Billing"}});
        assert_eq!(owner(&svc, found), "Unassigned");
        svc["metadata"] = json!({"labels":{"owner":"-invalid"}});
        assert_eq!(owner(&svc, None), "Unassigned");
        svc["spec"]["selector"] = json!({});
        assert!(selected(&svc, &list).is_none());
    }
}
