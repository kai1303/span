// The approved documents remain authoritative. Never
// forward prior tool output, unapproved design notes or old line numbers.
use super::{agents::Role, coding_start, tools::open_text, Run};
use serde_json::{json, Value};
use std::{collections::BTreeSet, io::Read, path::Path};

pub(super) fn inspected(run: &Run) -> BTreeSet<String> {
    run.turns
        .iter()
        .filter(|t| t.role == Role::Intake && !t.discussion)
        .flat_map(|t| &t.activity)
        .map(|event| &event["tool"])
        .filter(|tool| tool["name"] == "read_file" && tool["outcome"] == "success")
        .filter_map(|tool| {
            let args: Value = serde_json::from_str(tool["arguments"].as_str()?).ok()?;
            let batch = args.get("also").is_some();
            let result: Value = if batch {
                serde_json::from_str(tool["result"].as_str()?).ok()?
            } else {
                Value::Null
            };
            // A batch can succeed with missing or deferred members.
            let items = std::iter::once(&args).chain(args["also"].as_array().into_iter().flatten());
            Some(
                items
                    .enumerate()
                    .filter_map(|(i, item)| {
                        if batch
                            && !matches!(result["excerpts"][i].as_str(), Some("Read" | "Reused"))
                        {
                            return None;
                        }
                        let name = item["path"].as_str()?.trim_start_matches("./");
                        (name.len() <= 180
                            && !name.split('/').any(|s| s.is_empty() || s.starts_with('.')))
                        .then(|| name.to_owned())
                    })
                    .collect::<Vec<_>>(),
            )
        })
        .flatten()
        .collect()
}

pub(super) fn words(s: &str) -> impl Iterator<Item = &str> {
    s.split(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-')))
        .map(|s| s.trim_start_matches("./").trim_end_matches('.'))
        .filter(|s| !s.is_empty())
}

// Cheap hints for common declarations, never a parser or a completeness claim.
pub(super) fn anchor(line: &str) -> Option<&str> {
    let mut tokens = line.split_ascii_whitespace().skip_while(|t| {
        matches!(
            *t,
            "export" | "default" | "async" | "pub" | "pub(crate)" | "pub(super)" | "public"
        )
    });
    if !matches!(
        tokens.next()?,
        "fn" | "struct" | "enum" | "function" | "class" | "interface" | "type" | "def" | "trait"
    ) {
        return None;
    }
    let name = tokens
        .next()?
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .next()?;
    (2..=48).contains(&name.len()).then_some(name)
}

fn build(
    root: &Path,
    files: BTreeSet<String>,
    scope: &str,
    tasks: &str,
    first: Option<&str>,
) -> Vec<Value> {
    let mentioned = words(scope).chain(words(tasks)).collect::<BTreeSet<_>>();
    let targets = words(first.unwrap_or_default()).collect::<BTreeSet<_>>();
    // Index approved task references once. A long Intake history must not
    // cause one scan of the checklist per file, or hide the initial target.
    let mut references = std::collections::BTreeMap::<&str, Vec<&str>>::new();
    for task in super::spec_kit::task_lines(tasks) {
        let id = &task[6..10];
        for name in words(task).filter(|name| files.contains(*name)) {
            let ids = references.entry(name).or_default();
            if ids.len() < 12 && ids.last() != Some(&id) {
                ids.push(id);
            }
        }
    }
    let mut entries = files
        .iter()
        .filter(|p| mentioned.contains(p.as_str()))
        .map(|p| (p, references.remove(p.as_str()).unwrap_or_default()))
        .collect::<Vec<_>>();
    entries.sort_by_key(|(path, ids)| {
        (
            !targets.contains(path.as_str()),
            std::cmp::Reverse(ids.len()),
        )
    });
    let mut excerpts = 0;
    let mut links = coding_start::Links::default();
    let mut map = Vec::new();
    let mut remaining = 3072;
    for (path, ids) in entries.into_iter().take(16) {
        let Ok(file) = open_text(root, path) else {
            continue;
        };
        let mut bytes = Vec::new();
        const LIMIT: usize = 192 * 1024;
        if file
            .take((LIMIT + 1) as u64)
            .read_to_end(&mut bytes)
            .is_err()
            || bytes.contains(&0)
        {
            continue;
        }
        if bytes.len() > LIMIT {
            let Some(end) = bytes[..LIMIT].iter().rposition(|b| *b == b'\n') else {
                continue;
            };
            bytes.truncate(end + 1);
        }
        let Ok(source) = std::str::from_utf8(&bytes) else {
            continue;
        };
        let mut symbols = source
            .lines()
            .enumerate()
            .filter_map(|(i, line)| anchor(line).map(|name| (name, i + 1)))
            .collect::<Vec<_>>();
        symbols.sort_by_key(|(name, _)| !mentioned.contains(name));
        let mut entry = json!({"path":path});
        if !ids.is_empty() {
            entry["tasks"] = json!(ids);
        }
        if !symbols.is_empty() {
            entry["anchors"] = json!(symbols
                .iter()
                .take(8)
                .map(|(name, line)| format!("{name}:{line}"))
                .collect::<Vec<_>>());
        }
        let size = entry.to_string().len() + 1;
        if size > remaining {
            continue;
        }
        remaining -= size;
        if let Some(task) = first.filter(|_| excerpts < 2 && targets.contains(path.as_str())) {
            if let Some(snippet) = coding_start::excerpt(path, source, task) {
                links.remember(&snippet);
                entry["excerpt"] = snippet;
                excerpts += 1;
            }
        }
        if first.is_some()
            && !targets.contains(path.as_str())
            && super::intake_discovery::source_parts(path).is_some()
        {
            links.attach(source, &mut entry);
        }
        map.push(entry);
    }
    map
}

pub(super) async fn attach(run: &Run, root: &Path, docs: &Value, prompt: &mut Value) {
    let files = inspected(run);
    let opening = run.spec_kit.is_some()
        && prompt["specKit"]["phase"] == "implement"
        && prompt["specKit"]["files"].is_object();
    if files.is_empty() && !opening {
        return;
    }
    let scope = if run.spec_kit.is_some() {
        ["research", "plan", "spec"]
            .iter()
            .filter_map(|key| docs[*key].as_str())
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        prompt["intake"].as_str().unwrap_or_default().to_string()
    };
    let tasks = docs["tasks"].as_str().unwrap_or_default().to_string();
    let root = root.to_owned();
    if let Ok((map, start)) = tokio::task::spawn_blocking(move || {
        let first = if opening {
            coding_start::first_task(&tasks)
        } else {
            None
        };
        let start = first.map(|line| coding_start::context(&root, line));
        (build(&root, files, &scope, &tasks, first), start)
    })
    .await
    {
        if let Some(start) = start {
            prompt["codingStart"] = start;
        }
        if !map.is_empty() {
            prompt["intakeMap"] = Value::Array(map);
        }
    }
}

#[tokio::test]
async fn only_successful_in_scope_reads_get_current_locations() {
    let root = tempfile::tempdir().unwrap();
    let mut run = super::tests::run(String::new());
    run.begin(Role::Intake, "scope");
    for path in [
        "./job.rs",
        "missing.rs",
        "inspected.rs",
        "failed.rs",
        ".env",
        "../other.rs",
    ] {
        assert!(run.record(
            json!({"tool":{"id":path,"name":"read_file","arguments":json!({"path":path}).to_string(),
            "status":"completed","outcome":if path=="failed.rs" {"failed"} else {"success"},
            "result":"Never send this output"}}),
        ));
    }
    run.finish_turn("scope");
    for path in ["job.rs", "inspected.rs", "failed.rs", "unseen.rs", ".env"] {
        std::fs::write(root.path().join(path), "// private\npub fn sample() {}\n").unwrap();
    }
    let mut prompt = json!({"intake":"job.rs, missing.rs, failed.rs, unseen.rs, .env"});
    attach(&run, root.path(), &Value::Null, &mut prompt).await;
    assert_eq!(
        prompt["intakeMap"],
        json!([{"path":"job.rs","anchors":["sample:2"]}])
    );
    let tasks = "- [ ] T002 Update `job.rs`.\n- [ ] T005 Check ./job.rs";
    std::fs::write(root.path().join("job.rs"), "fn changed() {}").unwrap();
    let map = build(root.path(), inspected(&run), "", tasks, None);
    assert_eq!(
        map,
        vec![json!({"path":"job.rs","tasks":["T002","T005"],"anchors":["changed:1"]})]
    );
}

#[tokio::test]
async fn only_successful_batch_members_carry_forward_to_agreement() {
    use super::{agents::Profile, spec_kit::Dossier, tools::Tools};
    let root = tempfile::tempdir().unwrap();
    let mut run = super::tests::run(String::new());
    run.spec_kit = Some(Dossier::new(json!({"title":"Exports"}), "").unwrap());
    run.begin(Role::Intake, "scope");
    for name in ["summary.rs", "totals.rs"] {
        std::fs::write(root.path().join(name), "pub fn total() {}\n").unwrap();
    }
    let mut tools = Tools::new(&run, Role::Intake, &Profile::default(), root.path());
    let request = json!({"tool":"read_file","arguments":{"path":"missing.rs","also":[{"path":"summary.rs"},{"path":"totals.rs"}]}});
    assert!(tools.begin(&request).is_ok());
    let (response, event) = tools.call(&request).await.unwrap();
    assert_eq!(response["success"], true);
    assert!(!event.to_string().contains("fn total"));
    assert!(run.record(event));
    run.finish_turn("Summary");
    assert_eq!(
        inspected(&run),
        BTreeSet::from(["summary.rs".into(), "totals.rs".into()])
    );
}

#[tokio::test]
async fn approved_first_task_uses_current_source_after_reload_and_only_successful_reads() {
    use super::{agents::Profile, spec_kit::Dossier, tools::Tools};
    let root = tempfile::tempdir().unwrap();
    let mut run = super::tests::run(String::new());
    run.spec_kit = Some(Dossier::new(json!({"title":"Exports"}), "").unwrap());
    run.begin(Role::Intake, "scope");
    for file in ["later.rs", "first.rs", "ignored.rs"] {
        std::fs::write(root.path().join(file), "// previous source\n").unwrap();
    }
    let mut tools = Tools::new(&run, Role::Intake, &Profile::default(), root.path());
    let call = json!({"tool":"read_file","arguments":{"path":"later.rs","also":[{"path":"missing.rs"},{"path":"first.rs"},{"path":"ignored.rs"}]}});
    let (_, event) = tools.call(&call).await.unwrap();
    assert!(run.record(event));
    run.finish_turn("discussion");
    let saved: Run = serde_json::from_value(serde_json::to_value(&run).unwrap()).unwrap();
    std::fs::write(root.path().join("first.rs"), "pub fn current() {}\n").unwrap();
    std::fs::write(root.path().join("missing.rs"), "fn unavailable() {}").unwrap();
    let docs = json!({"spec":"FR-001","plan":"implement","research":"approved","tasks":"- [ ] T001 [Testing] Run cargo test\n- [ ] T002 Edit first.rs and missing.rs\n- [ ] T003 Check later.rs\n- [ ] T004 Fix later.rs"});
    let mut prompt =
        json!({"specKit":{"phase":"implement","files":super::coding::opening_files(&docs)}});
    attach(&saved, root.path(), &docs, &mut prompt).await;
    assert_eq!(prompt["codingStart"]["taskId"], "T002");
    let map = prompt["intakeMap"].as_array().unwrap();
    assert_eq!(map.len(), 2);
    assert_eq!(map[0]["path"], "first.rs");
    assert_eq!(map[0]["excerpt"]["text"], "pub fn current() {}");
    assert!(map[1].get("excerpt").is_none());
    assert!(!prompt.to_string().contains("previous source"));
    let mut repair = json!({"phase":"repair"});
    attach(&saved, root.path(), &docs, &mut repair).await;
    assert!(repair.get("codingStart").is_none());
    assert!(!repair.to_string().contains("excerpt"));
}

#[test]
fn opening_links_are_current_bounded_and_only_from_approved_reads() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let first = "- [ ] T001 Implement sample in sensor.rs";
    let tasks = format!("{first}\n- [ ] T002 Change state.rs and unknown.rs");
    let paths = BTreeSet::from(["sensor.rs".into(), "state.rs".into(), "extra.rs".into()]);
    std::fs::write(
        root.join("sensor.rs"),
        "pub fn sample() -> Reading { todo!() }\n",
    )
    .unwrap();
    std::fs::write(
        root.join("state.rs"),
        "pub struct Reading {}\nlet password=sample();\nlet next=sample();\n",
    )
    .unwrap();
    for name in ["extra.rs", "unknown.rs"] {
        std::fs::write(root.join(name), "fn unrelated(){sample();}").unwrap();
    }
    let now = build(root, paths.clone(), "", &tasks, Some(first));
    assert_eq!(now.len(), 2);
    assert_eq!(now[1]["relatedLines"][0]["text"], "pub struct Reading {}");
    assert_eq!(now[1]["relatedLines"][1]["line"], 3);
    assert!(!json!(now).to_string().contains("password"));
    let repair = build(root, paths.clone(), "", &tasks, None);
    assert!(!json!(repair).to_string().contains("relatedLines"));
    std::fs::write(root.join("state.rs"), "pub struct Obsolete {}").unwrap();
    let changed = build(root, paths, "", &tasks, Some(first));
    assert!(changed[1].get("relatedLines").is_none());
}
