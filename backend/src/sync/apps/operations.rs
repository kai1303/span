use super::{
    model::{row, Options, Row},
    providers::{date, flag, list, read, str_at, Result, AUTH, INVALID},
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
            for k in [
                "service",
                "namespace",
                "cluster",
                "job",
                "instance",
                "severity",
                "slo",
                "sla",
                "error_budget",
                "on_call_rotation",
            ] {
                if let Some(v) = a["labels"][k].as_str().filter(|v| {
                    !v.contains('·')
                        && (!matches!(k, "slo" | "sla" | "error_budget" | "on_call_rotation")
                            || (v.len() <= 120
                                && v.bytes()
                                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))))
                }) {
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

pub async fn sentry(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let v = read(
        http.get(format!(
            "https://sentry.io/api/0/organizations/{}/issues/",
            o.project
        ))
        .query(&[("query", "is:unresolved"), ("limit", "25")])
        .bearer_auth(key),
    )
    .await?;
    sentry_rows(&v, o)
}

fn sentry_rows(v: &Value, o: &Options) -> Result<Vec<Row>> {
    let mut rows = Vec::new();
    for issue in list(v, "")?.iter().take(25) {
        let title = issue["title"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(INVALID)?;
        let project = issue["project"]["name"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(INVALID)?;
        let level = issue["level"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(INVALID)?;
        let last_seen = issue["lastSeen"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(INVALID)?;
        let link = str_at(issue, "/permalink");
        let safe = url::Url::parse(link).ok().is_some_and(|u| {
            u.scheme() == "https"
                && u.port_or_known_default() == Some(443)
                && u.host_str().is_some_and(|host| {
                    if host == "sentry.io" {
                        u.path()
                            .starts_with(&format!("/organizations/{}/issues/", o.project))
                            || u.path().starts_with(&format!("/{}/", o.project))
                                && u.path().contains("/issues/")
                    } else {
                        host == format!("{}.sentry.io", o.project)
                            && (u.path().starts_with("/issues/")
                                || u.path()
                                    .starts_with(&format!("/organizations/{}/issues/", o.project)))
                    }
                })
                && u.username().is_empty()
                && u.password().is_none()
        });
        let mut detail = Vec::new();
        if o.fields[1] {
            detail.push(format!("{} · {}", project, level));
        }
        if o.fields[2] {
            detail.push(date(last_seen));
        }
        rows.push(row(
            if o.fields[0] { title } else { "Sentry issue" },
            detail,
            if safe { link } else { "" },
        ));
    }
    Ok(rows)
}

pub async fn datadog(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let (api, application): (String, String) = serde_json::from_str(key).map_err(|_| AUTH)?;
    if api.is_empty() || application.is_empty() {
        return Err(AUTH);
    }
    let v = read(
        http.get("https://api.datadoghq.com/api/v1/monitor")
            .query(&[("page", "0"), ("page_size", "25")])
            .header("DD-API-KEY", api)
            .header("DD-APPLICATION-KEY", application),
    )
    .await?;
    datadog_rows(&v, o)
}

fn datadog_rows(v: &Value, o: &Options) -> Result<Vec<Row>> {
    let mut rows = Vec::new();
    for monitor in list(v, "")?.iter().take(25) {
        let id = monitor["id"].as_u64().ok_or(INVALID)?;
        let name = monitor["name"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(INVALID)?;
        let state = monitor["overall_state"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(INVALID)?;
        let url = if o.fields[2] {
            format!("https://app.datadoghq.com/monitors/{id}")
        } else {
            String::new()
        };
        rows.push(row(
            if o.fields[0] { name } else { "Datadog monitor" },
            if o.fields[1] {
                vec![state.into()]
            } else {
                vec![]
            },
            &url,
        ));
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
    let alerts=grafana_rows(&json!([{"labels":{"alertname":"Latency","service":"checkout","cluster":"east","slo":"checkout-availability","sla":"forbidden · service=other"},"annotations":{"__dashboardUid__":"abc"},"status":{"state":"active"}}]),&o).unwrap();
    assert!(alerts[0].detail.contains("slo=checkout-availability"));
    assert!(!alerts[0].detail.contains("forbidden"));
    assert!(alerts[0].detail.contains("checkout"));
    assert!(alerts[0].detail.contains("cluster=east"));
    assert_eq!(alerts[0].url, "https://demo.grafana.net/d/abc");
    assert_eq!(
        oncalls(&json!({"oncalls":[{"user":{"summary":"Alex"}}]})).unwrap()[0].title,
        "Alex"
    );
    let r=incidents(&json!({"incidents":[{"title":"Down","created_at":"2026-01-01T10:00:00Z","resolved_at":"2026-01-01T10:03:00Z"}]}),&o).unwrap();
    assert!(r[0].detail.contains("3 min"));
}

#[test]
fn maps_only_safe_sentry_and_datadog_links_and_caps_rows() {
    use serde_json::json;
    let issue = |link: &str| json!({"title":"Issue","project":{"name":"web"},"level":"error","lastSeen":"2026-01-02T03:04:05Z","permalink":link});
    let sentry = Value::Array(vec![
        issue("https://acme.sentry.io/organizations/acme/issues/1/"),
        issue("https://sentry.io/acme/web/issues/1/"),
        issue("https://sentry.io/organizations/acme/issues/1/"),
        issue("https://other.sentry.io/organizations/acme/issues/1/"),
        issue("https://user:pw@acme.sentry.io/organizations/acme/issues/1/"),
        issue("https://acme.sentry.io:444/organizations/acme/issues/1/"),
        issue("https://acme.sentry.io/organizations/acme/projects/1/"),
    ]);
    let mut options = super::model::sample();
    options.project = "acme".into();
    options.fields = [true, true, true];
    let rows = sentry_rows(&sentry, &options).unwrap();
    assert_eq!(
        rows[0].url,
        "https://acme.sentry.io/organizations/acme/issues/1/"
    );
    assert_eq!(rows[1].url, "https://sentry.io/acme/web/issues/1/");
    assert_eq!(
        rows[2].url,
        "https://sentry.io/organizations/acme/issues/1/"
    );
    for row in &rows[3..] {
        assert!(row.url.is_empty());
    }
    let mut tenant = options.clone();
    tenant.project = "demo-org".into();
    assert_eq!(
        sentry_rows(
            &json!([issue("https://demo-org.sentry.io/issues/5042/")]),
            &tenant
        )
        .unwrap()[0]
            .url,
        "https://demo-org.sentry.io/issues/5042/"
    );
    assert!(sentry_rows(
        &json!([issue(
            "https://acme.sentry.io:444/organizations/acme/issues/1/"
        )]),
        &options
    )
    .unwrap()[0]
        .url
        .is_empty());
    assert!(!sentry_rows(
        &json!([issue(
            "https://acme.sentry.io:443/organizations/acme/issues/1/"
        )]),
        &options
    )
    .unwrap()[0]
        .url
        .is_empty());
    let mut sentry_hidden = options.clone();
    sentry_hidden.fields = [false, false, false];
    let rows = sentry_rows(&sentry, &sentry_hidden).unwrap();
    assert_eq!(rows[0].title, "Sentry issue");
    assert!(rows[0].detail.is_empty());
    let monitors = json!([{"id":42,"name":"API","overall_state":"Alert"}]);
    let rows = datadog_rows(&monitors, &options).unwrap();
    assert_eq!(rows[0].url, "https://app.datadoghq.com/monitors/42");
    let mut hidden = options.clone();
    hidden.fields = [false, false, false];
    let rows = datadog_rows(&monitors, &hidden).unwrap();
    assert_eq!(rows[0].title, "Datadog monitor");
    assert!(rows[0].detail.is_empty() && rows[0].url.is_empty());
    let mut many = Vec::new();
    for id in 0..30 {
        many.push(json!({"id":id,"name":"API","overall_state":"OK"}));
    }
    assert_eq!(
        datadog_rows(&Value::Array(many), &options).unwrap().len(),
        25
    );
    let issues = (0..30).map(|id| json!({"title":format!("Issue {id}"),"project":{"name":"web"},"level":"error","lastSeen":"2026-01-02","permalink":format!("https://sentry.io/organizations/acme/issues/{id}/")})).collect();
    assert_eq!(
        sentry_rows(&Value::Array(issues), &options).unwrap().len(),
        25
    );
    assert!(sentry_rows(&json!([{"title":"bad"}]), &options).is_err());
}
