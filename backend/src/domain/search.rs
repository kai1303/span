use super::field;
use serde_json::{json, Value};
use std::collections::HashMap;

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
            if matches!(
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
            ) {
                metadata.push(field(r, "status"));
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
            json!({"id":id,"identifiers":[id,code,code.replace('-', "")],"title":field(r,"title"),
            "text":text,"metadata":metadata,"_vectors":{"local":null}})
        })
        .collect()
}

pub fn embedding_text(doc: &Value) -> String {
    std::iter::once(field(doc, "title"))
        .chain(["text", "metadata"].into_iter().flat_map(|key| {
            doc[key]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
        }))
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(1000)
        .collect()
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
    assert!(embedding_text(&docs[1]).contains("Run tests"));
    assert!(embedding_text(&docs[1]).contains("Rollout"));
}
