mod client;
mod relay;
use crate::domain::skills::SKILLS;
pub use client::{connect, execute, invitation_token, pending};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
pub struct Invitation {
    pub id: String,
    pub subject: String,
    pub digest: String,
    pub quarter: String,
    pub expires: i64,
    pub stage: u8,
    pub answers: Option<Value>,
}
fn hash(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}
fn secret() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}
fn valid_key(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit())
}
pub(crate) fn valid_quarter(value: &str) -> bool {
    matches!(
        value.as_bytes(),
        [
            b'1'..=b'9',
            b'0'..=b'9',
            b'0'..=b'9',
            b'0'..=b'9',
            b'-',
            b'Q',
            b'1'..=b'4'
        ]
    )
}
fn valid_answers(answers: &Value) -> bool {
    answers.as_object().is_some_and(|rows| {
        !rows.is_empty()
            && rows.iter().all(|(key, row)| {
                SKILLS.contains(&key.as_str())
                    && row.as_object().is_some_and(|fields| fields.len() == 2)
                    && matches!(row["self"].as_u64(), Some(1..=5))
                    && row["note"].as_str().is_some_and(|note| {
                        !note.trim().is_empty() && note.encode_utf16().count() <= 2000
                    })
            })
    })
}

pub async fn host() {
    let key = std::env::var("SPAN_ASSESSMENT_KEY").expect("Set SPAN_ASSESSMENT_KEY");
    assert!(valid_key(&key), "Use a random 32-byte hex key");
    relay::serve(None, key, 5190)
        .await
        .expect("start assessment relay")
        .await
        .expect("serve relay");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_self_scores_with_examples() {
        assert!(valid_answers(
            &json!({"impact":{"self":4,"note":"Cut waiting time"}})
        ));
        for bad in [
            json!({}),
            json!({"other":{"self":2,"note":"Example"}}),
            json!({"impact":{"self":3,"note":"  "}}),
            json!({"impact":{"self":6,"note":"Example"}}),
            json!({"impact":{"self":2,"manager":2,"note":"Example"}}),
        ] {
            assert!(!valid_answers(&bad));
        }
    }
}
