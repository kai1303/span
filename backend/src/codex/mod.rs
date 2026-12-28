mod activity;
mod cleanup;
mod events;
pub(crate) mod files;
mod policy;
mod publish;
mod running;
mod snapshot;
mod transport;

use crate::agent::instructions;
use events::Answer;
use serde_json::{json, Map, Value};
use transport::Transport;

type Result<T> = std::result::Result<T, &'static str>;
const INTERRUPTED: &str = "Codex stopped responding. Please try again.";
const LOGIN: &str = "Sign in with ChatGPT using codex login, then retry.";
const UNAVAILABLE: &str = "No default model is available for this Codex account.";
const UNSAFE_SESSION: &str = "Codex could not verify the restricted session. No commands were run.";

pub struct Session {
    cli: running::Turn,
    answer: Answer,
    input: Option<files::Files>,
    root: std::path::PathBuf,
    space: &'static str,
    mcp: Option<crate::mcp::Chat>,
}

impl Session {
    pub async fn start(
        mut prompt: Value,
        input: Option<files::Files>,
        space: &'static str,
        enable_mcp: bool,
    ) -> Result<Self> {
        let tools = input.is_some();
        if tools && enable_mcp {
            return Err(UNSAFE_SESSION);
        }
        let mcp = if enable_mcp {
            Some(crate::mcp::Chat::open(space).await?)
        } else {
            None
        };
        let mut cli = Transport::spawn(input.as_ref())?;
        let root = cli
            .directory
            .path()
            .canonicalize()
            .map_err(|_| INTERRUPTED)?;
        if let Some(files) = &input {
            prompt["chatFiles"] = json!(files.keys().collect::<Vec<_>>());
        }
        cli.request(1,"initialize",json!({
            "clientInfo":{"name":"workspace_agent","title":"Workspace Agent","version":env!("CARGO_PKG_VERSION")},
            "capabilities":{"experimentalApi":true}
        })).await?;
        cli.send(json!({"method":"initialized","params":{}}))
            .await?;
        let account = cli.request(2, "account/read", json!({})).await?;
        if account["account"]["type"] != "chatgpt" {
            return Err(LOGIN);
        }
        let catalog = cli.request(3, "model/list", json!({})).await?;
        let model = default_model(&catalog)?;
        let servers = disabled_servers(&cli.request(4, "config/read", json!({})).await?);
        let skills = cli
            .request(8, "skills/list", json!({"cwds":[root]}))
            .await?;
        let mut start = json!({
            "ephemeral":true,"model":model,"modelProvider":"openai",
            "approvalPolicy":"never","baseInstructions":instructions(tools),"cwd":root,
            "config":{"skills":{"config":policy::disabled_skills(&skills)},"mcp_servers":servers,"instructions":"","developer_instructions":""},
            "selectedCapabilityRoots":[]
        });
        if let Some(chat) = &mcp {
            start["dynamicTools"] = json!(chat.tools);
            start["baseInstructions"] = json!(crate::agent::span_instructions());
        }
        policy::scope(&mut start, &root, tools);
        let thread = cli.request(5, "thread/start", start).await?;
        policy::verify(&thread, &root, tools)?;
        let id = thread["thread"]["id"].as_str().ok_or(INTERRUPTED)?;
        let status = cli
            .request(
                6,
                "mcpServerStatus/list",
                json!({"threadId":id,"detail":"toolsAndAuthOnly","limit":100}),
            )
            .await?;
        check_tools(&status)?;
        let turn = cli
            .request(
                7,
                "turn/start",
                json!({
                    "threadId":id,"effort":"low","input":[{"type":"text","text":prompt.to_string()}]
                }),
            )
            .await?;
        let turn_id = turn["turn"]["id"].as_str().ok_or(INTERRUPTED)?;
        let cli = running::Turn::new(cli, id, turn_id);
        let answer = Answer::new(turn_id);
        Ok(Self {
            cli,
            answer,
            input,
            root,
            space,
            mcp,
        })
    }

    pub async fn next_event(&mut self) -> Result<Option<Value>> {
        while !self.answer.done {
            let event = match self.cli.next(self.mcp.as_mut()).await? {
                running::Event::Protocol(event) => event,
                running::Event::Tool(activity) => return Ok(Some(activity)),
            };
            if self.input.is_some() {
                if let Some(activity) = self.answer.tool_event(&event, &self.root) {
                    return Ok(Some(activity));
                }
            }
            let status = self.answer.activity(&event);
            if let Some(text) = self.answer.consume(&event)? {
                return Ok(Some(json!({"text":text})));
            }
            if let Some(status) = status {
                return Ok(Some(json!({"status":status})));
            }
        }
        self.cli.finish();
        if let Some(input) = self.input.take() {
            let root = self.root.clone();
            let space = self.space;
            let output = tokio::task::spawn_blocking(move || publish::finish(&root, &input, space))
                .await
                .map_err(|_| INTERRUPTED)??;
            return Ok(Some(json!({"outputs":output})));
        }
        Ok(None)
    }
}

fn default_model(catalog: &Value) -> Result<&str> {
    catalog["data"]
        .as_array()
        .and_then(|models| models.iter().find(|row| row["isDefault"] == true))
        .and_then(|row| row["model"].as_str())
        .ok_or(UNAVAILABLE)
}

// An empty override would merge with the user's configured MCP servers. Disable each by name.
fn disabled_servers(config: &Value) -> Map<String, Value> {
    config["config"]["mcp_servers"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.keys())
        .map(|name| (name.clone(), json!({"enabled":false})))
        .collect()
}

fn check_tools(status: &Value) -> Result<()> {
    if !status["nextCursor"].is_null()
        || !status["data"].as_array().is_some_and(|rows| {
            rows.iter()
                .all(|row| row["tools"].as_object().is_some_and(Map::is_empty))
        })
    {
        return Err(UNSAFE_SESSION);
    }
    Ok(())
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod tool_tests;
