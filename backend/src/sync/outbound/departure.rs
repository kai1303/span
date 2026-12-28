use super::{Preview, Provider, Publish};
use crate::model::{Outcome, Problem};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Departure {
    Letter,
    // Historical outbox entries only. Neither variant can produce a preview.
    Removal,
    System(usize),
}

#[derive(Serialize)]
pub(super) struct Message<'a> {
    departure: Departure,
    label: &'a str,
    preview: Preview,
}

fn message(departure: Departure, label: &str, title: String, text: String) -> Message<'_> {
    Message {
        departure,
        label,
        preview: Preview {
            title,
            description: Some(text),
            start: None,
            end: None,
        },
    }
}

pub(super) fn messages(row: &Value) -> Vec<Message<'_>> {
    let plan = &row["offboarding"];
    if row["kind"] != "person" || plan["completed"] != "" {
        return vec![];
    }
    let name = row["title"].as_str().unwrap_or("").trim();
    let day = plan["lastDay"].as_str().unwrap_or("");
    if name.is_empty() || name.chars().any(char::is_control) || day.is_empty() {
        return vec![];
    }
    vec![message(
        Departure::Letter,
        "Offboarding letter",
        format!("Your last working day · {day}"),
        format!("Hi {name},\n\nYour last working day is {day}. Thank you for your contributions to the team.\n\nPlease share your handover notes and any open work with your manager before you finish. Please also arrange to return any company equipment and keys.\n\nIf you need help with the handover or have questions about your final day, please reply to this email.\n\nThank you."),
    )]
}

impl Departure {
    pub fn preview(self, row: &Value) -> Option<Preview> {
        messages(row)
            .into_iter()
            .find(|item| item.departure == self)
            .map(|item| item.preview)
    }
    pub fn confirm(self, row: &Value, request: &Publish) -> Outcome<()> {
        if request.provider != Provider::Gmail
            || !request.target.starts_with("send:")
            || self.preview(row).as_ref() != Some(&request.preview)
        {
            return Err(Problem::invalid(
                "Review the saved offboarding plan and email again.",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_the_employee_letter_can_be_sent() {
        let mut row = json!({"kind":"person","title":"Alex Kim","body":"private notes",
            "onboarding":{"lists":[[],[{"title":"GitHub","access":{"note":"confidential"}},{"title":"Slack"}]]},
            "offboarding":{"lastDay":"2026-09-12","completed":"","removals":[]}});
        let letter = Departure::Letter.preview(&row).unwrap();
        let body = letter.description.unwrap();
        assert!(body.contains("Alex Kim") && body.contains("2026-09-12"));
        assert!(!body.contains("GitHub") && !body.contains("private"));
        assert_eq!(messages(&row).len(), 1);
        let mut request: Publish = serde_json::from_value(json!({"provider":"gmail","target":"send:em@example.org:alex@example.org",
            "departure":"letter","confirmSend":"alex@example.org","preview":Departure::Letter.preview(&row),"version":0,"overwrite":false})).unwrap();
        assert!(Departure::Letter.confirm(&row, &request).is_ok());
        for kind in [Departure::Removal, Departure::System(0)] {
            assert!(kind.preview(&row).is_none());
            assert!(kind.confirm(&row, &request).is_err());
        }
        request.preview.title.push('!');
        assert!(Departure::Letter.confirm(&row, &request).is_err());
        request.preview = Departure::Letter.preview(&row).unwrap();
        row["offboarding"]["lastDay"] = json!("2026-09-13");
        assert!(Departure::Letter.confirm(&row, &request).is_err());
        row["offboarding"]["completed"] = json!("2026-09-14");
        assert!(messages(&row).is_empty());
        row["offboarding"] = Value::Null;
        assert!(messages(&row).is_empty());
    }
}
