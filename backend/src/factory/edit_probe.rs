//! Probe the same pinned CLI, permission profile and scratch location as Coding.
//! The preflight SSH process and the detached worker share only a capability
//! marker beside the trusted runner. No repository or model input is used.
use super::{edit::Edit, tools::Result};
use crate::codex::{WORKSPACE_POLICY, WORKSPACE_PROFILE};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

const FAILED:&str="The remote worker could not verify file editing in its isolated workspace. Check the worker installation and scratch directory.";
const SAMPLE: &str = "span-edit-probe.txt";
const PATCH: &str =
    "*** Begin Patch\n*** Update File: span-edit-probe.txt\n@@\n-before\n+after\n*** End Patch";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Method {
    Native,
    Managed,
}

impl Method {
    pub fn guidance(self, managed: bool) -> Result<&'static str> {
        match (self,managed) {
            (Self::Native,true)=>Ok("\nUse native apply_patch for edits. If its runtime is denied, immediately use edit_file with a unique literal. Do not try scripting runtimes. Only edit during Coding."),
            (Self::Native,false)=>Ok("\nUse native apply_patch for edits during Coding."),
            (Self::Managed,true)=>Ok("\nNative patching failed the worker preflight. Use edit_file directly during Coding. Replace a unique exact literal or create with empty before. Do not retry apply_patch or try scripting runtimes."),
            (Self::Managed,false)=>Err(FAILED)
        }
    }
}

fn key(runner: &Path, cli: &Path) -> Option<String> {
    let mut h = Sha256::new();
    for path in [runner, cli] {
        let m = path.metadata().ok()?;
        h.update(path.as_os_str().as_encoded_bytes());
        for n in [
            m.dev(),
            m.ino(),
            m.len(),
            m.ctime() as u64,
            m.ctime_nsec() as u64,
            m.mtime() as u64,
            m.mtime_nsec() as u64,
        ] {
            h.update(n.to_le_bytes());
        }
    }
    h.update(WORKSPACE_POLICY);
    h.update(WORKSPACE_PROFILE);
    h.update(PATCH);
    Some(format!("{:x}", h.finalize()))
}

fn managed(root: &Path) -> Result<()> {
    let file = root.join(SAMPLE);
    for (before, after) in [("", "before\n"), ("before\n", "after\n")] {
        let args = json!({"path":SAMPLE,"before":before,"after":after});
        Edit::parse(&args, &Default::default())?.apply(root)?;
        if fs::read(&file).ok().as_deref() != Some(after.as_bytes()) {
            return Err(FAILED);
        }
    }
    fs::remove_file(file).map_err(|_| FAILED)
}

async fn native(root: &Path, cli: &Path) -> Result<()> {
    let file = root.join(SAMPLE);
    fs::write(&file, b"before\n").map_err(|_| FAILED)?;
    // Fixed synthetic patch only. No repository bytes on the command line.
    let mut cmd = tokio::process::Command::new(cli);
    cmd.env_clear()
        .current_dir(root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    for name in ["HOME", "PATH", "TMPDIR", "CODEX_HOME", "USER", "LANG"] {
        if let Some(value) = std::env::var_os(name) {
            cmd.env(name, value);
        }
    }
    cmd.args([
        "sandbox",
        "-c",
        WORKSPACE_POLICY,
        "-P",
        WORKSPACE_PROFILE,
        "--",
    ])
    .arg(cli)
    .args(["--codex-run-as-apply-patch", PATCH]);
    let status = tokio::time::timeout(Duration::from_secs(4), cmd.status())
        .await
        .map_err(|_| FAILED)?
        .map_err(|_| FAILED)?;
    if !status.success() || fs::read(&file).ok().as_deref() != Some(b"after\n") {
        return Err(FAILED);
    }
    fs::remove_file(file).map_err(|_| FAILED)
}

async fn check(runner: &Path, cli: &Path) -> Result<Method> {
    let dir = runner.parent().ok_or(FAILED)?;
    let marker = dir.join(".editing-capability");
    let fingerprint = key(runner, cli).ok_or(FAILED)?;
    if fs::symlink_metadata(&marker).is_ok_and(|m| m.is_file() && m.len() < 128) {
        if let Ok(value) = fs::read_to_string(&marker) {
            if value == fingerprint {
                return Ok(Method::Native);
            }
        }
    }
    let scratch = tempfile::tempdir().map_err(|_| FAILED)?;
    managed(scratch.path()).map_err(|_| FAILED)?;
    if native(scratch.path(), cli).await.is_err() {
        // A transient native failure must not poison later jobs.
        return Ok(Method::Managed);
    }
    if let Ok(mut file) = tempfile::NamedTempFile::new_in(dir) {
        if file.write_all(fingerprint.as_bytes()).is_ok() {
            let _ = file.persist(marker);
        }
    }
    Ok(Method::Native)
}

pub(super) async fn preflight() -> Result<Method> {
    let cli: PathBuf = crate::agents::Agent::Codex.executable().ok_or(FAILED)?;
    let runner = std::env::current_exe().map_err(|_| FAILED)?;
    check(&runner, &cli).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    #[tokio::test]
    async fn verify_content_cache_positive_only_and_invalidate_on_binary_change() {
        let dir = tempfile::tempdir().unwrap();
        let runner = dir.path().join("runner");
        let cli = dir.path().join("codex");
        fs::write(&runner, "v1").unwrap();
        fs::write(&cli,format!("#!/bin/sh\necho probe >> '{}/calls'\n[ \"$1\" = sandbox ] && [ \"$4\" = -P ] && [ \"$5\" = workspace-chat ] || exit 1\nprintf 'after\\n' > span-edit-probe.txt\n",dir.path().display())).unwrap();
        fs::set_permissions(&cli, fs::Permissions::from_mode(0o700)).unwrap();
        for _ in 0..2 {
            assert_eq!(check(&runner, &cli).await.unwrap(), Method::Native);
        }
        assert_eq!(
            fs::read_to_string(dir.path().join("calls")).unwrap(),
            "probe\n"
        );
        fs::write(&runner, "v2-build").unwrap();
        assert_eq!(check(&runner, &cli).await.unwrap(), Method::Native);
        assert_eq!(
            fs::read_to_string(dir.path().join("calls")).unwrap(),
            "probe\nprobe\n"
        );
        fs::write(&cli, "#!/bin/sh\nexit 0\n").unwrap();
        assert_eq!(check(&runner, &cli).await.unwrap(), Method::Managed);
        assert!(Method::Managed
            .guidance(true)
            .unwrap()
            .contains("edit_file"));
        assert!(Method::Managed.guidance(false).is_err());
        fs::remove_file(&cli).unwrap();
        assert!(check(&runner, &cli).await.is_err());
    }
    #[test]
    fn managed_probe_removes_its_file() {
        let scratch = tempfile::tempdir().unwrap();
        managed(scratch.path()).unwrap();
        assert_eq!(fs::read_dir(scratch.path()).unwrap().count(), 0);
    }
}
