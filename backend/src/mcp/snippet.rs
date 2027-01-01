use serde_json::Value;

const LIMIT: usize = 168;

fn clip(line: &str, at: usize) -> String {
    let chars: Vec<_> = line.chars().collect();
    let start = at.saturating_sub(42).min(chars.len().saturating_sub(LIMIT));
    let end = (start + LIMIT).min(chars.len());
    format!(
        "{}{}{}",
        if start > 0 { "…" } else { "" },
        chars[start..end].iter().collect::<String>().trim(),
        if end < chars.len() { "…" } else { "" }
    )
}

// Prefer a complete phrase, then a dense window. Passage bounds from the
// shared index count UTF-16 units, including the newlines between fields.
pub(super) fn excerpt(fields: &[&str], query: &str, hit: &Value) -> Option<String> {
    let lower = query.to_lowercase().replace('"', "");
    let words: Vec<_> = lower.split_whitespace().collect();
    if words.is_empty() {
        return None;
    }
    let phrase = words.join(" ");
    let mut best = None;
    let mut score = 0;
    for raw in fields.iter().flat_map(|s| s.lines()) {
        let line = raw.split_whitespace().collect::<Vec<_>>().join(" ");
        let folded = line.to_lowercase();
        if let Some(start) = folded.find(&phrase) {
            return Some(clip(&line, folded[..start].chars().count()));
        }
        let mut anchor = None;
        for word in &words {
            let Some(start) = folded.find(word) else {
                continue;
            };
            let window = &folded[folded.floor_char_boundary(start.saturating_sub(42))
                ..folded.floor_char_boundary((start + 126).min(folded.len()))];
            let count = words.iter().filter(|w| window.contains(**w)).count();
            if count > score {
                score = count;
                anchor = Some(start)
            }
        }
        if let Some(start) = anchor {
            best = Some(clip(&line, folded[..start].chars().count()))
        }
    }
    if score < words.len() {
        if let (Some(a), Some(b)) = (hit["passage"][0].as_u64(), hit["passage"][1].as_u64()) {
            let utf16: Vec<_> = fields.join("\n").encode_utf16().collect();
            if let Some(s) = utf16
                .get(a as usize..b as usize)
                .and_then(|u| String::from_utf16(u).ok())
            {
                let line = s.split_whitespace().collect::<Vec<_>>().join(" ");
                if !line.is_empty() {
                    return Some(clip(&line, line.chars().count() / 2));
                }
            }
        }
    }
    best
}

#[test]
fn late_phrase_and_utf16_passage() {
    let text = format!("{}\nA late bank card result", "🌿".repeat(350));
    let section = excerpt(
        &[&text],
        "payment failed",
        &serde_json::json!({"passage":[701,724]}),
    )
    .unwrap();
    assert_eq!(section, "A late bank card result");
    assert_eq!(
        excerpt(&["bank", "card", "bank card"], "bank card", &Value::Null).unwrap(),
        "bank card"
    );
}
