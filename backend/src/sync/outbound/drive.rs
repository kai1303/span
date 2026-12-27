use super::*;
const FILES: &str = "https://www.googleapis.com/drive/v3/files";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FIELDS: &str = "id,version,webViewLink,trashed,ownedByMe,mimeType";
pub(super) async fn prepare(http: &Client, job: &Job, token: String) -> Result<Ready> {
    let v = request(
        http.get("https://www.googleapis.com/drive/v3/about?fields=user(permissionId)")
            .bearer_auth(&token),
        false,
    )
    .await?;
    let destination = required(&v, "/user/permissionId")?.to_owned();
    if let Some(link) = &job.link {
        if destination != link.destination
            || !link
                .id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err(Rejected("Choose the original Drive account for this file."));
        }
        let file = request(
            http.get(format!("{FILES}/{}", link.id))
                .query(&[("fields", FIELDS)])
                .bearer_auth(&token),
            false,
        )
        .await?;
        if file["id"] != link.id
            || file["trashed"] != false
            || file["ownedByMe"] != true
            || file["mimeType"] != "text/markdown"
        {
            return Err(Rejected(VERIFY));
        }
        check_stamp(job, required(&file, "/version")?)?;
    }
    Ok(Ready {
        token,
        destination,
        account: String::new(),
        issue_type: None,
    })
}
fn upload(http: &Client, old: Option<&Link>, p: &Preview) -> RequestBuilder {
    let metadata = json!({"name":format!("{}.md",p.title),"mimeType":"text/markdown"});
    let req = match (old, &p.description) {
        (Some(link), None) => http.patch(format!("{FILES}/{}", link.id)).json(&metadata),
        (None, None) => http.post(FILES).json(&metadata),
        (link, Some(body)) => {
            let boundary = format!("workspace-{}", uuid::Uuid::new_v4());
            let parts=format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: text/markdown\r\n\r\n{body}\r\n--{boundary}--\r\n");
            let req = if let Some(link) = link {
                http.patch(format!("{UPLOAD}/{}", link.id))
            } else {
                http.post(UPLOAD)
            };
            req.query(&[("uploadType", "multipart")])
                .header(
                    "Content-Type",
                    format!("multipart/related; boundary={boundary}"),
                )
                .body(parts)
        }
    };
    req.query(&[("fields", FIELDS)])
}
pub(super) async fn deliver(
    http: &Client,
    job: &Job,
    p: Preview,
    token: String,
    destination: String,
) -> Result<Link> {
    let v = request(upload(http, job.link.as_ref(), &p).bearer_auth(token), true).await?;
    let id = required(&v, "/id").map_err(|_| Uncertain)?;
    if job.link.as_ref().is_some_and(|l| l.id != id)
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(Uncertain);
    }
    Ok(Link {
        id: id.into(),
        url: format!("https://drive.google.com/file/d/{id}/view"),
        stamp: required(&v, "/version").map_err(|_| Uncertain)?.into(),
        destination,
    })
}
#[test]
fn multipart_includes_only_selected_text() {
    let row =
        json!({"kind":"document","title":"Plan","body":"# Roadmap\nHello","people":["private"]});
    let p = Preview::build(&row, true).unwrap();
    let req = upload(&Client::new(), None, &p).build().unwrap();
    let payload = std::str::from_utf8(req.body().unwrap().as_bytes().unwrap()).unwrap();
    assert!(
        payload.contains("Plan.md")
            && payload.contains("# Roadmap\nHello")
            && !payload.contains("private")
    );
    assert!(req.url().as_str().contains("uploadType=multipart"));
}
