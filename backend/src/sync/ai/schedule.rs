use super::{sources, Agent, Outcome, Problem, Source, Suggestion};
use crate::sync::apps::model::Row;
use chrono::{DateTime, Datelike, Local, NaiveTime, TimeZone, Weekday};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Frequency {
    Daily,
    Weekdays,
    Weekly,
    FourHours,
    Meeting,
    IssueChanged,
    PullRequestChanged,
    IncidentChanged,
    DeploymentChanged,
}

#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Branch {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mapping: Vec<String>,
    pub when: Condition,
    pub profile: super::profiles::Profile,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub otherwise: Option<super::profiles::Profile>,
}

#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Condition {
    Findings,
    Risk,
    Empty,
}

impl Condition {
    pub(super) fn matches(&self, items: &[Suggestion]) -> bool {
        match self {
            Self::Findings => !items.is_empty(),
            Self::Risk => items.iter().any(|item| item.kind == "Risk"),
            Self::Empty => items.is_empty(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Config {
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub(super) layout: std::collections::BTreeMap<String, [u16; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) branch: Option<Branch>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) require_approval: bool,
    pub(super) name: String,
    pub(super) instructions: String,
    pub(super) agent: Agent,
    pub(super) sources: Vec<Source>,
    pub(super) frequency: Frequency,
    pub(super) time: String,
    pub(super) weekday: u32,
    pub(super) enabled: bool,
    pub(super) briefing: bool,
    pub(super) calendar_details: bool,
}
impl Config {
    pub(super) fn validate(&self) -> Outcome<()> {
        if self.layout.iter().any(|(node, [x, y])| {
            !matches!(
                node.as_str(),
                "trigger" | "sources" | "agent" | "branch" | "otherwise" | "output"
            ) || *x > 670
                || *y > 240
        }) {
            return Err(Problem::invalid("Invalid workflow layout."));
        }
        if let Some(branch) = &self.branch {
            branch.profile.validate()?;
            if branch.mapping.len() > 4
                || branch.mapping.iter().enumerate().any(|(i, field)| {
                    !matches!(field.as_str(), "kind" | "title" | "detail" | "sources")
                        || branch.mapping[..i].contains(field)
                })
            {
                return Err(Problem::invalid("Select distinct finding fields."));
            }
            if let Some(otherwise) = &branch.otherwise {
                otherwise.validate()?;
            }
        }
        let time = NaiveTime::parse_from_str(&self.time, "%H:%M");
        if self.name.trim().is_empty()
            || self.name.chars().count() > 70
            || self.name.chars().any(char::is_control)
            || self.instructions.trim().is_empty()
            || self.instructions.chars().count() > 800
            || self.weekday > 6
            || !time.is_ok_and(|t| t.format("%H:%M").to_string() == self.time)
        {
            return Err(Problem::invalid(
                "Check the name, instructions and schedule.",
            ));
        }
        if self.frequency == Frequency::PullRequestChanged
            && !self.sources.iter().any(|s| s.id == "github")
        {
            return Err(Problem::invalid("Include GitHub for pull request changes."));
        }
        let calendar = self.sources.iter().any(|s| s.id == "googlecalendar");
        if !(1..=sources::APPS.len()).contains(&self.sources.len())
            || (!calendar && (self.calendar_details || self.frequency == Frequency::Meeting))
        {
            return Err(Problem::invalid(
                "Select connected sources. Meeting schedules require Google Calendar.",
            ));
        }
        Ok(())
    }
    pub(super) fn next(&self, at: i64) -> Option<i64> {
        if !self.enabled || self.frequency == Frequency::Meeting || self.frequency.event() {
            return None;
        }
        if self.frequency == Frequency::FourHours {
            return Some(at + 4 * 3600);
        }
        let date = DateTime::from_timestamp(at, 0)?
            .with_timezone(&Local)
            .date_naive();
        let time = NaiveTime::parse_from_str(&self.time, "%H:%M").ok()?;
        (0..=14)
            .filter_map(|n| date.checked_add_days(chrono::Days::new(n)))
            .filter(|d| match self.frequency {
                Frequency::Weekly => d.weekday().num_days_from_monday() == self.weekday,
                Frequency::Weekdays => !matches!(d.weekday(), Weekday::Sat | Weekday::Sun),
                _ => true,
            })
            .filter_map(|date| Local.from_local_datetime(&date.and_time(time)).earliest())
            .map(|d| d.timestamp())
            .find(|&t| t > at)
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Approval {
    pub id: String,
    pub at: i64,
    pub events: Option<Vec<String>>,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Rule {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub approval: Option<Approval>,
    pub id: String,
    pub config: Config,
    pub next: Option<i64>,
    pub last: Option<Report>,
    pub meetings: Vec<String>,
}
#[derive(Serialize, Deserialize)]
pub(super) struct Report {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub trace: Vec<serde_json::Value>,
    #[serde(
        default,
        rename = "secondProfile",
        skip_serializing_if = "Option::is_none"
    )]
    pub second_profile: Option<String>,
    pub at: i64,
    pub error: Option<String>,
    pub added: usize,
    pub items: Vec<Suggestion>,
}
impl Report {
    pub fn failed(at: i64, message: &str) -> Self {
        Self {
            at,
            trace: vec![],
            second_profile: None,
            error: Some(message.into()),
            items: vec![],
            added: 0,
        }
    }
}
pub(super) struct Job {
    pub scheduled: bool,
    pub id: String,
    pub config: Config,
    pub events: Option<Vec<String>>,
}
pub(super) fn meeting_key(row: &Row, at: i64) -> Option<String> {
    let start = DateTime::parse_from_rfc3339(row.detail.split(" · ").next()?)
        .ok()?
        .timestamp();
    if start <= at || start > at + 1800 {
        return None;
    }
    Some(format!(
        "{:x}",
        Sha256::digest(serde_json::json!([row.title, start, row.url]).to_string())
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Timelike;
    #[test]
    fn local_wall_time_and_interval() {
        let mut c:Config=serde_json::from_value(serde_json::json!({"name":"Test","instructions":"Review","agent":"codex","sources":[],"time":"08:00","frequency":"weekdays","weekday":4,"enabled":true,"briefing":false,"calendarDetails":false})).unwrap();
        let friday = Local
            .with_ymd_and_hms(2026, 12, 25, 8, 0, 0)
            .unwrap()
            .timestamp();
        let local = |at| {
            DateTime::from_timestamp(at, 0)
                .unwrap()
                .with_timezone(&Local)
        };
        assert_eq!(c.next(friday - 1), Some(friday));
        assert_eq!(local(c.next(friday).unwrap()).weekday(), Weekday::Mon);
        assert_eq!(local(c.next(friday).unwrap()).hour(), 8);
        c.frequency = Frequency::Weekly;
        assert_eq!(local(c.next(friday).unwrap()).day(), 1);
        c.frequency = Frequency::FourHours;
        assert_eq!(c.next(friday), Some(friday + 14400));
        c.enabled = false;
        assert_eq!(c.next(friday), None);
    }
    #[test]
    fn meeting_window_excludes_past_and_all_day_events() {
        let mut row =
            crate::sync::apps::model::row("Review", vec!["2030-05-01T09:00:00Z".into()], "");
        let start = DateTime::parse_from_rfc3339(&row.detail)
            .unwrap()
            .timestamp();
        assert!(meeting_key(&row, start - 1801).is_none());
        assert!(meeting_key(&row, start - 1800).is_some());
        assert!(meeting_key(&row, start).is_none());
        row.detail = "2030-05-01".into();
        assert!(meeting_key(&row, start - 100).is_none());
    }
}
