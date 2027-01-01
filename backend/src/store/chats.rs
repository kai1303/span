// A chat head holds the menu title and any unseen reply. Each turn has its own
// key, so finishing a reply never replaces another tab's turns.
use super::{unavailable, Store};
use crate::model::{Outcome, Problem, Space};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

fn prefix(space: Space) -> &'static str {
    match space {
        Space::Personal => "agent/chats/personal/",
        Space::Example => "agent/chats/example/",
    }
}

// The original string heads remain valid, including empty deletion markers.
#[derive(Deserialize)]
#[serde(untagged)]
enum Head {
    Read(String),
    Stored(Details),
}

#[derive(Default, Serialize, Deserialize)]
struct Details {
    title: String,
    // Only explicit renames advance this counter, never replies or receipts.
    #[serde(default)]
    title_revision: u64,
    turn: Option<String>,
    #[serde(default)]
    failed: bool,
}

impl Default for Head {
    fn default() -> Self {
        Self::Read(String::new())
    }
}

impl Head {
    fn details(self) -> Details {
        let mut head = match self {
            // Only the original empty string is a tombstone, not a blank preview.
            Self::Read(title) if title.is_empty() => return Details::default(),
            Self::Read(title) => Details {
                title,
                ..Details::default()
            },
            Self::Stored(details) => details,
        };
        if head.title_revision == 0 {
            head.title = automatic_title(&head.title);
        }
        head
    }
}

impl Details {
    fn unread(&self) -> Option<&'static str> {
        self.turn
            .as_ref()
            .map(|_| if self.failed { "failed" } else { "ready" })
    }
}

// Match the live first-line preview, including for legacy prompt heads.
fn automatic_title(text: &str) -> String {
    let line = text
        .trim()
        .split(['\r', '\n', '\u{2028}', '\u{2029}'])
        .next()
        .unwrap_or_default();
    let title = line.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        // An old head may contain only the first 160 spaces of a longer turn.
        return "Untitled chat".into();
    }
    if title.chars().count() <= 72 {
        return title;
    }
    let prefix: String = title.chars().take(71).collect();
    let short = prefix
        .rsplit_once(' ')
        .map(|(words, _)| words)
        .filter(|words| words.chars().count() >= 36)
        .unwrap_or(&prefix);
    format!("{short}…")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    id: String,
    title: String,
    title_revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    unread: Option<&'static str>,
}

fn missing() -> Problem {
    Problem(404, "Chat not found.".into())
}

impl Store {
    pub async fn chat_titles(&self, space: Space) -> Outcome<Vec<Summary>> {
        #[derive(Deserialize)]
        struct Row {
            id: String,
            head: String,
        }
        let sql = format!(
            "SELECT substring(stream, length({{prefix:String}}) + 1) AS id,
             argMax(payload,version) AS head
             FROM {}.sync_log WHERE startsWith(stream, {{prefix:String}}) AND key=''
             GROUP BY stream ORDER BY max(recorded_at) DESC, id FORMAT JSONEachRow",
            self.database
        );
        let rows = self
            .client
            .query_with_params(&sql, vec![], &[("param_prefix", prefix(space))])
            .await?;
        let mut summaries = Vec::new();
        for row in serde_json::Deserializer::from_slice(&rows).into_iter::<Row>() {
            let row = row.map_err(|_| unavailable())?;
            let (_, head): (u64, Head) =
                serde_json::from_str(&row.head).map_err(|_| unavailable())?;
            let head = head.details();
            if !head.title.is_empty() {
                summaries.push(Summary {
                    id: row.id,
                    unread: head.unread(),
                    title: head.title,
                    title_revision: head.title_revision,
                });
            }
        }
        Ok(summaries)
    }

    pub async fn chat_messages(&self, space: Space, id: &str) -> Outcome<Vec<Value>> {
        let (_, head, events) = self
            .stream::<Head>(&format!("{}{id}", prefix(space)))
            .await?;
        let head = head.details();
        if head.title.is_empty() {
            return Err(missing());
        }
        let mut turns = Vec::with_capacity(events.len());
        for (key, row) in events {
            let (seq, mut message): (u64, Value) =
                serde_json::from_str(&row).map_err(|_| unavailable())?;
            if head.turn.as_ref() == Some(&key) {
                message["unreadTurn"] = Value::String(key);
                message["unread"] = Value::from(head.unread());
            }
            turns.push((seq, message));
        }
        turns.sort_unstable_by_key(|(seq, _)| *seq);
        // Pair the title and precondition with this snapshot, not a separate index read.
        if let Some((_, first)) = turns.first_mut() {
            first["chatTitle"] = Value::String(head.title);
            first["titleRevision"] = Value::from(head.title_revision);
        }
        Ok(turns.into_iter().map(|(_, message)| message).collect())
    }

    // Caller holds the workspace writer lock through the head check and INSERT.
    pub async fn save_chat_turn(
        &self,
        space: Space,
        id: &str,
        key: &str,
        message: Value,
        unread: bool,
    ) -> Outcome<()> {
        let stream = format!("{}{id}", prefix(space));
        let (version, mut head) = match self.stream_value::<(u64, Head)>(&stream, "").await? {
            Some((version, head)) => {
                let head = head.details();
                if head.title.is_empty() {
                    return Err(missing());
                }
                (version, head)
            }
            None => (
                0,
                Details {
                    title: automatic_title(message["text"].as_str().unwrap_or_default()),
                    ..Details::default()
                },
            ),
        };
        let mut seq = version + 1;
        if version > 0 {
            if let Some((first, prior)) = self.stream_value::<(u64, Value)>(&stream, key).await? {
                if prior["text"] != message["text"] {
                    return Err(Problem(409, "Turn already exists.".into()));
                }
                // A delayed initial save cannot overwrite an already completed reply.
                if prior["pending"] != true || message["pending"] == true {
                    return Ok(());
                }
                seq = first;
            }
        }
        if unread {
            head.turn = Some(key.to_owned());
            head.failed = message["error"].as_str().is_some_and(|s| !s.is_empty());
        }
        let row = serde_json::to_string(&(seq, message)).map_err(|_| unavailable())?;
        self.commit_stream(
            &stream,
            version,
            &head,
            &BTreeMap::new(),
            &BTreeMap::from([(key.to_owned(), row)]),
        )
        .await
    }

    async fn chat_head(&self, stream: &str) -> Outcome<(u64, Details)> {
        let (version, head) = self
            .stream_value::<(u64, Head)>(stream, "")
            .await?
            .ok_or_else(missing)?;
        let head = head.details();
        if head.title.is_empty() {
            return Err(missing());
        }
        Ok((version, head))
    }

    pub async fn rename_chat(
        &self,
        space: Space,
        id: &str,
        title: String,
        expected: u64,
    ) -> Outcome<()> {
        let stream = format!("{}{id}", prefix(space));
        let (version, mut head) = self.chat_head(&stream).await?;
        if head.title_revision != expected {
            return Err(Problem(409, "Chat title changed.".into()));
        }
        head.title = title;
        head.title_revision = expected.checked_add(1).ok_or_else(unavailable)?;
        self.commit_stream(&stream, version, &head, &BTreeMap::new(), &BTreeMap::new())
            .await
    }

    pub async fn mark_chat_read(&self, space: Space, id: &str, seen: &str) -> Outcome<()> {
        let stream = format!("{}{id}", prefix(space));
        let (version, mut head) = self.chat_head(&stream).await?;
        // A stale tab can only acknowledge the exact reply it displayed.
        if head.turn.as_deref() == Some(seen) {
            head.turn = None;
            head.failed = false;
            self.commit_stream(&stream, version, &head, &BTreeMap::new(), &BTreeMap::new())
                .await?;
        }
        Ok(())
    }

    pub async fn remove_chat(&self, space: Space, id: &str) -> Outcome<()> {
        let stream = format!("{}{id}", prefix(space));
        let (version, head, events) = self.stream::<Head>(&stream).await?;
        let head = head.details();
        if head.title.is_empty() {
            return Err(missing());
        }
        self.commit_stream(&stream, version, &String::new(), &events, &BTreeMap::new())
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blank_legacy_previews_are_not_deletion_markers() {
        let title = " ".repeat(160);
        let read = Head::Read(title.clone()).details();
        assert_eq!(read.title, "Untitled chat");
        assert_eq!(read.unread(), None);
        let unread: Head = serde_json::from_value(serde_json::json!({
            "title": title, "turn": "original", "failed": true
        }))
        .unwrap();
        let head = unread.details();
        assert_eq!(head.title, read.title);
        assert_eq!(head.title_revision, 0);
        assert_eq!(head.turn.as_deref(), Some("original"));
        assert_eq!(head.unread(), Some("failed"));
    }

    #[test]
    fn legacy_chat_heads_preserve_deletions_and_unread_receipts() {
        let deleted: Head = serde_json::from_str(r#""""#).unwrap();
        assert!(deleted.details().title.is_empty());
        let read: Head = serde_json::from_str(r#""First   line\nMore context""#).unwrap();
        assert_eq!(read.details().title, "First line");
        let unread: Head =
            serde_json::from_str(r#"{"title":"Old conversation","turn":"turn-id","failed":true}"#)
                .unwrap();
        let head = unread.details();
        assert_eq!(head.title_revision, 0);
        assert_eq!(head.turn.as_deref(), Some("turn-id"));
        assert_eq!(head.unread(), Some("failed"));
        assert_eq!(
            automatic_title(&"🌿".repeat(100)),
            format!("{}…", "🌿".repeat(71))
        );
    }
}
