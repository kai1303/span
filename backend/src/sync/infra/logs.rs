// Aggregate at the source. No message, line, arbitrary label or exception payload leaves the reader.
use super::{signals::*, *};

pub(super) async fn read(c: &Config, r: &Reader) -> Rows {
    let mut totals = std::collections::BTreeMap::new();
    let mut project = |service: &Value, count: &Value, label: &Value| -> Option<()> {
        let Some(s) = service.as_str().and_then(|name| c.service(name)) else {
            return Some(());
        };
        let n = count.as_u64().or_else(|| count.as_str()?.parse().ok())?;
        if n > 0 {
            let label = match label
                .as_str()
                .unwrap_or_default()
                .to_ascii_lowercase()
                .as_str()
            {
                "timeout" | "deadline_exceeded" | "etimedout" => "timeout",
                "connection_refused" | "econnrefused" => "connection refused",
                "oom" | "oomkilled" | "out_of_memory" => "out of memory",
                "connection_pool_exhausted" => "connection pool exhausted",
                "enospc" | "storage_full" | "disk_full" => "storage full",
                "http_5xx" | "5xx" => "HTTP 5xx",
                _ => "",
            };
            let total = totals.entry((s.id.clone(), label)).or_insert(0u64);
            *total = total.checked_add(n)?;
        }
        Some(())
    };
    let ns = &c.namespace;
    if r.provider == "Loki" {
        let q = format!(
            r#"sum by (service, error_type) (count_over_time({{namespace="{ns}",level=~"(?i)error|fatal|panic"}}[5m]))"#
        );
        let value = json_body(r.get("/loki/api/v1/query")?.query(&[("query", q)])).await?;
        if value["status"] != "success" || value["data"]["resultType"] != "vector" {
            return None;
        }
        for item in value["data"]["result"].as_array()? {
            project(
                &item["metric"]["service"],
                &item["value"][1],
                &item["metric"]["error_type"],
            )?;
        }
    } else {
        let q = format!(
            r#"_time:5m namespace:="{ns}" level:~"(?i)^(error|fatal|panic)$" | stats by (service, error_type) count() as errors"#
        );
        let bytes = body(r.get("/select/logsql/query")?.query(&[("query", q)])).await?;
        for item in serde_json::Deserializer::from_slice(&bytes).into_iter::<Value>() {
            let item = item.ok()?;
            if item.get("errors").is_none() {
                return None;
            }
            project(&item["service"], &item["errors"], &item["error_type"])?;
        }
    }
    Some(
        totals
            .into_iter()
            .map(|((service, label), n)| {
                let noun = if n == 1 { "error log" } else { "error logs" };
                let suffix = if label.is_empty() {
                    String::new()
                } else {
                    format!(" · {label}")
                };
                json!({"service":service,"source":r.provider,"kind":"alert","unhealthy":true,
              "text":format!("{n} {noun} in the last 5 minutes{suffix}")})
            })
            .collect(),
    )
}
