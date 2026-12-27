use super::{Result, UNSAFE_SESSION};
use serde_json::{json, Value};
use std::path::Path;
use tokio::process::Command;

const PROFILE: &str = "workspace-chat";

pub fn configure(command: &mut Command, tools: bool) {
    if !tools {
        command.args([
            "-c",
            "features.shell_tool=false",
            "-c",
            r#"sandbox_mode="read-only""#,
        ]);
        return;
    }
    // Normal workspace-write can read elsewhere on the Mac. Only grant minimal runtime reads.
    for flag in [
        r#"permissions.workspace-chat={filesystem={":minimal"="read",":workspace_roots"="write"},network={enabled=false}}"#,
        r#"default_permissions="workspace-chat""#,
        r#"shell_environment_policy.inherit="none""#,
        r#"shell_environment_policy.set={PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"}"#,
        "features.shell_tool=true",
        "allow_login_shell=false",
    ] {
        command.arg("-c").arg(flag);
    }
}

pub fn scope(start: &mut Value, root: &Path, tools: bool) {
    if tools {
        start["permissions"] = json!(PROFILE);
        start["runtimeWorkspaceRoots"] = json!([root]);
    } else {
        start["sandbox"] = json!("read-only");
        start["environments"] = json!([]);
        start["runtimeWorkspaceRoots"] = json!([]);
    }
}

pub fn verify(thread: &Value, root: &Path, tools: bool) -> Result<()> {
    let sandbox = &thread["sandbox"];
    let safe = if tools {
        thread["activePermissionProfile"] == json!({"id":PROFILE,"extends":null})
            && thread["runtimeWorkspaceRoots"] == json!([root])
            && thread["cwd"] == json!(root)
            && sandbox["type"] == "workspaceWrite"
            && sandbox["writableRoots"] == json!([])
            && sandbox["excludeTmpdirEnvVar"] == true
            && sandbox["excludeSlashTmp"] == true
    } else {
        sandbox["type"] == "readOnly"
    };
    if !safe
        || thread["approvalPolicy"] != "never"
        || sandbox["networkAccess"] != false
        || thread["modelProvider"] != "openai"
    {
        return Err(UNSAFE_SESSION);
    }
    Ok(())
}

pub fn disabled_skills(list: &Value) -> Vec<Value> {
    list["data"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|group| group["skills"].as_array().into_iter().flatten())
        .filter_map(|skill| skill["path"].as_str())
        .map(|path| json!({"path":path,"enabled":false}))
        .collect()
}
