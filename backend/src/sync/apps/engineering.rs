use super::{
    model::{row, Options, Row},
    providers::{date, flag, list, read, str_at, Result, INVALID},
};
use reqwest::Client;
use serde_json::Value;

pub async fn gitlab(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let mut rows = vec![];
    for (enabled, state) in [(o.fields[0], "opened"), (o.fields[1], "merged")] {
        if !enabled {
            continue;
        }
        let url = format!(
            "https://gitlab.com/api/v4/projects/{}/merge_requests",
            o.project
        );
        let data = read(http.get(url).header("PRIVATE-TOKEN", key).query(&[
            ("scope", "all"),
            ("state", state),
            ("order_by", "updated_at"),
            ("sort", "desc"),
            (
                "per_page",
                if o.fields[0] && o.fields[1] { "3" } else { "6" },
            ),
        ]))
        .await?;
        rows.extend(merge_requests(&data, o, state)?);
    }
    Ok(rows)
}
fn merge_requests(data: &Value, o: &Options, state: &str) -> Result<Vec<Row>> {
    list(data, "")?
        .iter()
        .take(6)
        .map(|mr| {
            if mr["project_id"].as_i64() != o.project.parse::<i64>().ok() || mr["state"] != state {
                return Err(INVALID);
            }
            let id = mr["iid"].as_u64().ok_or(INVALID)?;
            let mut r = row(
                &format!("!{id} {}", mr["title"].as_str().ok_or(INVALID)?),
                vec![
                    if state == "merged" {
                        "Merged"
                    } else if mr["draft"] == true {
                        "Draft"
                    } else {
                        "Open"
                    }
                    .into(),
                    date(str_at(
                        mr,
                        if state == "merged" {
                            "/merged_at"
                        } else {
                            "/updated_at"
                        },
                    )),
                    str_at(mr, "/author/username").into(),
                ],
                str_at(mr, "/web_url"),
            );
            if o.fields[2] {
                r.body = str_at(mr, "/description").chars().take(1400).collect();
            }
            Ok(r)
        })
        .collect()
}

// Only visible text nodes. Never traverse embedded attributes, media or link targets.
pub(super) fn adf(doc: &Value) -> String {
    fn visit(node: &Value, out: &mut String) {
        if out.len() >= 5600 {
            return;
        }
        if node["type"] == "text" {
            out.push_str(str_at(node, "/text"));
            out.push(' ');
        } else if let Some(children) = node["content"].as_array() {
            for child in children {
                visit(child, out)
            }
        }
    }
    let mut out = String::new();
    visit(doc, &mut out);
    out.trim().chars().take(1400).collect()
}

pub async fn confluence(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let url = format!("{}/wiki/api/v2/spaces/{}/pages", o.site, o.project);
    let mut request = http.get(url).basic_auth(&o.email, Some(key)).query(&[
        ("status", "current"),
        ("sort", "-modified-date"),
        ("limit", "6"),
    ]);
    if o.fields[2] {
        request = request.query(&[("body-format", "atlas_doc_format")]);
    }
    pages(&read(request).await?, o)
}
fn pages(data: &Value, o: &Options) -> Result<Vec<Row>> {
    list(data, "/results")?
        .iter()
        .take(6)
        .map(|page| {
            if page["spaceId"] != o.project || page["status"] != "current" {
                return Err(INVALID);
            }
            let id = str_at(page, "/id").parse::<u64>().map_err(|_| INVALID)?;
            if id == 0 {
                return Err(INVALID);
            }
            let link = format!("{}/wiki/pages/viewpage.action?pageId={id}", o.site);
            let mut r = row(
                if o.fields[0] {
                    page["title"].as_str().ok_or(INVALID)?
                } else {
                    "Confluence page"
                },
                vec![date(str_at(page, "/version/createdAt"))],
                &flag(o.fields[1], &link),
            );
            if o.fields[2] {
                let raw = str_at(page, "/body/atlas_doc_format/value");
                if !raw.is_empty() {
                    r.body = adf(&serde_json::from_str(raw).map_err(|_| INVALID)?);
                }
            }
            Ok(r)
        })
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn scoped_gitlab() {
        let mut o = super::super::model::sample();
        o.project = "33".into();
        let data = json!([{"iid":8,"project_id":33,"state":"merged","title":"Ship","description":"Check metrics"}]);
        assert_eq!(
            merge_requests(&data, &o, "merged").unwrap()[0].body,
            "Check metrics"
        );
        assert!(merge_requests(&data, &o, "opened").is_err());
        o.fields[2] = false;
        assert!(merge_requests(&data, &o, "merged").unwrap()[0]
            .body
            .is_empty());
        o.project = "45".into();
        assert!(merge_requests(&data, &o, "merged").is_err());
    }
    #[test]
    fn scoped_pages() {
        let mut o = super::super::model::sample();
        o.project = "33".into();
        let doc = json!({"content":[{"content":[{"type":"text","text":"Review spec","attrs":{"href":"secret"}}]}]});
        let data = json!({"results":[{"id":"7","spaceId":"33","status":"current","title":"Roadmap","body":{"atlas_doc_format":{"value":doc.to_string()}}}]});
        let r = pages(&data, &o).unwrap();
        assert_eq!(r[0].body, "Review spec");
        assert!(r[0].url.ends_with("pageId=7"));
        o.fields = [true, false, false];
        let r = pages(&data, &o).unwrap();
        assert!(r[0].url.is_empty() && r[0].body.is_empty());
        let mut invalid = data.clone();
        invalid["results"][0]["status"] = json!("archived");
        assert!(pages(&invalid, &o).is_err());
        for id in ["0", "../7", "bad"] {
            invalid = data.clone();
            invalid["results"][0]["id"] = json!(id);
            assert!(pages(&invalid, &o).is_err());
        }
        o.project = "44".into();
        assert!(pages(&data, &o).is_err());
    }
}
