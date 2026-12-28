use super::{field, Outcome, Problem, Value};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub provider: String,
    pub target: String,
    pub account: String,
}
fn slug(s: &str, underscore: bool) -> bool {
    s.starts_with(|c: char| c.is_ascii_alphanumeric())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || (underscore && b == b'_'))
}
fn numeric(s: &str) -> bool {
    !s.is_empty() && s.len() <= 15 && !s.starts_with('0') && s.bytes().all(|b| b.is_ascii_digit())
}
fn slack(s: &str, prefix: &[char]) -> bool {
    (8..=20).contains(&s.len())
        && s.starts_with(prefix)
        && s.bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}
impl Binding {
    fn valid(&self, level: &str) -> bool {
        let (t, a) = (self.target.as_str(), self.account.as_str());
        t.len() <= 160
            && match self.provider.as_str() {
                "GitHub" => {
                    level == "Member"
                        && t.split_once('/')
                            .is_some_and(|(org, team)| slug(org, false) && slug(team, true))
                        && (a.is_empty() || (a.len() <= 39 && slug(a, false)))
                }
                "GitLab" => {
                    matches!(level, "Guest" | "Reporter" | "Developer")
                        && numeric(t)
                        && (a.is_empty() || numeric(a))
                }
                "Slack" => {
                    level == "Member"
                        && slack(t, &['C', 'G'])
                        && (a.is_empty() || slack(a, &['U', 'W']))
                }
                _ => false,
            }
    }
}
pub(super) fn valid_binding(access: &Value, template: bool) -> bool {
    let Some(raw) = access.get("binding") else {
        return true;
    };
    serde_json::from_value::<Binding>(raw.clone()).is_ok_and(|b| {
        b.valid(field(access, "level"))
            && (!template || b.account.is_empty())
            && (!b.account.is_empty()
                || matches!(field(access, "status"), "Pending" | "Not required"))
    })
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Grant {
    pub system: String,
    pub owner: String,
    pub level: String,
    pub binding: Binding,
}
impl Grant {
    pub fn validate(&self, row: &Value, check: bool, removing: bool) -> Outcome<()> {
        if removing {
            let plan = &row["offboarding"];
            if plan["completed"] != ""
                || plan["removals"]
                    .as_array()
                    .is_none_or(|rs| rs.iter().any(|r| r["system"] == self.system))
            {
                return Err(Problem::invalid(
                    "Open an outstanding offboarding check first.",
                ));
            }
        } else if row.get("offboarding").is_some() {
            return Err(Problem::invalid(
                "Access grants are disabled during offboarding.",
            ));
        }
        let tasks = row
            .get("systemAccess")
            .unwrap_or(&row["onboarding"]["lists"][1]);
        let task = tasks
            .as_array()
            .and_then(|tasks| tasks.iter().find(|t| t["title"] == self.system))
            .ok_or_else(|| Problem::invalid("Choose a saved access system."))?;
        let a = &task["access"];
        if self.binding.account.is_empty()
            || !self.binding.valid(&self.level)
            || (!removing && self.owner.is_empty())
            || task["owner"] != self.owner
            || a["level"] != self.level
            || a["binding"] != serde_json::json!(self.binding)
            || !(removing
                || matches!(field(a, "status"), "Pending" | "Requested")
                || check && a["status"] == "Granted")
        {
            return Err(Problem::invalid(
                "Review the saved owner, account, destination and access level.",
            ));
        }
        Ok(())
    }
}
