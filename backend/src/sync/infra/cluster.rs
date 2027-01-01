use super::*;
use std::{collections::BTreeSet, process::Stdio};
use tokio::process::Command;

// Single namespace, exact names for file mappings and Argo CD, no shell. Discard raw payloads after projection.
pub(super) async fn get(
    context: &str,
    namespace: &str,
    kind: &str,
    names: Vec<&str>,
) -> Option<Vec<Value>> {
    let mut child = Command::new("kubectl")
        .args([
            "--context",
            context,
            "--namespace",
            namespace,
            "--request-timeout=8s",
            "get",
            kind,
        ])
        .args(names)
        .args(["--ignore-not-found", "-o", "json"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let mut raw = Vec::new();
    child
        .stdout
        .take()?
        .take(8_000_001)
        .read_to_end(&mut raw)
        .await
        .ok()?;
    if raw.len() > 8_000_000 || !child.wait().await.ok()?.success() {
        return None;
    }
    if raw.is_empty() {
        return Some(vec![]);
    }
    let mut value: Value = serde_json::from_slice(&raw).ok()?;
    if value["items"].is_array() {
        return value["items"].as_array_mut().map(std::mem::take);
    }
    Some(vec![value])
}

fn local_name(config: &Config, value: &str) -> Option<String> {
    let value = value.trim();
    let endpoint = if value.contains("://") {
        url::Url::parse(value).ok()?
    } else {
        url::Url::parse(&format!("http://{value}")).ok()?
    };
    let host = endpoint.host_str()?.trim_end_matches('.');
    let (name, suffix) = host.split_once('.').unwrap_or((host, ""));
    if !suffix.is_empty()
        && !["", ".svc", ".svc.cluster.local"]
            .iter()
            .any(|s| suffix == format!("{}{s}", config.namespace))
    {
        return None;
    }
    Some(name.to_owned())
}

pub(super) fn project(
    config: &Config,
    service: &Mapping,
    workload: &Value,
    aliases: &std::collections::HashMap<&str, &str>,
    rows: &mut Vec<Value>,
) {
    resources::metadata(service, workload, "Kubernetes", rows);
    let mut deps = BTreeSet::new();
    let mut external = BTreeSet::new();
    let mut dependency = |name: &str| {
        if let Some(peer) = config.service(name) {
            deps.insert(&peer.id);
        } else if let Some(host) = aliases.get(name) {
            external.insert(*host);
        }
    };
    if let Some(names) = workload["metadata"]["annotations"]["span.dev/depends-on"].as_str() {
        for name in names.split(',') {
            dependency(name.trim());
        }
    }
    for container in workload["spec"]["template"]["spec"]["containers"]
        .as_array()
        .into_iter()
        .flatten()
    {
        for env in container["env"].as_array().into_iter().flatten() {
            let key = env["name"].as_str().unwrap_or("");
            if !["_HOST", "_URL", "_ENDPOINT", "_ADDR"]
                .iter()
                .any(|suffix| key.ends_with(suffix))
            {
                continue;
            }
            if let Some(name) = env["value"].as_str().and_then(|v| local_name(config, v)) {
                dependency(&name);
            }
        }
    }
    for host in external.into_iter().take(16) {
        rows.push(json!({"kind":"discovery","service":service.id,"source":"Kubernetes","text":"ExternalName referenced by Deployment","discovery":{"external":host,"dns":host}}));
    }
    for to in deps {
        if *to != service.id {
            rows.push(json!({"kind":"dependsOn","service":service.id,"to":to,"source":"Kubernetes","text":"Deployment configuration"}));
        }
    }
    let desired = workload["spec"]["replicas"].as_u64().unwrap_or(1);
    let ready = workload["status"]["availableReplicas"]
        .as_u64()
        .unwrap_or(0);
    let current = workload["status"]["observedGeneration"].as_u64().is_some()
        && workload["status"]["observedGeneration"] == workload["metadata"]["generation"];
    let text = if current {
        format!("{ready}/{desired} replicas available")
    } else {
        "Waiting for deployment status".to_owned()
    };
    rows.push(json!({"kind":"workload","service":service.id,"source":"Kubernetes","name":service.deployment,
        "text":text,"healthy":current && desired>0 && ready>=desired,"unhealthy":current && ready<desired}));
}
pub(super) async fn workloads(c: &Config) -> Option<Vec<Value>> {
    let names: Vec<_> = c
        .services
        .iter()
        .filter_map(|s| s.deployment.as_deref())
        .collect();
    if names.is_empty() {
        return Some(vec![]);
    }
    let objects = get(
        c.context.as_deref()?,
        &c.namespace,
        "deployments.apps",
        names,
    )
    .await?;
    let mut rows = vec![];
    for s in &c.services {
        let Some(name) = s.deployment.as_deref() else {
            continue;
        };
        if let Some(w) = objects
            .iter()
            .find(|v| v["metadata"]["name"] == name && v["metadata"]["namespace"] == c.namespace)
        {
            project(c, s, w, &Default::default(), &mut rows);
        } else {
            rows.push(json!({"kind":"gap","service":s.id,"source":"Kubernetes","text":"Deployment not found"}))
        }
    }
    Some(rows)
}
pub(super) async fn apps(c: &Config) -> Option<Vec<Value>> {
    let names: Vec<_> = c
        .services
        .iter()
        .filter_map(|s| s.application.as_deref())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    if names.is_empty() {
        return Some(vec![]);
    }
    let ns = c.argo_namespace.as_deref()?;
    let objects = get(c.context.as_deref()?, ns, "applications.argoproj.io", names).await?;
    let mut rows = vec![];
    for s in &c.services {
        let Some(name) = s.application.as_deref() else {
            continue;
        };
        let Some(app) = objects.iter().find(|v| {
            v["metadata"]["name"] == name
                && v["metadata"]["namespace"] == ns
                && v["spec"]["destination"]["namespace"] == c.namespace
        }) else {
            rows.push(json!({"kind":"gap","service":s.id,"source":"Argo CD","text":"Application or destination not matched"}));
            continue;
        };
        resources::metadata(s, app, "Argo CD", &mut rows);
        let status = &app["status"];
        let health = status["health"]["status"].as_str().unwrap_or("Unknown");
        let sync = status["sync"]["status"].as_str().unwrap_or("Unknown");
        let revision = status["sync"]["revision"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(12)
            .collect::<String>();
        rows.push(json!({"kind":"application","service":s.id,"source":"Argo CD","name":name,
            "text":format!("{health} · {sync} {revision}"),"healthy":health=="Healthy","unhealthy":matches!(health,"Degraded"|"Missing")}));
    }
    Some(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn config() -> Config {
        serde_json::from_value(json!({"namespace":"shop","context":"demo","environment":"Production","services":[
            {"id":"c","name":"checkout","deployment":"checkout"},{"id":"p","name":"payment"},{"id":"l","name":"ledger"}]})).unwrap()
    }
    #[test]
    fn service_scope_rejects_ambiguous_or_unbounded_reads() {
        let mut c = config();
        assert!(c.valid());
        c.services[1].name = "checkout".into();
        assert!(!c.valid());
        let mut c = config();
        c.services[0].deployment = Some("--all".into());
        assert!(!c.valid());
        c.services.clear();
        assert!(!c.valid());
    }

    #[test]
    fn reads_only_named_peers_without_exporting_workload_contents() {
        let c = config();
        let mut rows = vec![];
        let value = json!({"metadata":{"annotations":{"span.dev/depends-on":"ledger,unknown,checkout"},"generation":8},
            "spec":{"replicas":3,"template":{"spec":{"containers":[{"env":[
                {"name":"DB_URL","value":"http://payment.shop.svc.cluster.local:80/v1?private"},
                {"name":"TOKEN","value":"private"},
                {"name":"PRIVATE_URL","valueFrom":{"secretKeyRef":{"key":"private"}}}
            ]}]}}},"status":{"observedGeneration":8,"availableReplicas":1}});
        project(&c, &c.services[0], &value, &Default::default(), &mut rows);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0]["to"], "l");
        assert_eq!(rows[1]["to"], "p");
        assert_eq!(rows[2]["unhealthy"], true);
        assert!(!json!(rows).to_string().contains("private"));
        assert!(local_name(&c, "payment.other.svc").is_none());
        assert!(local_name(&c, "payment.example.org").is_none());
        assert!(local_name(&c, "postgres://payment:private@other.example.org").is_none());
    }
}
