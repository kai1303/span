// Bridge only the tools discovered on this turn's private MCP connection.
use super::{Access, Result, Span, UNAVAILABLE};
use rmcp::{
    model::CallToolRequestParams, service::RunningService, RoleClient, RoleServer, ServiceExt,
};
use serde_json::{json, Value};

pub struct Chat {
    _server: RunningService<RoleServer, Span>,
    client: RunningService<RoleClient, ()>,
    pub tools: Vec<Value>,
    calls: usize,
    drafted: bool,
}

impl Chat {
    pub async fn open(space: &str) -> Result<Self> {
        let service = Span::new(space, Access::Chat)?;
        let (left, right) = tokio::io::duplex(65536);
        let (server, client) = tokio::join!(service.serve(left), ().serve(right));
        let client = client.map_err(|_| UNAVAILABLE)?;
        let mut tools = Vec::new();
        for tool in client.list_all_tools().await.map_err(|_| UNAVAILABLE)? {
            if !matches!(
                tool.name.as_ref(),
                "span_search"
                    | "span_get_record"
                    | "span_draft_task"
                    | "span_draft_task_update"
                    | "span_draft_record_update"
            ) || !tool
                .annotations
                .is_some_and(|a| a.read_only_hint == Some(true))
            {
                return Err(UNAVAILABLE);
            }
            tools.push(
                json!({"type":"function","name":tool.name,"description":tool.description,
                "inputSchema":tool.input_schema,"deferLoading":false}),
            );
        }
        Ok(Self {
            _server: server.map_err(|_| UNAVAILABLE)?,
            client,
            tools,
            calls: 0,
            drafted: false,
        })
    }

    pub fn begin(&self, params: &Value) -> Result<Value> {
        const INVALID: &str = "Invalid Span MCP tool call.";
        let name = params["tool"].as_str().ok_or(INVALID)?;
        if !self.tools.iter().any(|tool| tool["name"] == name) || !params["namespace"].is_null() {
            return Err(INVALID);
        }
        if self.calls >= 10 {
            return Err("Span MCP reached its ten-call limit. Narrow the question.");
        }
        if !params["arguments"].is_object() {
            return Err(INVALID);
        }
        Ok(
            json!({"tool":{"id":format!("span-{}",self.calls+1),"name":name,"mcp_logo_host":"Span","arguments":"","status":"running"}}),
        )
    }

    pub async fn call(&mut self, params: &Value) -> Result<(Value, Value)> {
        const INVALID: &str = "Invalid Span MCP tool call.";
        let mut event = self.begin(params)?;
        let name = params["tool"].as_str().ok_or(INVALID)?;
        let args = params["arguments"].as_object().ok_or(INVALID)?.clone();
        self.calls += 1;
        let draft = matches!(
            name,
            "span_draft_task" | "span_draft_task_update" | "span_draft_record_update"
        );
        let (ok, data) = if draft && self.drafted {
            (false, json!({"error":"One draft per message."}))
        } else {
            match self
                .client
                .call_tool(CallToolRequestParams::new(name.to_owned()).with_arguments(args))
                .await
            {
                Ok(result) => (
                    result.is_error == Some(false),
                    result.structured_content.ok_or(INVALID)?,
                ),
                Err(_) => (false, json!({"error":"Check the tool arguments."})),
            }
        };
        // Keep connector inputs and record contents out of the transcript.
        let summary = match (name, ok) {
            (_, false) => "Failed".to_owned(),
            ("span_search", true) => format!("{} matching records", data["total"]),
            ("span_get_record", true) => "Record retrieved".to_owned(),
            _ => "Prepared for review".to_owned(),
        };
        event["tool"]["result"] = json!(summary);
        event["tool"]["status"] = json!("completed");
        event["tool"]["outcome"] = json!(if ok { "success" } else { "failed" });
        if draft && ok {
            self.drafted = true;
            let key = if name == "span_draft_record_update" {
                "recordUpdate"
            } else if name == "span_draft_task_update" {
                "taskUpdate"
            } else {
                "taskDraft"
            };
            event[key] = data["draft"].clone();
        }
        let result =
            json!({"success":ok,"contentItems":[{"type":"inputText","text":data.to_string()}]});
        Ok((result, event))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn chat_rejects_unscoped_calls_and_direct_writes() {
        assert!(Chat::open("../personal").await.is_err());
        let mut chat = Chat::open("example").await.unwrap();
        assert_eq!(chat.tools.len(), 5);
        for params in [
            json!({"tool":"span_create_task","arguments":{}}),
            json!({"tool":"span_set_task_status","arguments":{}}),
            json!({"tool":"span_search","arguments":{},"namespace":"another"}),
        ] {
            assert!(chat.call(&params).await.is_err());
        }
        let request = json!({"tool":"span_search","arguments":{"limit":99}});
        let start = chat.begin(&request).unwrap();
        assert_eq!(start["tool"]["status"], "running");
        assert_eq!(start["tool"]["arguments"], "");
        let (answer, event) = chat.call(&request).await.unwrap();
        assert_eq!(start["tool"]["id"], event["tool"]["id"]);
        assert_eq!(answer["success"], false);
        assert_eq!(event["tool"]["outcome"], "failed");
        assert!(event.get("taskDraft").is_none());
        chat.drafted = true;
        for name in [
            "span_draft_task",
            "span_draft_task_update",
            "span_draft_record_update",
        ] {
            let (answer, event) = chat
                .call(&json!({"tool":name, "arguments":{}}))
                .await
                .unwrap();
            assert_eq!(answer["success"], false);
            assert!(answer["contentItems"][0]["text"]
                .as_str()
                .unwrap()
                .contains("One draft"));
            assert!(event.get("taskUpdate").is_none());
        }
    }
}
