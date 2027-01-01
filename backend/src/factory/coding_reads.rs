//! Bounded worktree excerpts for the writable phase only.
use super::tools::{open_text, source, Result, UNAVAILABLE};
use serde_json::{json, Value};
use std::{io::Read, path::Path};

pub(super) fn excerpt(
    root: &Path,
    path: &str,
    args: &Value,
    start: usize,
    end: usize,
    tight: bool,
) -> Result<Value> {
    let (height, bytes) = if tight { (40, 3000) } else { (80, 6000) };
    if let Some(find) = args["find"].as_str() {
        let context = args["contextLines"]
            .as_u64()
            .unwrap_or(if tight { 1 } else { 3 }) as usize;
        return find_excerpt(root, path, find, start, context, bytes);
    }
    let mut data = source(root, path, false, (start, end.min(start + height - 1)))?;
    let text = data["text"].as_str().ok_or(UNAVAILABLE)?;
    if text.len() > bytes {
        // Never return a partial line or cache it as a complete one.
        let Some(last) = text.as_bytes()[..bytes].iter().rposition(|&b| b == b'\n') else {
            return Err(
                "Line exceeds the excerpt limit. Inspect only the needed columns with the shell.",
            );
        };
        let body = &text[..=last];
        let next = start + body.lines().count();
        data = json!({"text":body,"startLine":start,"shortened":true,"nextLine":next});
    }
    Ok(data)
}

// Literal search within a known allowed file, never a shell command or regex.
// Reject incomplete snapshots rather than claiming a false negative.
fn find_excerpt(
    root: &Path,
    path: &str,
    find: &str,
    start: usize,
    context: usize,
    bytes: usize,
) -> Result<Value> {
    const MAX: usize = 8 * 1024 * 1024;
    let mut text = String::new();
    open_text(root, path)?
        .take((MAX + 1) as u64)
        .read_to_string(&mut text)
        .map_err(|_| UNAVAILABLE)?;
    if text.len() > MAX || text.contains('\0') {
        return Err(UNAVAILABLE);
    }
    let mut lines = text.split_inclusive('\n').enumerate();
    let mut offset = 0;
    let Some((index, line)) = lines.find(|(index, line)| {
        if index + 1 >= start && line.contains(find) {
            return true;
        }
        offset += line.len();
        false
    }) else {
        return Ok(json!({"found":false,"startLine":start}));
    };
    if index >= 1_000_000 || line.len() > bytes {
        return Err(UNAVAILABLE);
    }
    let mut first = index;
    let mut begin = offset;
    let mut end = offset + line.len();
    for prev in text[..offset].rsplit_terminator('\n').take(context) {
        if end - begin + prev.len() + 1 > bytes {
            break;
        }
        first -= 1;
        begin -= prev.len() + 1;
    }
    for (_, next) in lines.by_ref().take(context) {
        if end - begin + next.len() > bytes {
            break;
        }
        end += next.len();
    }
    let mut result = json!({"found":true,"matchLine":index+1,"startLine":first+1,"text":&text[begin..end],"shortened":end<text.len()});
    if offset + line.len() < text.len() && index + 1 < 1_000_000 {
        result["nextMatchFrom"] = json!(index + 2);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::{
        agents::{Profile, Role},
        tests::run,
        tools::Tools,
    };
    use std::fs;

    async fn read(tools: &mut Tools, args: Value) -> Value {
        let (reply, activity) = tools
            .call(&json!({"tool":"read_file","arguments":args}))
            .await
            .unwrap();
        assert_eq!(reply["success"], true);
        assert_eq!(reply["contentItems"].as_array().unwrap().len(), 1);
        assert!(!activity.to_string().contains("private_literal"));
        serde_json::from_str(reply["contentItems"][0]["text"].as_str().unwrap()).unwrap()
    }

    #[tokio::test]
    async fn mixes_literal_search_and_ranges_in_one_call_and_keeps_order() {
        let root = tempfile::tempdir().unwrap();
        let run = run(String::new());
        let mut tools = Tools::new(&run, Role::Coding, &Profile::default(), root.path());
        fs::write(
            root.path().join("a.rs"),
            "ignored\nλ\r\nprivate_literal()\nnext\nlast\nprivate_literal()",
        )
        .unwrap();
        fs::write(root.path().join("b.rs"), "other\nbody\n").unwrap();
        let data=read(&mut tools,json!({"path":"a.rs","find":"private_literal()","contextLines":1,"also":[
            {"path":"b.rs","startLine":2},{"path":"a.rs","find":"private_literal()","startLine":4,"contextLines":0},
            {"path":"b.rs","find":"b.*"},{"path":"../escape","find":"x"}
        ]})).await;
        let results = &data["results"];
        assert_eq!(results[0]["text"], "λ\r\nprivate_literal()\nnext\n");
        assert_eq!(results[0]["startLine"], 2);
        assert_eq!(results[0]["matchLine"], 3);
        assert_eq!(results[0]["nextMatchFrom"], 4);
        assert_eq!(results[1]["text"], "body\n");
        assert_eq!(results[2]["matchLine"], 6);
        assert_eq!(results[2]["text"], "private_literal()");
        assert_eq!(results[3]["found"], false);
        assert_eq!(results[4]["error"], UNAVAILABLE);
        assert_eq!(results[2]["call"], results[0]["call"]);
    }

    #[test]
    fn search_is_coding_only_and_validated_before_any_read() {
        let run = run(String::new());
        let root = tempfile::tempdir().unwrap();
        let p = Profile::default();
        let search = json!({"tool":"read_file","arguments":{"path":"job.rs","find":"fn run"}});
        for role in [Role::Intake, Role::Testing, Role::Review, Role::Delivery] {
            assert!(Tools::new(&run, role, &p, root.path())
                .begin(&search)
                .is_err());
        }
        let tools = Tools::new(&run, Role::Coding, &p, root.path());
        assert!(tools.begin(&search).is_ok());
        for item in [
            json!({"find":" "}),
            json!({"find":"a\nb"}),
            json!({"find":"λ".repeat(65)}),
            json!({"find":"x","endLine":7}),
            json!({"find":"x","contextLines":13}),
            json!({"contextLines":2}),
        ] {
            let mut item = item;
            item["path"] = json!("job.rs");
            assert!(tools
                .begin(&json!({"tool":"read_file","arguments":{"path":"job.rs","also":[item]}}))
                .is_err());
        }
        fs::write(root.path().join("binary"), "a\0b").unwrap();
        fs::write(root.path().join(".env.local"), "a").unwrap();
        std::os::unix::fs::symlink("binary", root.path().join("link")).unwrap();
        for path in ["binary", ".env.local", "link"] {
            assert!(find_excerpt(root.path(), path, "a", 1, 3, 6000).is_err());
        }
    }

    #[tokio::test]
    async fn opening_reuse_checks_current_bytes_and_preserves_new_lines() {
        let root = tempfile::tempdir().unwrap();
        let run = run(String::new());
        let mut tools = Tools::new(&run, Role::Coding, &Profile::default(), root.path());
        let body = (1..=32)
            .map(|i| format!("fn distinct_{i}() {{}}\n"))
            .collect::<String>();
        tools.budget.seed_opening(&json!({"intakeMap":[{"path":"a.rs","excerpt":{"startLine":1,"text":body.trim_end()}}],
           "codingStart":{"rules":{"RULES.md":body,"missing":null}},"specKit":{"files":{"tasks.md":body}}}));
        fs::create_dir_all(root.path().join("specs/001-span")).unwrap();
        for path in ["RULES.md", "specs/001-span/tasks.md", "missing"] {
            fs::write(root.path().join(path), &body).unwrap();
            let result = read(&mut tools, json!({"path":path})).await;
            if path == "missing" {
                assert_eq!(result["text"], body);
            } else {
                assert_eq!(result["segments"][0]["unchangedSinceOpening"], true);
            }
        }
        let current = format!("// inserted\n{}", body.replace("distinct_18", "new_code"));
        fs::write(root.path().join("a.rs"), &current).unwrap();
        let result = read(&mut tools, json!({"path":"./a.rs"})).await;
        assert_eq!(result["segments"][1]["sourceStartLine"], 1);
        assert_eq!(result["segments"][1]["unchangedSinceOpening"], true);
        assert!(result.to_string().contains("inserted") && result.to_string().contains("new_code"));
        assert_eq!(
            read(&mut tools, json!({"path":"a.rs","refresh":true})).await["text"],
            current
        );
        tools.context_compacted();
        assert_eq!(
            read(&mut tools, json!({"path":"a.rs"})).await["text"],
            current
        );
    }

    #[tokio::test]
    async fn pressure_tracks_latest_input_and_resets_after_compaction() {
        let root = tempfile::tempdir().unwrap();
        let run = run(String::new());
        let mut tools = Tools::new(&run, Role::Coding, &Profile::default(), root.path());
        let path = json!({"path":"job","refresh":true});
        fs::write(root.path().join("job"), "one\n".repeat(200)).unwrap();
        tools.observe_context(&json!({"totalTokens":900000,"inputTokens":59999}));
        let first = read(&mut tools, path.clone()).await;
        assert_eq!(first["nextLine"], 81);
        assert!(first.get("notices").is_none());
        for size in [60_000, 72_000] {
            tools.observe_context(&json!({"inputTokens":size}));
            let result = read(&mut tools, path.clone()).await;
            assert_eq!(result["nextLine"], 41);
            assert_eq!(result["notices"].as_array().unwrap().len(), 1);
            assert!(read(&mut tools, path.clone())
                .await
                .get("notices")
                .is_none());
        }
        tools.context_compacted();
        assert_eq!(read(&mut tools, path.clone()).await["nextLine"], 81);
        tools.observe_context(&json!({"inputTokens":60000}));
        assert!(read(&mut tools, path).await["notices"].is_array());
        let mut review = Tools::new(&run, Role::Review, &Profile::default(), root.path());
        review.observe_context(&json!({"inputTokens":78000}));
        let full = read(&mut review, json!({"path":"job"})).await;
        assert_eq!(full["shortened"], false);
        assert!(full.get("notices").is_none());
    }
}
