use super::field;
use serde_json::{json, Value};
use std::collections::HashMap;

// Exact, case-sensitive keys. User values never enter Meilisearch filter syntax.
pub fn filter_key(value: &str) -> String {
    use sha2::{Digest, Sha256};
    format!("{:x}", Sha256::digest(value.as_bytes()))
}

fn record_flags(row: &Value, kind: &str, status: &str, owner: &str) -> Vec<String> {
    let mut flags = Vec::new();
    let closed = match kind {
        "incident" => Some(row["incident"]["resolvedAt"].is_number()),
        _ if !status.is_empty() => Some(matches!(status, "Completed" | "Canceled")),
        _ => None,
    };
    if let Some(closed) = closed {
        flags.push(if closed { "closed" } else { "open" });
    }
    if row["pinned"] == true {
        flags.push("pinned");
    }
    if owner.is_empty()
        && matches!(
            kind,
            "project"
                | "issue"
                | "risk"
                | "decision"
                | "commitment"
                | "strategy"
                | "objective"
                | "service"
                | "incident"
                | "deployment"
        )
    {
        flags.push("unassigned");
        if kind == "issue" && row["team"] != true {
            flags.push("personal");
        }
    }
    flags.into_iter().map(filter_key).collect()
}

// Only searchable text goes into the derived index. Resolve titles after excluding Hiring.
pub fn documents(rows: &[Value]) -> Vec<Value> {
    let allowed = rows
        .iter()
        .filter(|r| !matches!(field(r, "kind"), "position" | "candidate"));
    let titles: HashMap<_, _> = allowed
        .clone()
        .map(|r| (field(r, "id"), field(r, "title")))
        .collect();
    allowed
        .map(|r| {
            let id = field(r, "id");
            let kind = field(r, "kind");
            let prefix = if kind == "issue" { "task" } else { kind };
            let code = format!("{prefix}-{}", id.chars().take(8).collect::<String>());
            let mut metadata = vec![
                prefix,
                field(r, "role"),
                field(r, "category"),
                field(r, "priority"),
                field(r, "health"),
                field(&r["service"], "teamName"),
                field(&r["incident"], "severity"),
                field(&r["deployment"], "revision"),
            ];
            match kind {
                "person" => metadata.push("team member"),
                "risk" => metadata.push("dependency"),
                "growth" => metadata.push("growth note"),
                "strategy" => metadata.push("initiative"),
                "pulse" => metadata.push("team check-in"),
                _ => {}
            }
            let workflow = matches!(
                kind,
                "issue"
                    | "project"
                    | "meeting"
                    | "decision"
                    | "commitment"
                    | "delegation"
                    | "risk"
                    | "objective"
                    | "strategy"
                    | "growth"
            );
            let status = if workflow { field(r, "status") } else { "" };
            if workflow {
                metadata.push(status);
            }
            metadata.extend(
                r["labels"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str),
            );
            let links = [
                field(r, "projectId"),
                field(r, "owner"),
                field(r, "objectiveId"),
                field(r, "sourceId"),
                field(&r["incident"], "serviceId"),
                field(&r["deployment"], "serviceId"),
            ];
            metadata.extend(
                links
                    .into_iter()
                    .chain(
                        r["people"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter_map(Value::as_str),
                    )
                    .filter_map(|id| titles.get(id).copied()),
            );
            metadata.retain(|s| !s.is_empty());
            let text: Vec<_> = [field(r, "summary"), field(r, "body"), field(r, "rationale")]
                .into_iter()
                .chain(
                    r["comments"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .map(|c| field(c, "body")),
                )
                .filter(|s| !s.is_empty())
                .collect();
            let scope = match kind {
                "issue" => "Tasks",
                "project" => "Projects",
                "document" | "link" => "Documents",
                _ => "Other",
            };
            let people = std::iter::once(field(r, "owner"))
                .chain(
                    r["people"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str),
                )
                .filter(|v| titles.contains_key(v))
                .map(filter_key)
                .collect::<Vec<_>>();
            let projects = [
                field(r, "projectId"),
                if kind == "project" { id } else { "" },
            ]
            .into_iter()
            .filter(|v| titles.contains_key(v))
            .map(filter_key)
            .collect::<Vec<_>>();
            let labels = r["labels"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(filter_key)
                .collect::<Vec<_>>();
            let owner = field(r, "owner");
            let assignee = titles.contains_key(owner).then(|| filter_key(owner));
            let flags = record_flags(r, kind, status, owner);
            let active = matches!(status,"Planned"|"In Progress") ||
                (kind=="incident" && !r["incident"]["resolvedAt"].is_number());
            let stage = match status {
                "Backlog" => 1,
                "Completed" => 2,
                "Canceled" => 3,
                _ => 0,
            };
            json!({
                "id":id,"identifiers":[id,code,code.replace('-', "")],"title":field(r,"title"),
                "text":text,"metadata":metadata,"_vectors":{"local":null},
                "kind":filter_key(kind),"assignee":assignee,"flags":flags,"priority":filter_key(field(r,"priority")),
                "scope":scope,"person":people,"project":projects,"status":filter_key(status),
                "label":labels,"active":active,"stage":stage,"updated":r["updated"].as_u64().unwrap_or_default()
            })
        })
        .collect()
}

// Overlap preserves context across cuts. Keep individual sections short enough
// for the local sentence model, including text without spaces.
pub fn embedding_sections(doc: &Value) -> (Vec<String>, Vec<[usize; 2]>) {
    let body = std::iter::once(field(doc, "title"))
        .chain(["text", "metadata"].into_iter().flat_map(|key| {
            doc[key]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
        }))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    let mut sections = Vec::new();
    // UTF-16 offsets into the text fields joined with newlines in the browser.
    // Keep title and metadata out of the snippet.
    let title = field(doc, "title");
    let prefix = title.encode_utf16().count() + usize::from(!title.is_empty());
    let text_len = doc["text"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(|s| s.encode_utf16().count() + 1)
        .sum::<usize>()
        .saturating_sub(1);
    let mut ranges = Vec::new();
    let mut offset = 0;

    let mut rest = body.as_str();
    while !rest.is_empty() {
        let mut words = 0;
        let mut boundary = 0;
        let mut end = rest.len();
        for (count, (byte, c)) in rest.char_indices().enumerate() {
            if c.is_whitespace() {
                words += 1;
                if count >= 180 {
                    boundary = byte;
                }
            }
            if count >= 420 || words >= 75 {
                end = if boundary > 0 { boundary } else { byte };
                break;
            }
        }
        let section = rest[..end].trim();
        if !section.is_empty() {
            sections.push(section.to_owned());
            let start = offset
                + rest[..end]
                    .chars()
                    .take_while(|c| c.is_whitespace())
                    .map(char::len_utf16)
                    .sum::<usize>();
            let stop = start + section.encode_utf16().count();
            ranges.push([
                start.saturating_sub(prefix).min(text_len),
                stop.saturating_sub(prefix).min(text_len),
            ]);
        }
        if end == rest.len() {
            break;
        }
        let overlap = rest[..end]
            .char_indices()
            .rev()
            .take(64)
            .last()
            .map_or(0, |(i, _)| i);
        let consumed = if overlap > 0 { overlap } else { end };
        offset += rest[..consumed].encode_utf16().count();
        rest = &rest[consumed..];
    }
    if sections.is_empty() {
        sections.push("Untitled".into());
        ranges.push([0, 0]);
    }
    (sections, ranges)
}

#[test]
fn sections_cover_long_unicode_text_and_overlap() {
    let body = format!("{} final passage", "日本語 ".repeat(450));
    let (sections, ranges) = embedding_sections(&json!({"title":"Guide", "text":[body]}));
    assert!(sections.len() > 5);
    let encoded: Vec<_> = body.encode_utf16().collect();
    let [start, end] = *ranges.last().unwrap();
    assert_eq!(
        String::from_utf16(&encoded[start..end]).unwrap(),
        *sections.last().unwrap()
    );
    assert!(sections.last().unwrap().ends_with("final passage"));
    assert!(sections.iter().all(|s| s.chars().count() <= 420));
    let title = format!("{}hello world{}", "x".repeat(410), "y".repeat(430));
    let (parts, _) = embedding_sections(&json!({ "title": title }));
    assert!(parts.iter().any(|s| s.contains("hello world")));
}

#[test]
fn search_projects_only_visible_fields() {
    let docs = documents(&[
        json!({"id":"p","kind":"project","title":"Rollout"}),
        json!({"id":"h","kind":"candidate","title":"Private person"}),
        json!({"id":"j","kind":"position","title":"Private role"}),
        json!({"id":"abcd1234xyz","kind":"issue","title":"Deploy","people":["h"],"projectId":"p",
            "attachments":[{"base64":"Private data"}],"comments":[{"body":"Run tests"}]}),
    ]);
    assert_eq!(docs.len(), 2);
    assert!(!format!("{docs:?}").contains("Private"));
    assert_eq!(docs[1]["identifiers"][2], "taskabcd1234");
    assert!(embedding_sections(&docs[1]).0[0].contains("Run tests"));
    assert!(embedding_sections(&docs[1]).0[0].contains("Rollout"));
}
