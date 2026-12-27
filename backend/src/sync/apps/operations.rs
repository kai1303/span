use super::{
    model::{row, Options, Row},
    providers::{date, flag, list, read, str_at, Result, INVALID},
};
use chrono::DateTime;
use reqwest::Client;
use serde_json::Value;

pub async fn grafana(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let v = read(
        http.get(format!("{}/api/alertmanager/grafana/api/v2/alerts", o.site))
            .bearer_auth(key),
    )
    .await?;
    grafana_rows(&v, o)
}
fn grafana_rows(v: &Value, o: &Options) -> Result<Vec<Row>> {
    let [state, labels, links] = o.fields;
    let mut rows = vec![];
    for a in list(v, "")?.iter().take(50) {
        let name = a["labels"]["alertname"].as_str().ok_or(INVALID)?;
        let dashboard = str_at(a, "/annotations/__dashboardUid__");
        let url = if !links {
            String::new()
        } else if !dashboard.is_empty()
            && dashboard
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        {
            format!("{}/d/{dashboard}", o.site)
        } else {
            str_at(a, "/generatorURL").to_owned()
        };
        let mut tags = vec![flag(state, str_at(a, "/status/state"))];
        if labels {
            for k in ["service", "namespace", "job", "instance", "severity"] {
                if let Some(v) = a["labels"][k].as_str() {
                    tags.push(format!("{k}={v}"))
                }
            }
        }
        rows.push(row(name, tags, &url))
    }
    Ok(rows)
}

pub async fn pagerduty(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let request = |path: &str| {
        http.get(format!("https://api.pagerduty.com/{path}"))
            .header("Authorization", format!("Token token={key}"))
            .header("Accept", "application/vnd.pagerduty+json;version=2")
    };
    let mut rows = vec![];
    if o.fields[0] {
        let v = read(request("oncalls?limit=25&earliest=true")).await?;
        rows.extend(oncalls(&v)?);
    }
    if o.fields[1] || o.fields[2] {
        let v = read(request("incidents?limit=50&sort_by=created_at:desc")).await?;
        rows.extend(incidents(&v, o)?);
    }
    Ok(rows)
}
fn oncalls(v: &Value) -> Result<Vec<Row>> {
    Ok(list(v, "/oncalls")?
        .iter()
        .map(|c| {
            row(
                str_at(c, "/user/summary"),
                vec![
                    "On call".into(),
                    str_at(c, "/schedule/summary").into(),
                    str_at(c, "/escalation_policy/summary").into(),
                    date(str_at(c, "/end")),
                ],
                str_at(c, "/schedule/html_url"),
            )
        })
        .collect())
}
fn incidents(v: &Value, o: &Options) -> Result<Vec<Row>> {
    let mut rows = vec![];
    for i in list(v, "/incidents")? {
        let mut detail = vec![
            str_at(i, "/service/summary").into(),
            str_at(i, "/status").into(),
            flag(o.fields[1], str_at(i, "/urgency")),
            flag(o.fields[1], str_at(i, "/priority/summary")),
        ];
        if o.fields[2] {
            if let (Ok(start), Ok(end)) = (
                DateTime::parse_from_rfc3339(str_at(i, "/created_at")),
                DateTime::parse_from_rfc3339(str_at(i, "/resolved_at")),
            ) {
                detail.push(format!("Resolved in {} min", (end - start).num_minutes()))
            } else if !o.fields[1] {
                continue;
            }
        }
        rows.push(row(str_at(i, "/title"), detail, str_at(i, "/html_url")));
    }
    Ok(rows)
}

#[test]
fn maps_grafana_alerts_and_pagerduty_records() {
    use serde_json::json;
    let mut o = super::model::sample();
    o.site = "https://demo.grafana.net".into();
    let alerts=grafana_rows(&json!([{"labels":{"alertname":"Latency","service":"checkout"},"annotations":{"__dashboardUid__":"abc"},"status":{"state":"active"}}]),&o).unwrap();
    assert!(alerts[0].detail.contains("checkout"));
    assert_eq!(alerts[0].url, "https://demo.grafana.net/d/abc");
    assert_eq!(
        oncalls(&json!({"oncalls":[{"user":{"summary":"Alex"}}]})).unwrap()[0].title,
        "Alex"
    );
    let r=incidents(&json!({"incidents":[{"title":"Down","created_at":"2026-01-01T10:00:00Z","resolved_at":"2026-01-01T10:03:00Z"}]}),&o).unwrap();
    assert!(r[0].detail.contains("3 min"));
}
