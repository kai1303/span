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
    pub reviews: Option<tokio::sync::mpsc::UnboundedReceiver<super::Review>>,
    calls: usize,
    investigation: Option<std::collections::HashSet<String>>,
    drafted: bool,
}

const LOOKUPS: usize = 5;

// Only pass public display references from the current call to the citation checker.
// The model already receives the full bounded result over its private connection.
fn investigation_references(data: &Value) -> Vec<Value> {
    let mut refs = vec![];
    let mut add = |item: &Value| {
        if let (Some(href), Some(title)) = (item["href"].as_str(), item["title"].as_str()) {
            if href.starts_with("#/") && href.len() <= 1024 && !title.is_empty() {
                refs.push(json!({"href":href,"title":title.chars().take(500).collect::<String>()}));
            }
        }
    };
    add(&data["record"]);
    for list in [&data["items"], &data["knowledge"]["items"]] {
        for item in list.as_array().into_iter().flatten().take(20) {
            add(item);
        }
    }
    for edge in data["relationships"]["links"]
        .as_array()
        .into_iter()
        .flatten()
        .take(24)
    {
        add(&edge["neighbor"]);
    }
    refs
}

impl Chat {
    pub fn for_investigation(&mut self) {
        self.tools
            .retain(|t| matches!(t["name"].as_str(), Some("span_search" | "span_get_record")));
        self.investigation = Some(Default::default());
    }

    pub async fn open(
        space: &str,
        factory: bool,
        triage: Option<(&str, &crate::factory::effort::Selection)>,
    ) -> Result<Self> {
        let factory = factory && matches!(space, "personal" | "ic");
        let mut service = Span::new(
            space,
            if factory {
                Access::Factory
            } else {
                Access::Chat
            },
        )?;
        let reviews = factory.then(|| {
            let (sender, receiver) = tokio::sync::mpsc::unbounded_channel();
            service.workspace.reviews = Some(sender);
            if let Some((chat, selection)) = triage {
                service.workspace.triage_chat = Some(chat.to_owned());
                service.workspace.intake_selection = Some(selection.clone());
            }
            receiver
        });
        let (left, right) = tokio::io::duplex(65536);
        let (server, client) = tokio::join!(service.serve(left), ().serve(right));
        let client = client.map_err(|_| UNAVAILABLE)?;
        let mut tools = Vec::new();
        for tool in client.list_all_tools().await.map_err(|_| UNAVAILABLE)? {
            let name = tool.name.as_ref();
            let change = factory && super::factory::WRITE.contains(&name);
            let allowed = change
                || (factory && super::factory::READ.contains(&name))
                || matches!(
                    name,
                    "span_search"
                        | "span_get_record"
                        | "span_draft_task"
                        | "span_draft_task_update"
                        | "span_draft_record_update"
                );
            if !allowed
                || !tool
                    .annotations
                    .is_some_and(|a| a.read_only_hint == Some(!change))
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
            reviews,
            calls: 0,
            investigation: None,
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
        let change = super::factory::WRITE.contains(&name);
        let draft = change
            || matches!(
                name,
                "span_draft_task" | "span_draft_task_update" | "span_draft_record_update"
            );
        let limited = self.investigation.is_some() && self.calls > LOOKUPS;
        let unknown = self.investigation.as_ref().is_some_and(|ids| {
            name == "span_get_record"
                && !params["arguments"]["id"]
                    .as_str()
                    .is_some_and(|id| ids.contains(id))
        });
        let (ok, mut data) = if limited {
            event["investigationLimited"] = json!(true);
            (
                false,
                json!({"error":"Lookup budget exhausted. Finish the report from existing evidence now. No more tool calls."}),
            )
        } else if unknown {
            (
                false,
                json!({"error":"Search first. Use an exact record ID from this turn's search or relationships."}),
            )
        } else if draft && self.drafted {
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
        if let Some(ids) = &mut self.investigation {
            if ok {
                for item in data["items"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|r| r["kind"] != "knowledge")
                    .chain(
                        data["relationships"]["links"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .map(|e| &e["neighbor"]),
                    )
                {
                    if let Some(id) = item["id"].as_str() {
                        ids.insert(id.to_owned());
                    }
                }
                event["investigationReferences"] = json!(investigation_references(&data));
            }
            let remaining = LOOKUPS.saturating_sub(self.calls);
            data["investigationBudget"] = if remaining == 0 {
                json!(
                    "Finish the report now using the evidence gathered. Do not request more tools."
                )
            } else {
                json!({"remaining":remaining})
            };
        }
        // Keep connector inputs and record contents out of the transcript.
        let summary = match (name, ok) {
            (_, _) if limited => "Lookup budget reached".to_owned(),
            (_, _) if unknown => "Search first for a record ID".to_owned(),
            (_, false) if change => data["error"]
                .as_str()
                .unwrap_or("Request failed")
                .to_owned(),
            ("factory_discover_context", true) => format!("{} matching tickets", data["total"]),
            ("factory_inspect_repository", true) => "Inspected committed source".to_owned(),
            ("factory_generate_tasks", true) => "Task generation started".to_owned(),
            ("factory_get_session", true) => data["stage"]
                .as_str()
                .unwrap_or("Sessions retrieved")
                .to_owned(),
            ("factory_generate_spec", true) if data["stage"] == "queued" => {
                "Spec generation queued".to_owned()
            }
            ("factory_generate_spec", true) => "Spec generation started".to_owned(),
            ("factory_revise_spec", true) => "Revision requested".to_owned(),
            ("factory_start_coding", true) => "Coding requested".to_owned(),
            (_, false) => "Failed".to_owned(),
            ("span_search", true) if data["scope"] == "all" => format!(
                "{} records, {} Knowledge results",
                data["total"], data["knowledge"]["total"]
            ),
            ("span_search", true) if data["scope"] == "knowledge" => {
                format!("{} Knowledge results", data["total"])
            }
            ("span_search", true) => format!("{} matching records", data["total"]),
            ("span_get_record", true) => "Record retrieved".to_owned(),
            _ => "Prepared for review".to_owned(),
        };
        if let Some(details) = super::IntakeActivity::project(name, ok, &data) {
            event["tool"]["details"] = json!(details);
        }
        event["tool"]["result"] = json!(summary);
        event["tool"]["status"] = json!("completed");
        event["tool"]["outcome"] = json!(if ok { "success" } else { "failed" });
        if change || (ok && name == "factory_get_session" && data["id"].is_string()) {
            self.drafted |= change;
            if ok {
                event["factorySession"] = data["id"].clone();
            }
        } else if draft && ok {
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
    async fn investigation_budget() {
        let mut chat = Chat::open("example", false, None).await.unwrap();
        chat.for_investigation();
        assert_eq!(chat.tools.len(), 2);
        assert!(chat
            .begin(&json!({"tool":"span_draft_task","arguments":{}}))
            .is_err());
        let get = json!({"tool":"span_get_record","arguments":{"id":"absent"}});
        let (first, event) = chat.call(&get).await.unwrap();
        assert_eq!(first["success"], false);
        assert!(event["tool"]["result"]
            .as_str()
            .unwrap()
            .contains("Search first"));
        chat.calls = 5;
        let (result, event) = chat.call(&get).await.unwrap();
        assert_eq!(result["success"], false);
        assert!(result.to_string().contains("Finish"));
        assert_eq!(event["investigationLimited"], true);
        chat.calls = 10;
        assert!(chat.begin(&get).is_err());
    }

    #[test]
    fn investigation_citations() {
        let result = json!({"items":[{"href":"#/tasks/task","title":"Task","snippet":"private body"}],
            "knowledge":{"items":[{"href":"#/knowledge?node=api","title":"API"}]},
            "record":{"href":"#/services/ledger","title":"Ledger","description":"private"},
            "relationships":{"links":[{"neighbor":{"href":"#/documents/guide","title":"Guide"}}]}});
        let citations = investigation_references(&result);
        assert_eq!(citations.len(), 4);
        assert!(!json!(citations).to_string().contains("private"));
    }

    #[tokio::test]
    async fn scope_factory_tools() {
        for (space, enabled, count) in [
            ("personal", true, 12),
            ("ic", true, 12),
            ("ic-example", true, 5),
            ("example", true, 5),
            ("ic", false, 5),
        ] {
            let chat = Chat::open(space, enabled, None).await.unwrap();
            assert_eq!(chat.tools.len(), count);
            assert_eq!(chat.reviews.is_some(), count == 12);
            assert_eq!(
                chat.begin(&json!({"tool":"factory_generate_spec","arguments":{}}))
                    .is_ok(),
                count == 12
            );
        }
    }

    #[tokio::test]
    #[ignore = "run inside tests/span-mcp.mjs with SPAN_TEST_CHAT=1"]
    async fn chat_search_pages() {
        assert!(std::env::var("WORKSPACE_TEST_DB")
            .unwrap()
            .starts_with("workspace_test_"));
        let mut chat = Chat::open("example", false, None).await.unwrap();
        let (reply, event) = chat
            .call(&json!({"tool":"span_search","arguments":{"scope":"all","query":"rollback"}}))
            .await
            .unwrap();
        assert_eq!(reply["success"], true);
        let data: Value =
            serde_json::from_str(reply["contentItems"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(data["engine"], "meilisearch");
        assert_eq!(data["total"], 1);
        assert_eq!(data["knowledge"]["total"], 2);
        assert!(data["knowledge"]["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["snippet"] == "Includes Check rollback"));
        assert_eq!(event["tool"]["arguments"], "");
        assert!(!event.to_string().contains("rollback"));
    }

    #[tokio::test]
    async fn chat_rejects_unscoped_calls_and_direct_writes() {
        assert!(Chat::open("../personal", false, None).await.is_err());
        let mut chat = Chat::open("example", false, None).await.unwrap();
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
