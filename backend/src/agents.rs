// Only these agents can receive Workspace input. Clients never supply a command or environment.
use crate::agent_cli::Cli;
use crate::codex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    env,
    ffi::OsStr,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
};

fn usable(p: &Path) -> bool {
    p.is_absolute()
        && p.metadata()
            .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

fn pinned_codex(bin: &Path) -> Option<PathBuf> {
    if !bin.is_absolute() {
        return None;
    }
    let resolved = bin.canonicalize().ok()?;
    usable(&resolved).then_some(resolved)
}

#[test]
fn worker_resolves_the_operator_pin_without_falling_back() {
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("codex");
    let pin = dir.path().join("current");
    std::os::unix::fs::symlink("codex", &pin).unwrap();
    assert_eq!(pinned_codex(&pin), None);
    std::fs::write(&cli, "fixture").unwrap();
    assert_eq!(pinned_codex(&pin), None);
    std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert_eq!(pinned_codex(&pin), Some(cli.canonicalize().unwrap()));
    assert_eq!(pinned_codex(Path::new("codex")), None);
}

const CODEX_BUNDLES: &[&str] = &[
    "ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
    "Codex.app/Contents/Resources/codex",
];

fn find_codex(applications: impl IntoIterator<Item = PathBuf>, path: &OsStr) -> Option<PathBuf> {
    applications
        .into_iter()
        .flat_map(|dir| CODEX_BUNDLES.iter().map(move |bin| dir.join(bin)))
        .chain(env::split_paths(path).map(|dir| dir.join("codex")))
        .find(|p| usable(p))
}

// Isolated workspaces supply an App Server fixture on PATH. Never send their
// synthetic prompts to the user's installed desktop app.
pub(crate) fn codex_executable(path: &OsStr) -> Option<PathBuf> {
    // Only the worker operator's launcher can pin a CLI. A missing pin
    // must fail closed, never silently use a different desktop bundle.
    if env::args_os().nth(1).as_deref() == Some(OsStr::new("--factory-worker")) {
        if let Some(bin) = env::var_os("SPAN_FACTORY_CODEX") {
            let bin = PathBuf::from(bin);
            // Seatbelt authorizes the executable's physical path. Passing the
            // launcher's symlink to App Server breaks its sandboxed self-exec.
            return pinned_codex(&bin);
        }
    }
    let mut applications = Vec::new();
    if cfg!(target_os = "macos") && !cfg!(test) && env::var_os("WORKSPACE_TEST_DB").is_none() {
        applications.push(PathBuf::from("/Applications"));
        if let Some(home) = env::var_os("HOME") {
            applications.push(PathBuf::from(home).join("Applications"));
        }
    }
    find_codex(applications, path)
}

#[derive(Default, Clone, Copy, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    #[default]
    Codex,
    Claude,
    Gemini,
    Opencode,
}
pub type Result<T> = std::result::Result<T, &'static str>;
impl Agent {
    pub const ALL: [Self; 4] = [Self::Codex, Self::Claude, Self::Gemini, Self::Opencode];
    pub fn reviewing(self) -> &'static str {
        match self {
            Self::Codex => "Reviewing with Codex",
            Self::Claude => "Reviewing with Claude Code",
            Self::Gemini => "Reviewing with Gemini CLI",
            Self::Opencode => "Reviewing with OpenCode",
        }
    }
    pub fn unavailable(self) -> &'static str {
        match self {
            Self::Codex=>"Install Codex and run codex login.",
            Self::Claude=>"Claude Code could not answer. Check claude auth login and your usage limit.",
            Self::Gemini=>"Gemini CLI could not answer. Sign in with gemini or configure GEMINI_API_KEY.",
            Self::Opencode=>"OpenCode could not answer. Check OpenAI access with opencode auth list and the selected model.",
        }
    }
    pub fn executable(self) -> Option<PathBuf> {
        if self == Self::Opencode && cfg!(all(target_os = "macos", target_arch = "aarch64")) {
            let bundled = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../node_modules/opencode-darwin-arm64/bin/opencode");
            if usable(&bundled) {
                return Some(bundled);
            }
        }
        let cmd = match self {
            Self::Codex => return codex_executable(&env::var_os("PATH").unwrap_or_default()),
            Self::Claude => "claude",
            Self::Gemini => "gemini",
            Self::Opencode => "opencode",
        };
        env::split_paths(&env::var_os("PATH")?)
            .map(|p| p.join(cmd))
            .find(|p| usable(p))
            .or_else(|| {
                if self != Self::Claude || cfg!(test) || env::var_os("WORKSPACE_TEST_DB").is_some()
                {
                    return None;
                }
                let native = PathBuf::from(env::var_os("HOME")?).join(".local/bin/claude");
                usable(&native).then_some(native)
            })
    }
}

#[test]
fn codex_prefers_desktop_then_falls_back_to_system() {
    use std::fs;
    let tmp = tempfile::tempdir().unwrap();
    let apps = tmp.path().join("Applications");
    let bundled = apps.join(CODEX_BUNDLES[0]);
    let system = tmp.path().join("codex");
    let resolve = || find_codex([apps.clone()], tmp.path().as_os_str());
    assert_eq!(resolve(), None);
    fs::write(&system, "").unwrap();
    fs::set_permissions(&system, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(resolve().as_ref(), Some(&system));
    fs::create_dir_all(bundled.parent().unwrap()).unwrap();
    fs::write(&bundled, "").unwrap();
    fs::set_permissions(&bundled, fs::Permissions::from_mode(0o644)).unwrap();
    assert_eq!(resolve().as_ref(), Some(&system));
    fs::set_permissions(&bundled, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(resolve().as_ref(), Some(&bundled));
    assert_eq!(find_codex([], tmp.path().as_os_str()), Some(system));
}

#[derive(Default)]
pub struct ChatOptions {
    pub model: Option<String>,
    pub effort: Option<String>,
    pub skill: Option<crate::agent_skills::Selection>,
}

// The existing Codex adapter remains the only adapter with a verified file sandbox.
pub enum Session {
    Codex(Box<codex::Session>),
    ReadOnly(Box<Cli>),
}
impl Session {
    pub async fn start(
        agent: Agent,
        prompt: Value,
        input: Option<codex::files::Files>,
        space: &'static str,
        mcp: bool,
        images: Vec<Value>,
        options: ChatOptions,
    ) -> Result<Self> {
        if agent == Agent::Codex {
            return Ok(Self::Codex(Box::new(
                codex::Session::start(prompt, input, space, mcp, images, options).await?,
            )));
        }
        if input.is_some() || mcp || !images.is_empty() {
            return Err("Only Codex supports Tools. Turn off Tools before switching agents.");
        }
        let mut prompt = prompt;
        if let Some(skill) = options.skill {
            let name = skill.name.clone();
            let instructions = crate::agent_skills::instructions(skill).await?;
            prompt["selectedSkill"] = json!({"name":name,"instructions":instructions});
        }
        Ok(Self::ReadOnly(Box::new(
            Cli::start(agent, prompt, options.model.as_deref()).await?,
        )))
    }
    pub async fn next_event(&mut self) -> Result<Option<Value>> {
        match self {
            Self::Codex(s) => s.next_event().await,
            Self::ReadOnly(s) => s.next().await,
        }
    }
}
