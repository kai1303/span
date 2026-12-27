use super::files;
use serde_json::{json, Value};
use std::path::Path;

fn clipped(text: &str, max: usize) -> String {
    if text.len() <= max {
        text.into()
    } else {
        format!(
            "{}\n… output shortened",
            &text[..text.floor_char_boundary(max)]
        )
    }
}

fn changes(item: &Value, root: &Path) -> Option<Value> {
    let mut list = Vec::new();
    for change in item["changes"].as_array()?.iter().take(20) {
        let path = Path::new(change["path"].as_str()?);
        let name = path.strip_prefix(root).unwrap_or(path).to_str()?;
        if !files::valid(name) {
            continue;
        }
        let raw = clipped(change["diff"].as_str()?, 3500);
        let patch = match change["kind"]["type"].as_str()? {
            "add" => files::diff(name, None, Some(&raw)),
            "delete" => files::diff(name, Some(&raw), None),
            _ => raw,
        };
        list.push(json!({"path":name,"diff":patch}));
    }
    Some(json!({"changes":list}))
}

// Convert only typed app-server events, never messages containing tool-shaped text.
pub fn event(method: &str, params: &Value, root: &Path) -> Option<Value> {
    if method == "item/commandExecution/outputDelta" {
        return Some(
            json!({"toolDelta":{"id":params["itemId"].as_str()?,"text":clipped(params["delta"].as_str()?,16000)}}),
        );
    }
    let completed = match method {
        "item/started" => false,
        "item/completed" => true,
        _ => return None,
    };
    let item = &params["item"];
    let id = item["id"].as_str()?;
    let (name, args) = match item["type"].as_str()? {
        "agentMessage" if completed && item["phase"] == "commentary" => {
            return Some(
                json!({"commentary":{"id":id,"phase":"commentary","status":"complete","text":clipped(item["text"].as_str()?,10000)}}),
            )
        }
        "commandExecution" => (
            "shell",
            json!({"command":clipped(item["command"].as_str()?,12000)}),
        ),
        "fileChange" => ("fileChange", changes(item, root)?),
        _ => return None,
    };
    let args = args.to_string();
    let args = if args.len() > 95000 {
        r#"{"preview":"Input too large to display"}"#
    } else {
        &args
    };
    let mut tool = json!({"name":name,"id":id,"arguments":args,"status":"running"});
    if completed {
        let success =
            item["status"] == "completed" && item["exitCode"].as_i64().is_none_or(|code| code == 0);
        tool["status"] = json!(if success { "completed" } else { "interrupted" });
        if !success {
            tool["outcome"] = json!(if item["status"] == "declined" {
                "declined"
            } else {
                "failed"
            });
        }
        if name == "shell" {
            let output = clipped(item["aggregatedOutput"].as_str().unwrap_or_default(), 16000);
            let code = item["exitCode"]
                .as_i64()
                .map(|n| format!("Exit {n}"))
                .unwrap_or_default();
            tool["result"] = json!(format!("{code}\n{output}").trim());
        }
    }
    Some(json!({"tool":tool}))
}
