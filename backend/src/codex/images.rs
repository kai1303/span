// Only inline screenshots are accepted. Never let the client submit a path or
// ask the CLI to load a remote URL.
use crate::model::{Outcome, Problem};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};

pub fn inputs(value: Value) -> Outcome<Vec<Value>> {
    let invalid = || Problem::invalid("Attach up to four PNG or JPEG screenshots.");
    let images = value
        .as_array()
        .filter(|a| (1..=4).contains(&a.len()))
        .ok_or_else(invalid)?;
    images
        .iter()
        .map(|image| {
            let url = image.as_str().ok_or_else(invalid)?;
            let (data, magic): (&str, &[u8]) =
                if let Some(data) = url.strip_prefix("data:image/png;base64,") {
                    (data, b"\x89PNG\r\n\x1a\n")
                } else if let Some(data) = url.strip_prefix("data:image/jpeg;base64,") {
                    (data, b"\xff\xd8\xff")
                } else {
                    return Err(invalid());
                };
            let bytes = STANDARD.decode(data).map_err(|_| invalid())?;
            if bytes.len() <= magic.len() || !bytes.starts_with(magic) {
                return Err(invalid());
            }
            Ok(json!({"type":"image","url":url}))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn screenshots_are_inline_image_inputs_only() {
        let png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
        assert_eq!(
            inputs(json!([png])).unwrap(),
            vec![json!({"type":"image","url":png})]
        );
        for invalid in [
            json!([]),
            json!([png, png, png, png, png]),
            json!(["https://example.org/image.png"]),
            json!(["file:///sample"]),
            json!(["data:image/png;base64,QUJD"]),
            json!(["data:image/svg+xml;base64,QUJD"]),
        ] {
            assert_eq!(inputs(invalid).unwrap_err().0, 422);
        }
    }
}
