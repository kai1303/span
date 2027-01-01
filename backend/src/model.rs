use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Space {
    Personal,
    Example,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Workspace {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub actions: Vec<crate::domain::actions::Action>,
    #[serde(default, rename = "notificationReads")]
    pub notification_reads: BTreeMap<String, NotificationRead>,
    // Accessible only through the IC journal resource. Never serialize with the workspace.
    #[serde(skip)]
    pub impact: BTreeMap<String, Value>,
    pub items: Vec<Value>,
    #[serde(default)]
    pub descriptions: BTreeMap<String, String>,
    #[serde(default, rename = "readAt")]
    pub read_at: u64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NotificationRead {
    pub updated: u64,
    pub reason: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<NotificationState>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NotificationState {
    Unread,
    Dismissed,
    SnoozedUntil(u64),
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Snapshot {
    pub revision: u64,
    pub data: Workspace,
}
#[derive(Debug)]
pub struct Problem(pub u16, pub String);
impl Problem {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self(422, message.into())
    }
}
pub type Outcome<T> = Result<T, Problem>;
