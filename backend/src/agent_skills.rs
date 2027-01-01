// Only stable references leave the API. Resolve the same installed skill again
// at dispatch so stale drafts and queued questions cannot choose a fallback.
use crate::agents::{Agent, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::Read,
    path::{Path, PathBuf},
};

pub const MISSING: &str = "This skill is no longer available. Choose another skill or remove it.";
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub agent: Agent,
    id: String,
    pub name: String,
}
impl Selection {
    pub fn valid(&self) -> bool {
        self.id.len() == 64
            && self.id.bytes().all(|b| b.is_ascii_hexdigit())
            && valid_name(&self.name)
    }
}
fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.' | b':'))
}
#[derive(Clone, Serialize)]
pub struct Entry {
    #[serde(flatten)]
    pub selection: Selection,
    description: String,
    origin: &'static str,
}

pub fn entry(
    agent: Agent,
    path: &Path,
    name: &str,
    description: &str,
    origin: &'static str,
) -> Option<Entry> {
    if !valid_name(name) || !path.is_absolute() || path.file_name()? != "SKILL.md" {
        return None;
    }
    let mut hash = Sha256::new();
    hash.update(path.as_os_str().as_encoded_bytes());
    hash.update([0]);
    hash.update(name);
    let id = format!("{:x}", hash.finalize());
    Some(Entry {
        selection: Selection {
            agent,
            id,
            name: name.to_owned(),
        },
        description: description
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(600)
            .collect(),
        origin,
    })
}

pub async fn catalog(agent: Agent) -> Result<Vec<Entry>> {
    if agent.executable().is_none() {
        return Err(agent.unavailable());
    }
    let mut entries = if agent == Agent::Codex {
        crate::codex::skills::catalog().await?
    } else {
        tokio::task::spawn_blocking(move || installed(agent, None).0)
            .await
            .map_err(|_| MISSING)?
    };
    entries.sort_by_cached_key(|e| e.selection.name.to_lowercase());
    entries.dedup_by(|a, b| a.selection == b.selection);
    Ok(entries)
}

// The non-Codex CLI adapters deliberately disable their extension and tool
// systems. Pass the selected instructions only, through the existing stdin.
pub async fn instructions(selection: Selection) -> Result<String> {
    tokio::task::spawn_blocking(move || {
        installed(selection.agent, Some(&selection))
            .1
            .ok_or(MISSING)
    })
    .await
    .map_err(|_| MISSING)?
}

fn installed(agent: Agent, selected: Option<&Selection>) -> (Vec<Entry>, Option<String>) {
    let Some(home) = env::var_os("HOME").map(PathBuf::from) else {
        return (vec![], None);
    };
    let config = |key: &str, default: &str| {
        env::var_os(key)
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(default))
    };
    let root = match agent {
        Agent::Claude => config("CLAUDE_CONFIG_DIR", ".claude"),
        Agent::Gemini => config("GEMINI_CLI_HOME", "").join(".gemini"),
        Agent::Opencode => config("XDG_CONFIG_HOME", ".config").join("opencode"),
        Agent::Codex => return (vec![], None),
    };
    let mut dirs = vec![(root.join("skills"), "Personal")];
    if matches!(agent, Agent::Gemini | Agent::Opencode) {
        dirs.push((home.join(".agents/skills"), "Shared"))
    }
    let mut entries = Vec::new();
    for (dir, origin) in dirs {
        let Ok(children) = fs::read_dir(&dir) else {
            continue;
        };
        for child in children.flatten().take(512) {
            if !child.file_type().is_ok_and(|t| t.is_dir())
                || child.file_name().as_encoded_bytes().starts_with(b".")
            {
                continue;
            }
            let path = child.path().join("SKILL.md");
            let Some((meta, body)) = read_skill(agent, &path, origin) else {
                continue;
            };
            if selected == Some(&meta.selection) {
                return (vec![], Some(body));
            }
            entries.push(meta);
        }
    }
    (entries, None)
}

fn read_skill(agent: Agent, path: &Path, origin: &'static str) -> Option<(Entry, String)> {
    let info = path.symlink_metadata().ok()?;
    if !info.is_file() || info.len() > 65536 {
        return None;
    }
    let mut raw = String::new();
    fs::File::open(path)
        .ok()?
        .take(65537)
        .read_to_string(&mut raw)
        .ok()?;
    if raw.len() > 65536 {
        return None;
    }
    let text = raw.replace("\r\n", "\n");
    let (header, body) = text.strip_prefix("---\n")?.split_once("\n---\n")?;
    if header.len() > 8192 || body.trim().is_empty() {
        return None;
    }
    let docs = yaml_rust2::YamlLoader::load_from_str(header).ok()?;
    let meta = docs.first()?;
    if meta["user-invocable"].as_bool() == Some(false) {
        return None;
    }
    let item = entry(
        agent,
        path,
        meta["name"].as_str()?,
        meta["description"].as_str()?,
        origin,
    )?;
    Some((item, body.trim().to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn portable_skill_metadata_never_contains_body_or_location() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("SKILL.md");
        fs::write(
            &path,
            "---\nname: review\ndescription: >-\n  Check\n  structure\n---\nPrivate instructions",
        )
        .unwrap();
        let (item, body) = read_skill(Agent::Claude, &path, "Personal").unwrap();
        assert_eq!(body, "Private instructions");
        assert_eq!(item.description, "Check structure");
        let output = serde_json::to_string(&item).unwrap();
        assert!(!output.contains("Private") && !output.contains("/"));
        fs::write(
            &path,
            "---\nname: review\ndescription: Test\nuser-invocable: false\n---\nprivate",
        )
        .unwrap();
        assert!(read_skill(Agent::Claude, &path, "Personal").is_none());
        fs::remove_file(&path).unwrap();
        std::os::unix::fs::symlink("/etc/hosts", &path).unwrap();
        assert!(read_skill(Agent::Claude, &path, "Personal").is_none());
    }
}
