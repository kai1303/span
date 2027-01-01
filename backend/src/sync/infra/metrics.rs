use super::*;
use reqwest::{Client, Url};

// A local forwarding proxy can supply authentication without putting credentials in Span.
async fn query(http: &Client, url: &Url, expression: String) -> Option<Vec<Value>> {
    let mut response = http
        .get(url.clone())
        .query(&[("query", expression)])
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > 2_000_000 {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    let mut value: Value = serde_json::from_slice(&bytes).ok()?;
    if value["status"] != "success" || value["data"]["resultType"] != "vector" {
        return None;
    }
    value["data"]["result"].as_array_mut().map(std::mem::take)
}

pub(super) async fn read(c: &Config) -> Option<Vec<Value>> {
    let Some(base) = &c.metrics_url else {
        return Some(vec![]);
    };
    let url = Url::parse(&format!("{}/api/v1/query", base.trim_end_matches('/'))).ok()?;
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !(url.scheme() == "https"
            || (url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))))
    {
        return None;
    }
    let http = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .ok()?;
    let ns = &c.namespace;
    let (links, alerts, down) = tokio::join!(
        query(
            &http,
            &url,
            format!(
                r#"sum by (client,server) (increase(traces_service_graph_request_total{{namespace="{ns}"}}[5m])) > 0"#
            )
        ),
        query(
            &http,
            &url,
            format!(
                r#"max by (service,alertname,slo,sla,error_budget,on_call_rotation) (ALERTS{{namespace="{ns}",alertstate="firing"}}) > 0"#
            )
        ),
        query(
            &http,
            &url,
            format!(r#"max by (service) (up{{namespace="{ns}"}}) == 0"#)
        )
    );
    let mut rows = vec![];
    for sample in links? {
        let m = &sample["metric"];
        if let (Some(a), Some(b)) = (
            m["client"].as_str().and_then(|n| c.service(n)),
            m["server"].as_str().and_then(|n| c.service(n)),
        ) {
            if a.id != b.id {
                rows.push(json!({"kind":"dependsOn","service":a.id,"to":b.id,"source":"VictoriaMetrics","text":"Requests observed in the last 5 minutes"}))
            }
        }
    }
    for (samples, firing) in [(alerts?, true), (down?, false)] {
        for sample in samples {
            let m = &sample["metric"];
            let Some(service) = m["service"].as_str().and_then(|n| c.service(n)) else {
                continue;
            };
            let text = if firing {
                m["alertname"]
                    .as_str()?
                    .chars()
                    .take(120)
                    .collect::<String>()
            } else {
                "All scrape targets down".into()
            };
            let label = |key: &str| m[key].as_str().and_then(resources::identifier);
            rows.push(json!({"discovery":{"slo":label("slo"),"sla":label("sla"),"budget":label("error_budget"),"rotation":label("on_call_rotation")},"kind":"alert","service":service.id,"source":"VictoriaMetrics","text":text,"unhealthy":true}));
        }
    }
    Some(rows)
}
