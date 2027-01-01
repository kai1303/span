use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Default, Deserialize, Serialize)]
pub(super) struct Preview {
    text: String,
    image: Option<String>,
}

fn inline(node: &Value, text: &mut String) {
    if let Some(value) = node.as_str() {
        text.push_str(value);
    } else if let Some(children) = node["children"].as_array() {
        for child in children {
            inline(child, text)
        }
    }
}

fn collect(nodes: &[Value], result: &mut Preview) {
    for node in nodes {
        if !result.text.is_empty() && result.image.is_some() {
            break;
        }
        match node["tag"].as_str() {
            Some("img") if result.image.is_none() => {
                result.image = node["src"].as_str().map(str::to_owned)
            }
            Some("p" | "li") if result.text.is_empty() => {
                let mut text = String::new();
                inline(node, &mut text);
                let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
                let start = text.to_lowercase();
                if text.len() >= 55
                    && !["by ", "by:", "written by ", "authors:", "published by "]
                        .iter()
                        .any(|prefix| start.starts_with(prefix))
                {
                    let mut chars = text.chars();
                    result.text = chars.by_ref().take(210).collect();
                    if chars.next().is_some() {
                        if let Some(space) = result.text.rfind(' ') {
                            result.text.truncate(space)
                        }
                        result.text.push('…');
                    }
                }
            }
            Some("pre" | "table" | "figcaption") => continue,
            _ => (),
        }
        if let Some(children) = node["children"].as_array() {
            collect(children, result)
        }
    }
}

pub(super) fn extract(nodes: &[Value]) -> Preview {
    let mut result = Preview::default();
    collect(nodes, &mut result);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn preview_skips_byline_and_code_and_keeps_inline_text() {
        let nodes = vec![
            json!({"tag":"p","children":["By: An author with a long list of contributors and collaborators"]}),
            json!({"tag":"pre","code":"unrelated"}),
            json!({"tag":"p","children":["How we ",{"tag":"strong","children":["migrated"]}," a service\n without dropping any incoming requests."]}),
            json!({"tag":"figure","children":[{"tag":"img","src":"https://engineering.fb.com/chart.png"}]}),
        ];
        let result = extract(&nodes);
        assert_eq!(
            result.text,
            "How we migrated a service without dropping any incoming requests."
        );
        assert_eq!(
            result.image.as_deref(),
            Some("https://engineering.fb.com/chart.png")
        );
    }
}
