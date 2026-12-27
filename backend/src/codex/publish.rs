use super::{files, snapshot, Result};
use serde_json::{json, Value};
use std::os::unix::fs::PermissionsExt;
use std::{
    fs,
    path::{Path, PathBuf},
};

const SAVE: &str = "Could not save the new chat files. Previous versions are unchanged.";

// Publish only verified text. Never expose the working directory or overwrite a user's file.
pub fn finish(root: &Path, before: &files::Files, space: &str) -> Result<Value> {
    let after = snapshot::collect(root)?;
    let mut output = files::results(before, &after);
    let changed = after
        .into_iter()
        .filter(|(p, c)| before.get(p) != Some(c))
        .collect::<files::Files>();
    if !changed.is_empty() {
        let base = if cfg!(test) || std::env::var_os("WORKSPACE_TEST_DB").is_some() {
            std::env::temp_dir().join("workspace-agent-tests")
        } else {
            PathBuf::from(std::env::var_os("HOME").ok_or(SAVE)?)
                .join("Library/Application Support/Workspace-EM/Agent Files")
        }
        .join(space);
        fs::create_dir_all(&base).map_err(|_| SAVE)?;
        let folder = tempfile::Builder::new()
            .permissions(fs::Permissions::from_mode(0o700))
            .prefix("result-")
            .tempdir_in(base)
            .map_err(|_| SAVE)?;
        files::write(folder.path(), &changed).map_err(|_| SAVE)?;
        output["folder"] = json!(folder.keep());
    }
    Ok(output)
}
