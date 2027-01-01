// Project OTLP JSON in memory. A trace can contain services from multiple namespaces.
// Only follow a parent reference inside the same trace and verified namespace.
use super::{signals::*, *};
use std::collections::{BTreeMap, BTreeSet};

fn attribute<'a>(resource: &'a Value, key: &str) -> Option<&'a str> {
    resource["attributes"]
        .as_array()?
        .iter()
        .find(|a| a["key"] == key)?["value"]["stringValue"]
        .as_str()
}
fn nanos(v: &Value) -> Option<i64> {
    v.as_i64().or_else(|| v.as_str()?.parse().ok())
}
#[derive(Default)]
struct Sample {
    edges: BTreeSet<(String, String)>,
    counts: BTreeMap<String, (usize, usize, usize, i64)>,
    limited: bool,
    resources: BTreeMap<(String, String), Value>,
    seen: HashSet<(String, String)>,
}
impl Sample {
    fn project(&mut self, c: &Config, data: &Value, at: i64) -> Option<()> {
        let mut spans = BTreeMap::new();
        let groups = data
            .get("resourceSpans")
            .or_else(|| data.get("batches"))?
            .as_array()?;
        for group in groups {
            let res = &group["resource"];
            if attribute(res, "k8s.namespace.name") != Some(c.namespace.as_str()) {
                continue;
            }
            let Some(svc) = attribute(res, "service.name").and_then(|n| c.service(n)) else {
                continue;
            };
            for scope in group
                .get("scopeSpans")
                .or_else(|| group.get("instrumentationLibrarySpans"))?
                .as_array()?
            {
                for span in scope["spans"].as_array()? {
                    let (Some(trace), Some(id), Some(start), Some(end)) = (
                        span["traceId"].as_str(),
                        span["spanId"].as_str(),
                        nanos(&span["startTimeUnixNano"]),
                        nanos(&span["endTimeUnixNano"]),
                    ) else {
                        continue;
                    };
                    if trace.is_empty()
                        || id.is_empty()
                        || start < (at - 300000) * 1_000_000
                        || end < start
                        || end > (at + 5000) * 1_000_000
                    {
                        continue;
                    }
                    let key = (trace, id);
                    if spans.insert(key, (&svc.id, span)).is_some() {
                        return None;
                    }
                    if self.seen.insert((trace.to_owned(), id.to_owned())) {
                        {
                            let mut data = json!({});
                            let field = |v, key| attribute(v, key).and_then(resources::identifier);
                            if let Some(pod) = field(res, "k8s.pod.name") {
                                data["pod"] = json!(pod);
                                data["node"] = json!(field(res, "k8s.node.name"));
                                if let Some(container) = field(res, "k8s.container.name") {
                                    data["runtimeContainer"] = json!(container);
                                }
                            }
                            if let Some(queue) = field(span, "messaging.destination.name") {
                                match attribute(span, "messaging.operation.type")
                                    .or_else(|| attribute(span, "messaging.operation"))
                                {
                                    Some("publish" | "send") => data["publishes"] = json!([queue]),
                                    Some("receive" | "process") => {
                                        data["consumes"] = json!([queue])
                                    }
                                    _ => {}
                                }
                            }
                            if matches!(
                                attribute(span, "db.system.name")
                                    .or_else(|| attribute(span, "db.system")),
                                Some("redis" | "memcached")
                            ) {
                                if let Some(host) = field(span, "server.address") {
                                    data["cache"] = json!(host);
                                }
                            }
                            if data != json!({}) {
                                let key = (svc.id.clone(), data.to_string());
                                if self.resources.len() < 500 {
                                    self.resources.insert(key, data);
                                } else if !self.resources.contains_key(&key) {
                                    self.limited = true;
                                }
                            }
                        }
                        let n = self.counts.entry(svc.id.clone()).or_default();
                        n.0 += 1;
                        n.3 = n.3.max(start / 1_000_000);
                        let code = &span["status"]["code"];
                        if code == 2 || code == "STATUS_CODE_ERROR" {
                            n.1 += 1;
                        }
                        if end - start >= 1_000_000_000 {
                            n.2 += 1;
                        }
                    }
                }
            }
        }
        for ((trace, _), (child, span)) in &spans {
            let Some(parent) = span["parentSpanId"].as_str() else {
                continue;
            };
            if let Some((caller, _)) = spans.get(&(*trace, parent)) {
                if caller != child {
                    self.edges.insert((caller.to_string(), child.to_string()));
                }
            }
        }
        Some(())
    }
    fn rows(self, source: &str) -> Vec<Value> {
        let mut rows = Vec::new();
        if self.limited {
            rows.push(json!({"kind":"limited","source":source}));
        }
        for ((id, _), data) in self.resources {
            rows.push(json!({"kind":"discovery","source":source,"service":id,"text":"Sampled span metadata","discovery":data}));
        }
        for (caller, child) in self.edges {
            rows.push(json!({"kind":"dependsOn","source":source,"service":caller,"to":child,"text":"Parent and child spans in a sampled trace"}));
        }
        for (id, (n, errors, slow, latest)) in self.counts {
            let noun = if n == 1 { "span" } else { "spans" };
            // A single long-running span is context. Flag repeated slow samples only.
            let issue = errors > 0 || (slow >= 3 && slow * 2 >= n);
            rows.push(json!({"kind":if issue{"alert"}else{"trace"},"source":source,"service":id,"unhealthy":issue,"healthy":errors==0 && slow==0,"sampleAt":latest,
                "text":format!("{n} sampled {noun} · {errors} failed · {slow} took at least 1 s")}));
        }
        rows
    }
}
pub(super) async fn read(c: &Config, r: &Reader, at: i64) -> Rows {
    let mut sample = Sample::default();
    if r.provider == "Tempo" {
        let search = json_body(r.get("/api/search")?.query(&[
            (
                "q",
                format!(r#"{{ resource.k8s.namespace.name = "{}" }}"#, c.namespace),
            ),
            ("start", (at / 1000 - 300).to_string()),
            ("end", (at / 1000).to_string()),
            ("limit", "8".to_owned()),
        ]))
        .await?;
        let mut requests = tokio::task::JoinSet::new();
        for result in search["traces"].as_array()?.iter().take(8) {
            let id = result["traceID"].as_str()?;
            if !matches!(id.len(), 16 | 32) || !id.bytes().all(|v| v.is_ascii_hexdigit()) {
                return None;
            }
            requests.spawn(json_body(r.get(&format!("/api/traces/{id}"))?));
        }
        while let Some(result) = requests.join_next().await {
            sample.project(c, &result.ok()??, at)?;
        }
    } else {
        let entry = r.entry_service.as_deref()?;
        c.service(entry)?;
        let iso = |ms| chrono::DateTime::<Utc>::from_timestamp_millis(ms).map(|d| d.to_rfc3339());
        let response = json_body(r.get("/api/v3/traces")?.query(&[
            ("query.serviceName", entry.to_owned()),
            ("query.startTimeMin", iso(at - 300000)?),
            ("query.startTimeMax", iso(at)?),
            ("query.searchDepth", "8".to_owned()),
        ]))
        .await?;
        sample.project(c, &response["result"], at)?;
    }
    Some(sample.rows(&r.provider))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn excludes_stale_spans_and_does_not_link_ids_across_traces() {
        let c:Config=serde_json::from_value(json!({"namespace":"shop","environment":"Production","services":[{"name":"front","id":"a"},{"name":"ledger","id":"b"}]})).unwrap();
        let group = |name: &str, spans: Value| {
            json!({
                "resource":{"attributes":[{"key":"k8s.namespace.name","value":{"stringValue":"shop"}},{"key":"service.name","value":{"stringValue":name}}]},
                "scopeSpans":[{"spans":spans}]
            })
        };
        let mut s = Sample::default();
        s.project(&c,&json!({"resourceSpans":[
            group("front",json!([{"traceId":"A","spanId":"1","startTimeUnixNano":"599000000000","endTimeUnixNano":"600000000000"}])),
            group("ledger",json!([
                {"traceId":"B","spanId":"2","parentSpanId":"1","startTimeUnixNano":"599000000000","endTimeUnixNano":"600000000000"},
                {"traceId":"A","spanId":"3","parentSpanId":"1","startTimeUnixNano":"100000000000","endTimeUnixNano":"101000000000","status":{"code":2}}
            ]))
        ]}),600000).unwrap();
        let rows = s.rows("Tempo");
        assert_eq!(rows.len(), 2);
        assert!(rows
            .iter()
            .all(|row| row["kind"] == "trace" && row["unhealthy"] == false));
    }
    #[test]
    fn repeated_slow_samples_trigger_a_lead() {
        let mut sample = Sample::default();
        sample.counts.insert("checkout".into(), (5, 0, 3, 1000));
        assert_eq!(sample.rows("Jaeger")[0]["unhealthy"], true);
    }
}
