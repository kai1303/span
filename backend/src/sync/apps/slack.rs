// A Slack history subscription is private to Knowledge. It never feeds My tasks.
use super::{
    model::{row, Row},
    providers::{list, read, str_at, Result, AUTH, INVALID},
};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use url::Url;

const ROOTS: usize = 40;
const REPLIES: usize = 12;
pub(super) const ACCESS: &str = "Check the Slack user token and channel access. Grant channels:read and channels:history for public channels or groups:read and groups:history for private channels.";
const THREAD_ERROR: &str = "Use a Slack message link from your connected workspace.";
const RATE: &str = "Slack rate limit reached. Span will retry on the next scheduled check.";

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub channels: Vec<String>,
    pub threads: Vec<String>,
}

fn channel_id(id: &str) -> bool {
    (2..=32).contains(&id.len())
        && id.starts_with(['C', 'G'])
        && id
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
}

fn stamp(ts: &str) -> Result<&str> {
    let (s, us) = ts.split_once('.').ok_or(INVALID)?;
    if s.len() != 10 || us.len() != 6 || !s.bytes().chain(us.bytes()).all(|b| b.is_ascii_digit()) {
        return Err(INVALID);
    }
    Ok(ts)
}

fn slack_url(raw: &str) -> Result<Url> {
    Url::parse(raw)
        .ok()
        .filter(|url| {
            url.scheme() == "https"
                && url.username().is_empty()
                && url.password().is_none()
                && url.port().is_none()
                && url.fragment().is_none()
                && url.domain().is_some_and(|d| d.ends_with(".slack.com"))
        })
        .ok_or(THREAD_ERROR)
}

// The UI normalizes reply links to their root and discards all query parameters.
// Never issue a request to a user-supplied URL.
fn thread_id(raw: &str) -> Result<(String, String)> {
    let url = slack_url(raw)?;
    let (id, p) = url
        .path()
        .strip_prefix("/archives/")
        .and_then(|s| s.split_once("/p"))
        .ok_or(THREAD_ERROR)?;
    if raw.len() > 256
        || url.query().is_some()
        || !channel_id(id)
        || p.len() != 16
        || !p.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(THREAD_ERROR);
    }
    Ok((id.into(), format!("{}.{}", &p[..10], &p[10..])))
}

impl Selection {
    pub fn valid(&self) -> bool {
        let unique = |items: &[String]| {
            items.len() <= 5 && items.iter().collect::<BTreeSet<_>>().len() == items.len()
        };
        !(self.channels.is_empty() && self.threads.is_empty())
            && unique(&self.channels)
            && unique(&self.threads)
            && self.channels.iter().all(|id| channel_id(id))
            && self.threads.iter().all(|url| thread_id(url).is_ok())
    }
}

#[derive(Default, Clone, Serialize, Deserialize)]
pub struct History {
    origin: String,
    threads: Vec<Thread>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Thread {
    channel: String,
    name: String,
    root: Message,
    replies: Vec<Message>,
    checked: i64,
    more: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct Message {
    ts: String,
    author: String,
    text: String,
}

impl Message {
    fn parse(m: &Value) -> Result<Self> {
        let ts = stamp(str_at(m, "/ts"))?.to_owned();
        let author = str_at(m, "/user").to_owned();
        let text = if !author.is_empty()
            && m["bot_id"].is_null()
            && m["hidden"] != true
            && matches!(
                str_at(m, "/subtype"),
                "" | "thread_broadcast" | "file_share" | "me_message"
            ) {
            str_at(m, "/text").trim().chars().take(4000).collect()
        } else {
            String::new()
        };
        Ok(Self { ts, author, text })
    }
}

impl History {
    pub fn count(&self) -> usize {
        self.threads
            .iter()
            .map(|t| {
                std::iter::once(&t.root)
                    .chain(&t.replies)
                    .filter(|m| !m.text.is_empty())
                    .count()
            })
            .sum()
    }

    pub fn rows(&self) -> Vec<Row> {
        let mut rows = vec![];
        for t in &self.threads {
            for m in std::iter::once(&t.root).chain(&t.replies) {
                if m.text.is_empty() {
                    continue;
                }
                let reply = m.ts != t.root.ts;
                let mut link = format!(
                    "{}/archives/{}/p{}",
                    self.origin,
                    t.channel,
                    m.ts.replace('.', "")
                );
                if reply || !t.replies.is_empty() {
                    link.push_str(&format!("?thread_ts={}&cid={}", t.root.ts, t.channel));
                }
                let mut item = row(
                    if reply { "Reply" } else { "Message" },
                    vec![t.name.clone(), m.author.clone()],
                    &link,
                );
                item.body = m.text.clone();
                rows.push((m.ts.as_str(), item));
            }
        }
        rows.sort_by_key(|(ts, _)| *ts);
        rows.into_iter().map(|(_, r)| r).collect()
    }
}

trait Api {
    async fn call(&self, method: &str, args: &[(&str, &str)]) -> Result<Value>;
}

struct Slack<'a>(&'a Client, &'a str);
impl Api for Slack<'_> {
    async fn call(&self, method: &str, args: &[(&str, &str)]) -> Result<Value> {
        let request = if method == "auth.test" {
            self.0.post("https://slack.com/api/auth.test")
        } else {
            self.0
                .get(format!("https://slack.com/api/{method}"))
                .query(args)
        };
        let v = read(request.bearer_auth(self.1)).await?;
        match str_at(&v, "/error") {
            "" if v["ok"] == true => Ok(v),
            "thread_not_found" if method == "conversations.replies" => {
                Ok(serde_json::json!({"messages":[]}))
            }
            "ratelimited" => Err(RATE),
            "invalid_auth" | "token_revoked" | "not_authed" | "account_inactive" => Err(AUTH),
            "channel_not_found"
            | "not_in_channel"
            | "missing_scope"
            | "no_permission"
            | "not_allowed_token_type" => Err(ACCESS),
            _ => Err(INVALID),
        }
    }
}

pub async fn fetch(
    http: &Client,
    token: &str,
    selection: &Selection,
    previous: History,
) -> Result<History> {
    poll(&Slack(http, token), selection, previous, super::now()).await
}

async fn poll(
    api: &impl Api,
    selection: &Selection,
    previous: History,
    now: i64,
) -> Result<History> {
    if !selection.valid() {
        return Err(THREAD_ERROR);
    }
    let auth = api.call("auth.test", &[]).await?;
    if !auth["bot_id"].is_null() || str_at(&auth, "/user_id").is_empty() {
        return Err(AUTH);
    }
    let workspace = slack_url(str_at(&auth, "/url"))?;
    let origin = workspace.origin().ascii_serialization();
    if !previous.origin.is_empty() && previous.origin != origin {
        return Err(AUTH);
    }
    let mut pins = BTreeSet::new();
    let mut channels: BTreeSet<_> = selection.channels.iter().cloned().collect();
    for link in &selection.threads {
        if slack_url(link)?.domain() != workspace.domain() {
            return Err(THREAD_ERROR);
        }
        let pair = thread_id(link)?;
        channels.insert(pair.0.clone());
        pins.insert(pair);
    }
    let mut old: BTreeMap<_, _> = previous
        .threads
        .into_iter()
        .map(|t| ((t.channel.clone(), t.root.ts.clone()), t))
        .collect();
    let mut active = vec![];
    let mut result = History {
        origin,
        threads: vec![],
    };
    for id in channels {
        let info = api.call("conversations.info", &[("channel", &id)]).await?;
        let ch = &info["channel"];
        if ch["id"] != id
            || ch["is_im"] == true
            || ch["is_mpim"] == true
            || (ch["is_channel"] != true && ch["is_group"] != true)
        {
            return Err(ACCESS);
        }
        let name = ch["name"]
            .as_str()
            .filter(|n| !n.is_empty() && n.len() <= 128)
            .ok_or(INVALID)?;
        let mut roots = BTreeMap::new();
        if selection.channels.contains(&id) {
            // Re-read the recent window even when no new roots arrived. Slack
            // does not emit ordinary replies in conversations.history.
            let mut cursor = String::new();
            for _ in 0..4 {
                let mut params = vec![("channel", id.as_str()), ("limit", "40")];
                if !cursor.is_empty() {
                    params.push(("cursor", cursor.as_str()));
                }
                let page = api.call("conversations.history", &params).await?;
                for m in list(&page, "/messages")? {
                    let ts = stamp(str_at(m, "/ts"))?;
                    if m["thread_ts"].as_str().is_some_and(|t| t != ts) {
                        continue;
                    }
                    let threaded = m["reply_count"].as_u64().unwrap_or(0) > 0;
                    roots.insert(ts.to_owned(), (Message::parse(m)?, threaded));
                    if roots.len() == ROOTS {
                        break;
                    }
                }
                cursor = str_at(&page, "/response_metadata/next_cursor").to_owned();
                if cursor.is_empty() || roots.len() == ROOTS {
                    break;
                }
            }
        }
        for (_, ts) in pins.iter().filter(|(c, _)| c == &id) {
            roots.entry(ts.clone()).or_insert_with(|| {
                (
                    Message {
                        ts: ts.clone(),
                        author: String::new(),
                        text: String::new(),
                    },
                    true,
                )
            });
        }
        for (ts, (root, threaded)) in roots {
            let key = (id.clone(), ts);
            let pinned = pins.contains(&key);
            let mut thread = Thread {
                channel: id.clone(),
                name: name.to_owned(),
                root,
                replies: vec![],
                checked: 0,
                more: false,
            };
            if !threaded && !pinned {
                if !thread.root.text.is_empty() {
                    result.threads.push(thread);
                }
                continue;
            }
            if let Some(prev) = old.remove(&key) {
                if pinned && thread.root.author.is_empty() {
                    thread.root = prev.root;
                }
                thread.checked = prev.checked;
                thread.more = prev.more;
                thread.replies = prev.replies;
            }
            active.push((!pinned, thread));
        }
    }
    // Pinned threads always run. Rotate the rest, including old threads with
    // edited replies. Store timestamps, never short-lived Slack page cursors.
    active.sort_by_key(|(ordinary, t)| (*ordinary, t.checked));
    for (index, (_, mut thread)) in active.into_iter().enumerate() {
        if index < 10 {
            if !thread.update(api).await? {
                continue;
            }
            thread.checked = now;
        }
        result.threads.push(thread);
    }
    Ok(result)
}

impl Thread {
    async fn update(&mut self, api: &impl Api) -> Result<bool> {
        let mut args = vec![
            ("channel", self.channel.as_str()),
            ("ts", self.root.ts.as_str()),
            ("limit", "80"),
        ];
        // Resume large threads. At the head, replay the retained tail to
        // observe edits and deletions as well as new replies.
        if self.more {
            if let Some(last) = self.replies.last() {
                args.push(("oldest", &last.ts));
            }
        } else if self.replies.len() == REPLIES {
            args.extend([
                ("oldest", self.replies[0].ts.as_str()),
                ("inclusive", "true"),
            ]);
        }
        let page = api.call("conversations.replies", &args).await?;
        let ranged = self.more || self.replies.len() == REPLIES;
        let mut messages = list(&page, "/messages")?.iter().peekable();
        let Some(first) = messages.peek() else {
            return Ok(false);
        };
        if first["ts"] == self.root.ts {
            if first["thread_ts"]
                .as_str()
                .is_some_and(|ts| ts != self.root.ts)
            {
                return Err(THREAD_ERROR);
            }
            self.root = Message::parse(first)?;
            messages.next();
        } else if !ranged {
            return Err(THREAD_ERROR);
        }
        let mut tail = BTreeMap::new();
        if self.more {
            for m in self.replies.drain(..) {
                tail.insert(m.ts.clone(), m);
            }
        }
        for m in messages {
            if m["thread_ts"] != self.root.ts || str_at(m, "/ts") <= self.root.ts.as_str() {
                return Err(INVALID);
            }
            let msg = Message::parse(m)?;
            tail.insert(msg.ts.clone(), msg);
        }
        self.more =
            page["has_more"] == true || !str_at(&page, "/response_metadata/next_cursor").is_empty();
        self.replies = tail.into_values().rev().take(REPLIES).collect();
        self.replies.reverse();
        if self.more && self.replies.is_empty() {
            return Err(INVALID);
        }
        Ok(true)
    }
}

#[cfg(test)]
#[path = "slack_tests.rs"]
mod tests;
#[cfg(test)]
pub(super) use tests::fixture;
