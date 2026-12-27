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
    pub items: Vec<Value>,
    #[serde(default)]
    pub descriptions: BTreeMap<String, String>,
    #[serde(default, rename = "readAt")]
    pub read_at: u64,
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
