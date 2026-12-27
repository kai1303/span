use super::*;
use std::{fs, os::unix::fs::symlink, path::Path};

#[test]
fn permissions_must_match_the_chat_and_deny_broader_access() {
    let root = Path::new("/test/chat");
    let thread = json!({"activePermissionProfile":{"id":"workspace-chat","extends":null},"approvalPolicy":"never",
        "runtimeWorkspaceRoots":[root],"cwd":root,"modelProvider":"openai",
        "sandbox":{"type":"workspaceWrite","writableRoots":[],"networkAccess":false,"excludeTmpdirEnvVar":true,"excludeSlashTmp":true}});
    assert!(policy::verify(&thread, root, true).is_ok());
    assert!(policy::verify(&thread, root, false).is_err());
    for (pointer, value) in [
        ("/sandbox/writableRoots", json!(["/tmp"])),
        ("/sandbox/networkAccess", json!(true)),
        ("/sandbox/type", json!("dangerFullAccess")),
        ("/activePermissionProfile/id", json!(":workspace")),
        ("/cwd", json!("/")),
        ("/runtimeWorkspaceRoots", json!(["/"])),
    ] {
        let mut changed = thread.clone();
        *changed.pointer_mut(pointer).unwrap() = value;
        assert_eq!(policy::verify(&changed, root, true), Err(UNSAFE_SESSION));
    }
}

#[test]
fn only_this_turn_can_report_execution() {
    let answer = Answer::new("active");
    let root = Path::new("/test");
    let mut e = json!({"method":"item/completed","params":{"turnId":"wrong","item":{
        "type":"commandExecution","id":"call1","command":"false","status":"failed","exitCode":1,
        "aggregatedOutput":"test failure","privateField":"secret"}}});
    assert!(answer.tool_event(&e, root).is_none());
    e["params"]["turnId"] = json!("active");
    let result = answer.tool_event(&e, root).unwrap();
    assert_eq!(result["tool"]["outcome"], "failed");
    assert_eq!(result["tool"]["result"], "Exit 1\ntest failure");
    assert!(!result.to_string().contains("secret"));
    for kind in ["reasoning", "agentMessage", "mcpToolCall"] {
        e["params"]["item"]["type"] = json!(kind);
        assert!(answer.tool_event(&e, root).is_none());
    }
}

#[test]
fn reject_unscoped_and_oversized_files() {
    for bad in [
        "a/../secret",
        "/a",
        ".env",
        "a/.git/config",
        "a\\b",
        "",
        "a//b",
        "foo\nbar",
    ] {
        assert!(files::inputs(json!([{"path":bad,"content":"a"}])).is_err());
    }
    for content in ["a".repeat(files::LIMIT + 1), "a\0b".into()] {
        assert!(files::inputs(json!([{"path":"a","content":content}])).is_err());
    }
    let row = json!({"path":"a","content":"b"});
    assert!(files::inputs(json!([row, row])).is_err());
}

#[test]
fn disk_changes_include_shell_writes_and_deletions() {
    let dir = tempfile::tempdir().unwrap();
    let initial = files::inputs(
        json!([{"path":"plan/brief.md","content":"yesterday\n"},{"path":"gone","content":"old"}]),
    )
    .unwrap();
    files::write(dir.path(), &initial).unwrap();
    fs::write(dir.path().join("plan/brief.md"), "today\n").unwrap();
    fs::remove_file(dir.path().join("gone")).unwrap();
    fs::write(dir.path().join("new"), "ready").unwrap();
    let actual = snapshot::collect(dir.path()).unwrap();
    let output = files::results(&initial, &actual);
    assert_eq!(output["files"].as_array().unwrap().len(), 2);
    let changes = &output["changes"];
    assert_eq!(changes[0]["kind"], "deleted");
    assert_eq!(changes[1]["kind"], "modified");
    assert!(changes[1]["patch"]
        .as_str()
        .unwrap()
        .contains("-yesterday\n+today"));
    assert_eq!(changes[2]["kind"], "added");
}

#[test]
fn reject_links_including_linked_directories() {
    let dir = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let path = dir.path().join("export");
    let source = other.path().join("data");
    fs::write(&source, "private").unwrap();
    symlink(other.path(), &path).unwrap();
    assert!(snapshot::collect(dir.path()).is_err());
    fs::remove_file(&path).unwrap();
    fs::hard_link(&source, &path).unwrap();
    assert!(snapshot::collect(dir.path()).is_err());
}
