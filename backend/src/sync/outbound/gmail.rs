use super::super::model::mail_target;
use super::*;
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};

const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

pub(super) async fn prepare(http: &Client, job: &Job, token: String) -> Result<Ready> {
    let (_, from, _) = mail_target(&job.target).ok_or(Rejected(VERIFY))?;
    let profile = request(
        http.get(format!("{API}/profile"))
            .query(&[("fields", "emailAddress")])
            .bearer_auth(&token),
        false,
    )
    .await?;
    if !required(&profile, "/emailAddress")?.eq_ignore_ascii_case(from) {
        return Err(Rejected("Choose the connected Gmail account to continue."));
    }
    Ok(Ready {
        token,
        account: from.into(),
        destination: job.target.clone(),
        issue_type: None,
    })
}

// Keep each encoded word under 75 characters, without splitting a UTF-8 character.
fn subject(title: &str) -> String {
    let mut words = vec![];
    let mut rest = title;
    while !rest.is_empty() {
        let (part, next) = rest.split_at(rest.floor_char_boundary(42.min(rest.len())));
        words.push(format!("=?UTF-8?B?{}?=", STANDARD.encode(part)));
        rest = next;
    }
    words.join("\r\n ")
}
fn raw(from: &str, to: &str, preview: &Preview) -> String {
    let text = preview
        .description
        .as_deref()
        .unwrap_or_default()
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace('\n', "\r\n");
    let content = STANDARD.encode(text);
    let lines = content
        .as_bytes()
        .chunks(76)
        .map(|s| std::str::from_utf8(s).expect("base64"))
        .collect::<Vec<_>>()
        .join("\r\n");
    let title = subject(&preview.title);
    let date = chrono::Utc::now().to_rfc2822();
    URL_SAFE_NO_PAD.encode(format!("From: {from}\r\nTo: {to}\r\nDate: {date}\r\nSubject: {title}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n{lines}\r\n"))
}
pub(super) async fn deliver(
    http: &Client,
    job: &Job,
    preview: Preview,
    token: String,
) -> Result<Link> {
    let (send, from, to) = mail_target(&job.target).ok_or(Rejected(VERIFY))?;
    let message = json!({"raw":raw(from,to,&preview)});
    let (path, body) = if send {
        ("messages/send", message)
    } else {
        ("drafts", json!({"message":message}))
    };
    let reply = request(
        http.post(format!("{API}/{path}"))
            .bearer_auth(token)
            .query(&[(
                "fields",
                if send {
                    "id,threadId"
                } else {
                    "id,message(id,threadId)"
                },
            )])
            .json(&body),
        true,
    )
    .await?;
    let id = required(&reply, "/id").map_err(|_| Uncertain)?;
    let mut url = url::Url::parse("https://mail.google.com/mail/").unwrap();
    url.query_pairs_mut().append_pair("authuser", from);
    if send {
        let thread = reply["threadId"]
            .as_str()
            .filter(|t| !t.is_empty() && t.bytes().all(|b| b.is_ascii_hexdigit()));
        url.set_fragment(Some(
            &thread.map_or_else(|| "sent".to_string(), |s| format!("sent/{s}")),
        ));
    } else {
        url.set_fragment(Some("drafts"));
    }
    Ok(Link {
        id: id.into(),
        url: url.into(),
        stamp: job.id.clone(),
        destination: job.target.clone(),
    })
}

#[test]
fn gmail_unicode_headers_and_body() {
    let title = "Review ✓ 🧭".repeat(15);
    let value = subject(&title);
    let decoded = value
        .split("\r\n ")
        .map(|w| {
            assert!(w.len() <= 75);
            String::from_utf8(STANDARD.decode(&w[10..w.len() - 2]).unwrap()).unwrap()
        })
        .collect::<String>();
    assert_eq!(decoded, title);
    let preview = Preview {
        title,
        description: Some("Hi\nBcc: hidden@example.org".into()),
        start: None,
        end: None,
    };
    let bytes = URL_SAFE_NO_PAD
        .decode(raw("test@example.org", "team@example.org", &preview))
        .unwrap();
    let message = String::from_utf8(bytes).unwrap();
    assert!(!message.contains("Bcc:"));
    assert_eq!(
        STANDARD
            .decode(message.split_once("\r\n\r\n").unwrap().1.trim())
            .unwrap(),
        b"Hi\r\nBcc: hidden@example.org"
    );
}
