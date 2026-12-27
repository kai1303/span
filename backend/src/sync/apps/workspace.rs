use super::{
    model::{row, Options, Row},
    providers::{date, flag, read, str_at, Result, INVALID},
};
use reqwest::Client;
use serde_json::Value;

fn records<'a>(v: &'a Value, key: &str) -> Result<&'a [Value]> {
    // Google omits empty repeated fields from JSON.
    if !v.is_object() {
        return Err(INVALID);
    }
    match v.get(key) {
        None => Ok(&[]),
        Some(a) => a.as_array().map(Vec::as_slice).ok_or(INVALID),
    }
}
pub async fn drive(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let mut fields = vec!["id"];
    for (enabled, name) in o.fields.iter().zip(["name", "webViewLink", "modifiedTime"]) {
        if *enabled {
            fields.push(name)
        }
    }
    let v = read(
        http.get("https://www.googleapis.com/drive/v3/files")
            .bearer_auth(key)
            .query(&[
                ("fields", format!("files({})", fields.join(",")).as_str()),
                (
                    "q",
                    "trashed = false and mimeType != 'application/vnd.google-apps.folder'",
                ),
                ("orderBy", "modifiedTime desc"),
                ("pageSize", "50"),
                ("supportsAllDrives", "true"),
                ("includeItemsFromAllDrives", "true"),
            ]),
    )
    .await?;
    drive_rows(&v, o)
}
fn drive_rows(v: &Value, o: &Options) -> Result<Vec<Row>> {
    let [names, links, dates] = o.fields;
    Ok(records(v, "files")?
        .iter()
        .map(|f| {
            row(
                if names {
                    str_at(f, "/name")
                } else {
                    "Drive file"
                },
                vec![flag(dates, &date(str_at(f, "/modifiedTime")))],
                if links { str_at(f, "/webViewLink") } else { "" },
            )
        })
        .collect())
}
fn resource<'a>(record: &'a Value, prefix: &str) -> Result<&'a str> {
    record["name"]
        .as_str()
        .filter(|name| {
            name.strip_prefix(prefix).is_some_and(|id| {
                !id.is_empty()
                    && id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
            })
        })
        .ok_or(INVALID)
}
pub async fn meet(http: &Client, key: &str, o: &Options) -> Result<Vec<Row>> {
    let request = |path: &str| {
        http.get(format!("https://meet.googleapis.com/v2/{path}"))
            .bearer_auth(key)
    };
    let v = read(request("conferenceRecords?pageSize=5")).await?;
    let mut rows = vec![];
    for conference in records(&v, "conferenceRecords")? {
        let name = resource(conference, "conferenceRecords/")?;
        let stamp = str_at(conference, "/startTime")
            .get(..16)
            .unwrap_or_default()
            .replace('T', " ");
        let title = if o.fields[0] {
            format!("Meet · {stamp} UTC")
        } else {
            "Google Meet".to_owned()
        };
        let mut meeting = row(&title, vec![], "");
        if o.fields[1] || o.fields[2] {
            let transcripts = read(request(&format!("{name}/transcripts?pageSize=5"))).await?;
            for t in records(&transcripts, "transcripts")? {
                if t["state"] != "FILE_GENERATED" {
                    continue;
                }
                let transcript = resource(t, &format!("{name}/transcripts/"))?;
                let entries = read(request(&format!("{transcript}/entries?pageSize=100"))).await?;
                if o.fields[1] {
                    let text = extract(&entries, true)?;
                    meeting.url = row("", vec![], str_at(t, "/docsDestination/exportUri")).url;
                    if !meeting.body.is_empty() {
                        meeting.body.push('\n')
                    }
                    meeting.body.extend(
                        text.chars()
                            .take(12000usize.saturating_sub(meeting.body.len())),
                    );
                }
                if o.fields[2] {
                    for part in extract(&entries, false)?.lines().take(10) {
                        rows.push(row(
                            part,
                            vec!["Possible action item".into(), title.clone()],
                            &meeting.url,
                        ))
                    }
                }
            }
        }
        if o.fields[0] || o.fields[1] && !meeting.body.is_empty() {
            rows.push(meeting)
        }
    }
    Ok(rows)
}
fn extract(entries: &Value, all: bool) -> Result<String> {
    Ok(records(entries, "transcriptEntries")?
        .iter()
        .map(|e| str_at(e, "/text"))
        .filter(|line| {
            let lower = line.to_ascii_lowercase();
            all || [
                "action item",
                "follow up",
                "follow-up",
                "i will ",
                "i'll ",
                "todo:",
            ]
            .iter()
            .any(|p| lower.contains(p))
        })
        .collect::<Vec<_>>()
        .join("\n"))
}

#[test]
fn scopes_drive_metadata_and_meet_excerpts() {
    use serde_json::json;
    let mut o = super::model::sample();
    o.fields = [true, false, false];
    let r = drive_rows(
        &json!({"files":[{"name":"Runbook","webViewLink":"https://example.org"}]}),
        &o,
    )
    .unwrap();
    assert_eq!(r[0].title, "Runbook");
    assert!(r[0].url.is_empty());
    let entries = json!({"transcriptEntries":[{"text":"Hello"},{"text":"I will follow up"}]});
    assert_eq!(extract(&entries, false).unwrap(), "I will follow up");
    assert_eq!(extract(&entries, true).unwrap(), "Hello\nI will follow up");
    assert!(resource(
        &json!({"name":"conferenceRecords/../x"}),
        "conferenceRecords/"
    )
    .is_err());
}
