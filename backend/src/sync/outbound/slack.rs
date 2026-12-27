use super::*;
use sha2::{Digest, Sha256};
const AUTH: &str = "https://slack.com/api/auth.test";
const HISTORY: &str = "https://slack.com/api/conversations.history";
const INFO: &str = "https://slack.com/api/conversations.info";
const CHANNEL: &str =
    "Choose a Slack channel you belong to. Check channels:read or groups:read and chat:write.";
async fn slack(req: RequestBuilder, write: bool) -> Result<Value> {
    let v = request(req, write).await?;
    match (v["ok"].as_bool(), v["error"].as_str()) {
        (Some(true), _) => Ok(v),
        (_, Some("missing_scope" | "not_in_channel" | "channel_not_found" | "is_archived")) => {
            Err(Rejected(CHANNEL))
        }
        (
            _,
            Some(
                "invalid_auth"
                | "token_revoked"
                | "account_inactive"
                | "not_authed"
                | "cant_update_message"
                | "restricted_action",
            ),
        ) => Err(Rejected(PERMISSION)),
        (_, Some("ratelimited")) => Err(Rejected("Slack rate limit reached. Try again later.")),
        _ => Err(ambiguous(write)),
    }
}
fn stamp(message: &Value) -> Result<String> {
    let text = message
        .pointer("/blocks/0/text/text")
        .or_else(|| message.get("text"))
        .and_then(Value::as_str)
        .ok_or(Rejected(VERIFY))?;
    Ok(format!("{:x}", Sha256::digest(text.as_bytes())))
}
fn channel_ok(v: &Value, id: &str) -> bool {
    v["id"] == id
        && v["is_member"] == true
        && v["is_archived"] != true
        && v["is_im"] != true
        && v["is_mpim"] != true
        && (v["is_channel"] == true || v["is_group"] == true)
}
pub(super) async fn prepare(http: &Client, job: &Job, token: String) -> Result<Ready> {
    let auth = slack(http.post(AUTH).bearer_auth(&token), false).await?;
    let workspace = required(&auth, "/url")?.trim_end_matches('/');
    if !url::Url::parse(workspace).is_ok_and(|u| {
        u.scheme() == "https"
            && u.domain().is_some_and(|d| d.ends_with(".slack.com"))
            && u.origin().ascii_serialization() == workspace
    }) {
        return Err(Rejected(VERIFY));
    }
    let user = required(&auth, "/user_id")?;
    let destination = format!("{}/{}/{}", required(&auth, "/team_id")?, user, job.target);
    let info = slack(
        http.get(INFO)
            .bearer_auth(&token)
            .query(&[("channel", &job.target)]),
        false,
    )
    .await?;
    if !channel_ok(&info["channel"], &job.target) {
        return Err(Rejected(CHANNEL));
    }
    if let Some(link) = &job.link {
        if destination != link.destination {
            return Err(Rejected(VERIFY));
        }
        let history = slack(
            http.get(HISTORY).bearer_auth(&token).query(&[
                ("channel", job.target.as_str()),
                ("latest", &link.id),
                ("inclusive", "true"),
                ("limit", "1"),
            ]),
            false,
        )
        .await
        .map_err(|_| {
            Rejected(
                "Slack could not read the original post. Check channels:history or groups:history.",
            )
        })?;
        let original = &history["messages"][0];
        if original["ts"] != link.id || original["user"] != user {
            return Err(Rejected(VERIFY));
        }
        check_stamp(job, &stamp(original)?)?;
    }
    Ok(Ready {
        issue_type: None,
        account: workspace.into(),
        token,
        destination,
    })
}
fn payload(channel: &str, preview: &Preview) -> Value {
    let mut text = preview.title.clone();
    if let Some(body) = &preview.description {
        text.push_str("\n\n");
        text.push_str(body);
    }
    let fallback = text
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    json!({"channel":channel,"text":fallback,"parse":"none","link_names":false,"blocks":[{"type":"section","text":{"type":"plain_text","text":text,"emoji":false}}]})
}
pub(super) async fn deliver(
    http: &Client,
    job: &Job,
    preview: Preview,
    token: String,
    site: String,
    destination: String,
) -> Result<Link> {
    let mut input = payload(&job.target, &preview);
    let method = if let Some(link) = &job.link {
        input["ts"] = json!(link.id);
        "chat.update"
    } else {
        input["mrkdwn"] = json!(false);
        input["unfurl_links"] = json!(false);
        input["unfurl_media"] = json!(false);
        "chat.postMessage"
    };
    let reply = slack(
        http.post(format!("https://slack.com/api/{method}"))
            .bearer_auth(token)
            .json(&input),
        true,
    )
    .await?;
    let ts = required(&reply, "/ts").map_err(|_| Uncertain)?;
    if reply["channel"] != job.target
        || !ts.bytes().all(|b| b.is_ascii_digit() || b == b'.')
        || job.link.as_ref().is_some_and(|l| l.id != ts)
    {
        return Err(Uncertain);
    }
    let url = format!("{site}/archives/{}/p{}", job.target, ts.replace('.', ""));
    Ok(Link {
        id: ts.into(),
        url,
        stamp: stamp(&input).map_err(|_| Uncertain)?,
        destination,
    })
}
#[test]
fn plain_text_and_channels_only() {
    let mut channel = json!({"id":"C12345678","is_channel":true,"is_member":true});
    assert!(channel_ok(&channel, "C12345678"));
    channel["is_mpim"] = json!(true);
    assert!(!channel_ok(&channel, "C12345678"));
    let preview = Preview::build(
        &json!({"kind":"issue","title":"<!channel>","body":"private"}),
        false,
    )
    .unwrap();
    let v = payload("C12345678", &preview);
    assert_eq!(v["text"], "&lt;!channel&gt;");
    assert_eq!(v["blocks"][0]["text"]["type"], "plain_text");
    assert!(!v.to_string().contains("private"));
    assert_ne!(
        stamp(&v).unwrap(),
        stamp(&json!({"text":"Edited"})).unwrap()
    );
}
