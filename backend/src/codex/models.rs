use super::{Result, Transport, LOGIN, UNAVAILABLE};
use crate::{
    agent_models::{valid, valid_effort, Model, MISSING},
    agents::Agent,
};
use serde_json::{json, Value};

pub(crate) const UNSUPPORTED_EFFORT: &str = "This reasoning effort is unavailable for the selected model. Choose another effort or Default.";

fn entries(page: &Value) -> impl Iterator<Item = Model> + '_ {
    page["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| {
            let id = row["model"].as_str()?;
            if row["hidden"] == true || !valid(Agent::Codex, id) {
                return None;
            }
            let label = row["displayName"]
                .as_str()
                .filter(|s| !s.trim().is_empty() && s.len() <= 100 && !s.contains(char::is_control))
                .unwrap_or(id);
            let mut efforts = Vec::new();
            for level in row["supportedReasoningEfforts"]
                .as_array()
                .into_iter()
                .flatten()
            {
                if let Some(value) = level["reasoningEffort"]
                    .as_str()
                    .filter(|s| *s != "auto" && valid_effort(s))
                {
                    if !efforts.iter().any(|e| e == value) {
                        efforts.push(value.to_owned());
                    }
                }
            }
            let default_effort = row["defaultReasoningEffort"]
                .as_str()
                .filter(|s| efforts.iter().any(|e| e == s))
                .map(str::to_owned);
            Some(Model {
                id: id.into(),
                label: label.into(),
                default: row["isDefault"] == true,
                efforts,
                default_effort,
            })
        })
}

pub(super) async fn list(cli: &mut Transport) -> Result<Vec<Model>> {
    let account = cli.request(2, "account/read", json!({})).await?;
    if account["account"]["type"] != "chatgpt" {
        return Err(LOGIN);
    }
    let mut params = json!({"limit":100});
    let mut items = Vec::new();
    for page in 0..10 {
        let result = cli
            .request(
                if page == 0 { 3 } else { 100 + page },
                "model/list",
                params.clone(),
            )
            .await?;
        items.extend(entries(&result));
        let Some(cursor) = result["nextCursor"].as_str().filter(|s| !s.is_empty()) else {
            return Ok(items);
        };
        params["cursor"] = json!(cursor);
    }
    Err(UNAVAILABLE)
}

pub async fn catalog() -> Result<Vec<Model>> {
    let mut cli = Transport::spawn(None, false)?;
    cli.initialize().await?;
    list(&mut cli).await
}

pub(crate) fn resolve(
    catalog: &[Model],
    selected: Option<&str>,
    effort: Option<&str>,
) -> Result<(String, Option<String>)> {
    let model = catalog
        .iter()
        .find(|m| selected.map_or(m.default, |id| id == m.id))
        .ok_or(if selected.is_some() {
            MISSING
        } else {
            UNAVAILABLE
        })?;
    let level = match effort {
        Some(value) if value != "auto" && model.efforts.iter().any(|v| v == value) => {
            Some(value.to_owned())
        }
        Some(_) => return Err(UNSUPPORTED_EFFORT),
        None => model
            .default_effort
            .clone()
            .filter(|v| v != "auto" && model.efforts.contains(v)),
    };
    Ok((model.id.clone(), level))
}

pub(super) fn adaptive(
    catalog: &[Model],
    selected: Option<&str>,
    desired: &str,
) -> Result<(String, Option<String>)> {
    let selected = selected.or_else(|| {
        catalog
            .iter()
            .find(|m| m.id == "gpt-6.3-astra")
            .map(|m| m.id.as_str())
    });
    let (id, default) = resolve(catalog, selected, None)?;
    let supported = desired != "auto"
        && catalog
            .iter()
            .find(|m| m.id == id)
            .is_some_and(|m| m.efforts.iter().any(|e| e == desired));
    Ok((
        id,
        if supported {
            Some(desired.into())
        } else {
            default
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn account_default_or_visible_selection_only() {
        let data = json!({"data":[{"model":"a"},{"model":"b","isDefault":true},{"model":"hidden","hidden":true}]});
        let items: Vec<_> = entries(&data).collect();
        assert_eq!(resolve(&items, None, None), Ok(("b".into(), None)));
        assert_eq!(resolve(&items, Some("a"), None), Ok(("a".into(), None)));
        assert_eq!(resolve(&items, Some("hidden"), None), Err(MISSING));
        assert_eq!(resolve(&items, Some("removed"), None), Err(MISSING));
        assert_eq!(resolve(&[], None, None), Err(UNAVAILABLE));
    }
    #[test]
    fn reasoning_follows_the_selected_model() {
        let data = json!({"data":[{"model":"a","isDefault":true,"defaultReasoningEffort":"medium",
            "supportedReasoningEfforts":[{"reasoningEffort":"medium"},{"reasoningEffort":"max"},
            {"reasoningEffort":"max"},{"reasoningEffort":"bad value"}]},{"model":"b"}]});
        let items: Vec<_> = entries(&data).collect();
        assert_eq!(items[0].efforts, ["medium", "max"]);
        assert_eq!(
            resolve(&items, None, None).unwrap().1.as_deref(),
            Some("medium")
        );
        assert_eq!(
            resolve(&items, Some("a"), Some("max"))
                .unwrap()
                .1
                .as_deref(),
            Some("max")
        );
        assert!(resolve(&items, Some("b"), Some("max")).is_err());
        assert!(resolve(&items, None, Some("low")).is_err());
    }
}
