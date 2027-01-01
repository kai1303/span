use super::{Result, Transport};
use crate::{
    agent_skills::{entry, Entry, Selection, MISSING},
    agents::Agent,
};
use serde_json::{json, Value};
use std::{
    path::Path,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

fn enabled(skill: &Value) -> Option<Entry> {
    if skill["enabled"] != true {
        return None;
    }
    let origin = match skill["scope"].as_str()? {
        "user" => "Personal",
        "system" => "System",
        _ => return None,
    };
    entry(
        Agent::Codex,
        Path::new(skill["path"].as_str()?),
        skill["name"].as_str()?,
        skill["description"].as_str().unwrap_or_default(),
        origin,
    )
}

pub(super) fn items(list: &Value) -> impl Iterator<Item = &Value> {
    list["data"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|group| group["skills"].as_array().into_iter().flatten())
}

pub(super) fn resolve<'a>(list: &'a Value, selected: &Selection) -> Result<&'a Path> {
    let item = items(list)
        .find(|item| enabled(item).is_some_and(|e| e.selection == *selected))
        .ok_or(MISSING)?;
    Ok(Path::new(item["path"].as_str().ok_or(MISSING)?))
}

pub(crate) async fn load() -> Result<Vec<Entry>> {
    let mut cli = Transport::spawn(None, false)?;
    cli.initialize().await?;
    let list = cli
        .request(
            8,
            "skills/list",
            json!({"cwds":[cli.directory.path()],"forceReload":true}),
        )
        .await?;
    if !list["data"].is_array() {
        return Err("Codex did not return a skill list.");
    }
    Ok(items(&list).filter_map(enabled).collect())
}

// Cache display metadata only. Each turn uses its own fresh CLI discovery.
pub async fn catalog() -> Result<Vec<Entry>> {
    static CACHE: Mutex<Option<(Instant, Vec<Entry>)>> = Mutex::const_new(None);
    let mut cache = CACHE.lock().await;
    if let Some((time, items)) = cache.as_ref() {
        if time.elapsed() < Duration::from_secs(30) {
            return Ok(items.clone());
        }
    }
    let items = tokio::time::timeout(Duration::from_secs(6), load())
        .await
        .map_err(|_| "Codex skill discovery timed out.")??;
    *cache = Some((Instant::now(), items.clone()));
    Ok(items)
}
