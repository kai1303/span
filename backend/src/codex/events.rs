use super::{Result, INTERRUPTED, RATE_LIMITED};
use serde_json::Value;

pub struct Answer {
    turn: String,
    // One ordered answer, with item IDs so a completion can correct its streamed prefix.
    parts: Vec<(String, String)>,
    commentary: std::collections::HashMap<String, String>,
    pub replace: bool,
    emitted: bool,
    pub done: bool,
}

impl Answer {
    pub fn new(turn: &str) -> Self {
        Self {
            turn: turn.into(),
            parts: Vec::new(),
            commentary: Default::default(),
            replace: false,
            emitted: false,
            done: false,
        }
    }

    pub fn tool_event(&self, event: &Value, root: &std::path::Path) -> Option<Value> {
        let params = &event["params"];
        if params["turnId"] != self.turn {
            return None;
        }
        super::activity::event(event["method"].as_str()?, params, root)
    }

    // Public agent progress is separate from shell permissions and never includes reasoning.
    pub fn commentary(&mut self, event: &Value) -> Option<Value> {
        let p = &event["params"];
        if p["turnId"] != self.turn {
            return None;
        }
        let item = &p["item"];
        let method = event["method"].as_str()?;
        if method == "item/agentMessage/delta" {
            let id = p["itemId"].as_str()?;
            let text = self.commentary.get_mut(id)?;
            if text.len() >= 10000 {
                return None;
            }
            let delta = p["delta"].as_str()?;
            text.push_str(
                &delta[..delta.floor_char_boundary((10000 - text.len()).min(delta.len()))],
            );
            return Some(
                serde_json::json!({"commentary":{"id":id,"phase":"commentary","status":"streaming","text":text}}),
            );
        }
        if item["type"] != "agentMessage" || item["phase"] != "commentary" {
            return None;
        }
        let id = item["id"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 128)?;
        match method {
            "item/started" => {
                if self.commentary.len() < 30 {
                    self.commentary.entry(id.into()).or_default();
                }
                None
            }
            "item/completed" => {
                let prior = self.commentary.remove(id);
                let text = item["text"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .or(prior.as_deref())?;
                Some(
                    serde_json::json!({"commentary":{"id":id,"phase":"commentary","status":"complete","text":&text[..text.floor_char_boundary(text.len().min(10000))]}}),
                )
            }
            _ => None,
        }
    }

    // Transport labels only. Reasoning stays outside the reply.
    pub fn activity(&self, event: &Value) -> Option<&'static str> {
        let params = &event["params"];
        if params["turnId"] != self.turn || event["method"] != "item/started" {
            return None;
        }
        let item = &params["item"];
        match item["type"].as_str()? {
            "reasoning" => Some("thinking"),
            "agentMessage" if item["phase"] != "commentary" => Some("responding"),
            _ => None,
        }
    }

    pub fn consume(&mut self, event: &Value) -> Result<Option<String>> {
        let params = &event["params"];
        let item = &params["item"];
        if event["method"] == "turn/completed" && params["turn"]["id"] == self.turn {
            let turn = &params["turn"];
            if turn["status"] != "completed" || !self.emitted {
                let info = &turn["error"]["codexErrorInfo"];
                // Only a terminal, typed provider rejection can trigger another attempt.
                // A transient error notification may still be retried by the CLI itself.
                if turn["status"] == "failed"
                    && [
                        "responseTooManyFailedAttempts",
                        "httpConnectionFailed",
                        "responseStreamConnectionFailed",
                    ]
                    .iter()
                    .any(|key| info[*key]["httpStatusCode"] == 429)
                {
                    return Err(RATE_LIMITED);
                }
                return Err(match info.as_str() {
                    Some("usageLimitExceeded") => "Codex usage limit reached. Try again later.",
                    Some("unauthorized") => super::LOGIN,
                    _ => INTERRUPTED,
                });
            }
            self.done = true;
            return Ok(None);
        }
        if params["turnId"] != self.turn {
            return Ok(None);
        }
        self.replace = false;
        let method = event["method"].as_str();
        let delta = method == Some("item/agentMessage/delta");
        let id = if delta {
            params["itemId"].as_str()
        } else if matches!(method, Some("item/started" | "item/completed"))
            && item["type"] == "agentMessage"
            && item["phase"] != "commentary"
        {
            item["id"].as_str()
        } else {
            None
        };
        let Some(id) = id.filter(|id| !id.is_empty() && id.len() <= 128) else {
            return Ok(None);
        };
        let index = match self.parts.iter().position(|(key, _)| key == id) {
            Some(i) => i,
            None if delta => return Ok(None),
            None if self.parts.len() >= 100 => return Err(INTERRUPTED),
            None => {
                self.parts.push((id.into(), String::new()));
                self.parts.len() - 1
            }
        };
        if method == Some("item/started") {
            return Ok(None);
        }
        let Some(text) = (if delta {
            params["delta"].as_str()
        } else {
            item["text"].as_str()
        })
        .filter(|t| !t.is_empty()) else {
            return Ok(None);
        };
        let last = index + 1 == self.parts.len();
        let old = &mut self.parts[index].1;
        let suffix = if delta {
            Some(text)
        } else {
            text.strip_prefix(old.as_str())
        };
        if suffix == Some("") {
            return Ok(None);
        }
        if let Some(extra) = suffix {
            old.push_str(extra);
        } else {
            *old = text.to_owned();
        }
        if self.parts.iter().map(|(_, s)| s.len()).sum::<usize>() > 4_000_000 {
            return Err(INTERRUPTED);
        }
        if last {
            if let Some(extra) = suffix {
                self.emitted |= !extra.trim().is_empty();
                return Ok(Some(extra.to_owned()));
            }
        }
        let full: String = self.parts.iter().map(|(_, text)| text.as_str()).collect();
        self.emitted = !full.trim().is_empty();
        self.replace = true;
        Ok(Some(full))
    }
}
