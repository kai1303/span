use super::{Result, INTERRUPTED};
use serde_json::Value;

pub struct Answer {
    turn: String,
    item: Option<String>,
    emitted: bool,
    pub done: bool,
}

impl Answer {
    pub fn new(turn: &str) -> Self {
        Self {
            turn: turn.into(),
            item: None,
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
                return Err(match turn["error"]["codexErrorInfo"].as_str() {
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
        let token = match event["method"].as_str() {
            Some("item/started")
                if item["type"] == "agentMessage" && item["phase"] != "commentary" =>
            {
                self.item = item["id"].as_str().map(str::to_owned);
                None
            }
            Some("item/agentMessage/delta")
                if self.item.is_some() && params["itemId"].as_str() == self.item.as_deref() =>
            {
                params["delta"].as_str()
            }
            Some("item/completed")
                if !self.emitted
                    && item["type"] == "agentMessage"
                    && item["phase"] != "commentary" =>
            {
                item["text"].as_str()
            }
            _ => None,
        };
        if let Some(text) = token.filter(|s| !s.is_empty()) {
            self.emitted |= !text.trim().is_empty();
            return Ok(Some(text.to_owned()));
        }
        Ok(None)
    }
}
