use super::{skills, Result, UNSAFE_SESSION};
use serde_json::{json, Value};
use std::path::Path;
use tokio::process::Command;

pub(crate) const PROFILE: &str = "workspace-chat";
pub(crate) const FILESYSTEM: &str = r#"permissions.workspace-chat={filesystem={":minimal"="read",":workspace_roots"="write"},network={enabled=false}}"#;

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
        FILESYSTEM,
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

// Factory can enable only the exact staged skill. Chat uses a verified catalog path.
// A user or project skill with the same name is never a fallback.
pub fn skill_config(
    list: &Value,
    factory_skill: Option<(&str, &Path)>,
    selected: Option<&Path>,
) -> Result<Vec<Value>> {
    let mut found = false;
    let mut config = Vec::new();
    if factory_skill.is_some_and(|(_, path)| Some(path) == selected) {
        return Err(UNSAFE_SESSION);
    }
    for skill in skills::items(list) {
        let Some(path) = skill["path"].as_str() else {
            continue;
        };
        let enabled = factory_skill
            .is_some_and(|(name, expected)| expected == Path::new(path) && skill["name"] == name)
            && skill["scope"] == "repo"
            && skill["enabled"] == true;
        found |= enabled;
        let chat = selected == Some(Path::new(path))
            && skill["enabled"] == true
            && matches!(skill["scope"].as_str(), Some("user" | "system"));
        config.push(json!({"path":path,"enabled":enabled||chat}));
    }
    if factory_skill.is_some() && !found {
        return Err("Codex could not load the native Spec Kit skill. Check the CLI version and project skill permissions.");
    }
    Ok(config)
}
