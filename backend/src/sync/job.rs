// Tokio coordinates jobs within one service. The file lock also covers a newly opened
// API while launchd is finishing an import or graph extraction in a different process.
use crate::{
    model::{Outcome, Problem},
    store::{Role, Store},
};
use std::{fs::File, path::Path, sync::Arc};
use tokio::sync::{Mutex, OwnedMutexGuard};

pub(super) struct Job {
    _local: OwnedMutexGuard<()>,
    _file: Option<File>,
}

fn lock(path: &Path) -> Outcome<File> {
    let file = File::options()
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(|_| Problem(503, "Cannot coordinate background sync.".into()))?;
    file.try_lock().map_err(|_| {
        Problem(
            409,
            "A background refresh is in progress. Retry shortly.".into(),
        )
    })?;
    Ok(file)
}

impl Job {
    pub(super) fn acquire(
        store: &Store,
        name: &'static str,
        gate: &Arc<Mutex<()>>,
        busy: impl FnOnce() -> Problem,
    ) -> Outcome<Self> {
        let local = gate.clone().try_lock_owned().map_err(|_| busy())?;
        let file = if !store.isolated()
            && matches!(
                name,
                "knowledge" | "slack" | "googlemeet" | "notion" | "confluence"
            ) {
            let role = match store.role {
                Role::Manager => "em",
                Role::Contributor => "ic",
            };
            let root = std::env::home_dir()
                .ok_or_else(|| Problem(503, "Local settings unavailable.".into()))?;
            Some(lock(
                &root
                    .join("Library/Application Support/Workspace-EM")
                    .join(format!("{role}-{name}.lock")),
            )?)
        } else {
            None
        };
        Ok(Self {
            _local: local,
            _file: file,
        })
    }
}

#[test]
fn separate_workers_exclude_one_another_until_completion() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("em-knowledge.lock");
    let held = lock(&path).unwrap();
    assert_eq!(lock(&path).unwrap_err().0, 409);
    let _other = lock(&dir.path().join("ic-knowledge.lock")).unwrap();
    drop(held);
    assert!(lock(&path).is_ok());
}
