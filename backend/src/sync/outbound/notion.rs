use super::*;
const ROOT: &str = "https://api.notion.com/v1";
fn auth(req: RequestBuilder, token: &str) -> RequestBuilder {
    req.bearer_auth(token)
        .header("Notion-Version", "2025-09-03")
}
fn text(value: &str) -> Value {
    let mut chunks = Vec::new();
    let mut buf = String::new();
    let mut size = 0;
    for ch in value.chars() {
        if size + ch.len_utf16() > 2000 {
            chunks.push(json!({"type":"text","text":{"content":buf}}));
            buf.clear();
            size = 0;
        }
        buf.push(ch);
        size += ch.len_utf16();
    }
    if !buf.is_empty() {
        chunks.push(json!({"type":"text","text":{"content":buf}}))
    }
    Value::Array(chunks)
}
fn page_id(s: &str) -> Result<String> {
    uuid::Uuid::parse_str(s)
        .map(|id| id.to_string())
        .map_err(|_| Rejected(VERIFY))
}
fn ids(link: &Link) -> Result<(String, String)> {
    let (page, block) = link.id.split_once(':').ok_or(Rejected(VERIFY))?;
    Ok((page_id(page)?, page_id(block)?))
}
async fn page(http: &Client, id: &str, token: &str) -> Result<Value> {
    let data = request(auth(http.get(format!("{ROOT}/pages/{id}")), token), false).await?;
    if data["id"] != id || data["archived"] == true || data["in_trash"] == true {
        return Err(Rejected(VERIFY));
    }
    Ok(data)
}
pub(super) async fn prepare(http: &Client, job: &Job, token: String) -> Result<Ready> {
    let destination = page_id(&job.target)?;
    if let Some(link) = &job.link {
        let (id, block) = ids(link)?;
        let v = page(http, &id, &token).await?;
        if link.destination != destination || v["parent"]["page_id"] != destination {
            return Err(Rejected(VERIFY));
        }
        check_stamp(job, required(&v, "/last_edited_time")?)?;
        if job.description {
            let r = request(
                auth(http.get(format!("{ROOT}/blocks/{block}")), &token),
                false,
            )
            .await?;
            if r["parent"]["page_id"] != id
                || r["type"] != "paragraph"
                || r["archived"] == true
                || r["in_trash"] == true
            {
                return Err(Rejected(
                    "The linked paragraph was moved or deleted. Check the Notion page.",
                ));
            }
        }
    } else {
        page(http, &destination, &token).await?;
    }
    Ok(Ready {
        token,
        destination,
        account: String::new(),
        issue_type: None,
    })
}
pub(super) async fn deliver(
    http: &Client,
    job: &Job,
    p: Preview,
    token: String,
    destination: String,
) -> Result<Link> {
    let title = json!({"title":{"type":"title","title":text(&p.title)}});
    let paragraph = json!({"rich_text":text(p.description.as_deref().unwrap_or(""))});
    let (id, block) = if let Some(link) = &job.link {
        let (id, block) = ids(link)?;
        request(
            auth(http.patch(format!("{ROOT}/pages/{id}")), &token)
                .json(&json!({"properties":title})),
            true,
        )
        .await?;
        if p.description.is_some() {
            // Only touch the paragraph originally created by Workspace.
            request(
                auth(http.patch(format!("{ROOT}/blocks/{block}")), &token)
                    .json(&json!({"paragraph":paragraph})),
                true,
            )
            .await
            .map_err(|_| Uncertain)?;
        }
        (id, block)
    } else {
        let data = json!({"parent":{"type":"page_id","page_id":destination},"properties":title,"children":[{"object":"block","type":"paragraph","paragraph":paragraph}]});
        let created = request(
            auth(http.post(format!("{ROOT}/pages")), &token).json(&data),
            true,
        )
        .await?;
        let id = required(&created, "/id")
            .and_then(page_id)
            .map_err(|_| Uncertain)?;
        let children = request(
            auth(
                http.get(format!("{ROOT}/blocks/{id}/children?page_size=2")),
                &token,
            ),
            false,
        )
        .await
        .map_err(|_| Uncertain)?;
        if children["results"][0]["type"] != "paragraph" || !children["results"][1].is_null() {
            return Err(Uncertain);
        }
        let block = required(&children, "/results/0/id")
            .and_then(page_id)
            .map_err(|_| Uncertain)?;
        (id, block)
    };
    let saved = page(http, &id, &token).await.map_err(|_| Uncertain)?;
    if saved["parent"]["page_id"] != destination {
        return Err(Uncertain);
    }
    Ok(Link {
        id: format!("{id}:{block}"),
        url: format!("https://www.notion.so/{}", id.replace('-', "")),
        stamp: required(&saved, "/last_edited_time")
            .map_err(|_| Uncertain)?
            .into(),
        destination,
    })
}
#[test]
fn bounded_plain_text() {
    let body = "😃".repeat(2001);
    let parts = text(&body);
    let chunks = parts.as_array().unwrap();
    assert_eq!(chunks.len(), 3);
    assert_eq!(
        chunks
            .iter()
            .map(|v| v["text"]["content"].as_str().unwrap())
            .collect::<String>(),
        body
    );
}
