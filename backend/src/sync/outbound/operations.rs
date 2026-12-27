use super::super::model::dashboard;
use super::*;
use sha2::{Digest, Sha256};

fn stamp(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}
fn event_text(p: &Preview, time: bool) -> Result<String> {
    let mut text = p.title.clone();
    if time {
        text.push_str(" · ");
        text.push_str(p.start.as_deref().ok_or(Rejected(VERIFY))?);
    }
    if let Some(description) = &p.description {
        text.push_str("\n\n");
        text.push_str(description);
    }
    Ok(text)
}
fn annotation_id(link: &Link) -> Result<(u64, i64)> {
    let (id, at) = link.id.split_once(':').ok_or(Rejected(VERIFY))?;
    Ok((
        id.parse().map_err(|_| Rejected(VERIFY))?,
        at.parse().map_err(|_| Rejected(VERIFY))?,
    ))
}
pub(super) async fn grafana(http: &Client, job: &Job, token: String) -> Result<Ready> {
    let (site, uid) = dashboard(&job.target).ok_or(Rejected(VERIFY))?;
    let api = |path: &str| http.get(format!("{site}/api/{path}")).bearer_auth(&token);
    let data = request(api(&format!("dashboards/uid/{uid}")), false).await?;
    if data["dashboard"]["uid"] != uid {
        return Err(Rejected(VERIFY));
    }
    let destination = format!(
        "{}:{}",
        job.target,
        data["dashboard"]["id"].as_u64().ok_or(Rejected(VERIFY))?
    );
    if let Some(link) = &job.link {
        if link.destination != destination {
            return Err(Rejected(VERIFY));
        }
        let (id, at) = annotation_id(link)?;
        let annotations = request(
            api("annotations").query(&[
                ("dashboardUID", uid.to_string()),
                ("from", (at - 1).to_string()),
                ("to", (at + 1).to_string()),
                ("limit", "1000".into()),
            ]),
            false,
        )
        .await?;
        let item = annotations
            .as_array()
            .and_then(|rows| {
                rows.iter()
                    .find(|v| v["id"] == id && v["dashboardUID"] == uid && v["time"] == at)
            })
            .ok_or(Rejected(
                "The annotation moved or was deleted. Check Grafana.",
            ))?;
        check_stamp(job, &stamp(required(item, "/text")?))?;
    }
    Ok(Ready {
        token,
        destination,
        account: String::new(),
        issue_type: None,
    })
}
pub(super) async fn annotate(
    http: &Client,
    job: &Job,
    p: Preview,
    token: String,
    destination: String,
) -> Result<Link> {
    let (site, uid) = dashboard(&job.target).ok_or(Rejected(VERIFY))?;
    let time = chrono::DateTime::parse_from_rfc3339(p.start.as_deref().ok_or(Rejected(VERIFY))?)
        .map_err(|_| Rejected(VERIFY))?
        .timestamp_millis();
    let text = event_text(&p, false)?
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let mut input = json!({"time":time,"timeEnd":time,"text":text});
    let endpoint = format!("{site}/api/annotations");
    let (req, existing) = if let Some(link) = &job.link {
        let (id, _) = annotation_id(link)?;
        (http.patch(format!("{endpoint}/{id}")), Some(id))
    } else {
        input["dashboardUID"] = json!(uid);
        (http.post(endpoint), None)
    };
    let saved = request(req.bearer_auth(token).json(&input), true).await?;
    let id = existing.or_else(|| saved["id"].as_u64()).ok_or(Uncertain)?;
    Ok(Link {
        id: format!("{id}:{time}"),
        url: format!("{site}/d/{uid}/_?time={time}&time.window=3600000"),
        stamp: stamp(&text),
        destination,
    })
}

const PD: &str = "https://api.pagerduty.com";
fn auth(req: RequestBuilder, token: &str) -> RequestBuilder {
    req.header("Authorization", format!("Token token={token}"))
        .header("Accept", "application/vnd.pagerduty+json;version=2")
}
fn note_id(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
pub(super) async fn pagerduty(http: &Client, job: &Job, token: String) -> Result<Ready> {
    let me=request(auth(http.get(format!("{PD}/users/me")),&token),false).await.map_err(|_|Rejected("Publishing a note requires a personal PagerDuty REST key with incident write access."))?;
    let user = required(&me, "/user/id")?;
    let account = required(&me, "/user/email")?.to_string();
    let path = format!("{PD}/incidents/{}", job.target);
    let data = request(auth(http.get(&path), &token), false).await?;
    let incident = &data["incident"];
    let destination = required(incident, "/html_url")?.to_string();
    if incident["id"] != job.target
        || !url::Url::parse(&destination).is_ok_and(|u| {
            u.scheme() == "https"
                && u.username().is_empty()
                && u.password().is_none()
                && u.domain().is_some_and(|d| d.ends_with(".pagerduty.com"))
        })
    {
        return Err(Rejected(VERIFY));
    }
    if let Some(link) = &job.link {
        if !note_id(&link.id) || link.destination != destination {
            return Err(Rejected(VERIFY));
        }
        let notes = request(auth(http.get(format!("{path}/notes")), &token), false).await?;
        let note = notes["notes"]
            .as_array()
            .and_then(|rows| {
                rows.iter()
                    .find(|n| n["id"] == link.id && n["user"]["id"] == user)
            })
            .ok_or(Rejected(
                "The original note is missing or belongs to another user.",
            ))?;
        check_stamp(job, &stamp(required(note, "/content")?))?;
    }
    Ok(Ready {
        token,
        account,
        destination,
        issue_type: None,
    })
}
pub(super) async fn note(
    http: &Client,
    job: &Job,
    p: Preview,
    token: String,
    account: String,
    destination: String,
) -> Result<Link> {
    let endpoint = format!("{PD}/incidents/{}/notes", job.target);
    let req = match &job.link {
        Some(link) => http.put(format!("{endpoint}/{}", link.id)),
        None => http.post(endpoint),
    };
    let input = json!({"note":{"content":event_text(&p,true)?}});
    let reply = request(auth(req, &token).header("From", account).json(&input), true).await?;
    let note = &reply["note"];
    let id = required(note, "/id").map_err(|_| Uncertain)?;
    if !note_id(id) || job.link.as_ref().is_some_and(|l| l.id != id) {
        return Err(Uncertain);
    }
    Ok(Link {
        id: id.into(),
        url: destination.clone(),
        stamp: stamp(required(note, "/content").map_err(|_| Uncertain)?),
        destination,
    })
}
