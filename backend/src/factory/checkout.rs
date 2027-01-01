// A confirmed run may materialize a selected GitHub repository. Never fetch,
// reset or replace an existing checkout, even when the registration was removed.
use super::{git, repositories::github_origin};
use crate::{store::Role, sync::github::Source};
use rustix::{
    fs::{renameat_with, RenameFlags, CWD},
    process::{kill_process_group, Pid, Signal},
};
use std::{
    fs,
    future::Future,
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{process::Command, time::timeout};

type Result<T> = std::result::Result<T, &'static str>;
const LOCATION: &str = "Cannot create a private checkout. Add a local path in Integrations.";
const CONFLICT: &str =
    "Checkout location is occupied or has a different origin. Check Integrations → Repositories.";
const CLONE: &str =
    "GitHub clone failed. Check GitHub access, disk space and the repository's default branch.";

fn layout(role: Role, slug: &str) -> Result<([&str; 6], &str)> {
    if github_origin(&format!("https://github.com/{slug}")).as_deref() != Some(slug) {
        return Err("Invalid GitHub repository.");
    }
    let (owner, name) = slug.split_once('/').ok_or(LOCATION)?;
    let workspace = match role {
        Role::Manager => "personal",
        Role::Contributor => "ic",
    };
    Ok((
        [".local", "share", "span", "checkouts", workspace, owner],
        name,
    ))
}

// Reservation checks must use the worker's exact destination without
// creating directories for waiting submissions.
pub(super) fn managed_path(role: Role, slug: &str) -> Option<PathBuf> {
    let (parents, name) = layout(role, slug).ok()?;
    let mut target = PathBuf::from(std::env::var_os("HOME")?)
        .canonicalize()
        .ok()?;
    target.extend(parents);
    Some(target.join(name))
}

fn directory(home: &Path, role: Role, slug: &str) -> Result<PathBuf> {
    let (parents, name) = layout(role, slug)?;
    let mut parent = home.canonicalize().map_err(|_| LOCATION)?;
    for part in parents {
        parent.push(part);
        match fs::DirBuilder::new().mode(0o700).create(&parent) {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(LOCATION),
            _ => (),
        }
        if !parent.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return Err(LOCATION);
        }
    }
    Ok(parent.join(name))
}

async fn verify(path: PathBuf, slug: &str) -> Result<String> {
    let slug = slug.to_owned();
    tokio::task::spawn_blocking(move || {
        let root = path.to_str().ok_or(LOCATION)?;
        if !path
            .join(".git")
            .symlink_metadata()
            .is_ok_and(|m| m.is_dir())
            || git::repository(root).as_deref() != Ok(root)
            || git::github_origin(root).as_ref() != Some(&slug)
        {
            return Err(CONFLICT);
        }
        Ok(root.to_owned())
    })
    .await
    .map_err(|_| LOCATION)?
}

// Also terminate the HTTPS transport when the owning worker is cancelled.
struct Group(Pid);
impl Drop for Group {
    fn drop(&mut self) {
        let _ = kill_process_group(self.0, Signal::KILL);
    }
}

async fn ensure(
    target: PathBuf,
    slug: &str,
    command: impl Future<Output = Result<Command>>,
) -> Result<String> {
    // Wait for a sibling clone, then verify and reuse its checkout.
    let _guard = git::repository_lock(&target).lock_owned().await;
    match target.symlink_metadata() {
        Ok(m) if m.is_dir() => return verify(target, slug).await,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        _ => return Err(CONFLICT),
    }
    let temp = tempfile::tempdir_in(target.parent().ok_or(LOCATION)?).map_err(|_| LOCATION)?;
    let staged = temp.path().join("source");
    let mut command = command.await?;
    let mut child = command
        .current_dir(temp.path())
        .args([
            "clone",
            "--quiet",
            "--no-recurse-submodules",
            "--template=",
            "--",
            &format!("https://github.com/{slug}.git"),
            "source",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| CLONE)?;
    let group = Group(
        child
            .id()
            .and_then(|id| Pid::from_raw(id as i32))
            .ok_or(CLONE)?,
    );
    let status = timeout(Duration::from_secs(600), child.wait())
        .await
        .map_err(|_| "GitHub clone timed out. Add a local checkout in Integrations.")?
        .map_err(|_| CLONE)?;
    std::mem::forget(group);
    if !status.success() {
        return Err(CLONE);
    }
    verify(staged.clone(), slug).await.map_err(|_| CLONE)?;
    renameat_with(CWD, &staged, CWD, &target, RenameFlags::NOREPLACE).map_err(|_| CONFLICT)?;
    target.into_os_string().into_string().map_err(|_| LOCATION)
}

pub(super) async fn resolve(source: Source) -> Result<String> {
    let home = PathBuf::from(std::env::var_os("HOME").ok_or(LOCATION)?);
    let target = directory(&home, source.role, &source.slug)?;
    ensure(target, &source.slug, async {
        let mut command = Command::from(git::git(&home));
        command
            .env("HOME", &home)
            .env("GIT_ALLOW_PROTOCOL", "https")
            .env("GH_PROMPT_DISABLED", "1")
            .env("GH_NO_UPDATE_NOTIFIER", "1")
            .args([
                "-c",
                "http.followRedirects=false",
                "-c",
                "credential.helper=!gh auth git-credential",
            ]);
        source.authenticate(&mut command).await?;
        Ok(command)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    async fn offline() -> Result<Command> {
        panic!("Existing checkout must not start a download")
    }

    #[tokio::test]
    async fn clone_once_with_a_disposable_git_remote() {
        let home = tempfile::tempdir().unwrap();
        let (_repo, source) = super::super::tests::fixture();
        let slug = "example/widgets";
        let path = directory(home.path(), Role::Contributor, slug).unwrap();
        let other = directory(home.path(), Role::Manager, slug).unwrap();
        assert_ne!(path, other);
        // Git rewrites transport only. It keeps the requested GitHub origin on disk.
        let mut git = git::git(home.path());
        git.args([
            "-c",
            &format!("url.file://{source}.insteadOf=https://github.com/{slug}.git"),
        ]);
        let saved = ensure(path.clone(), slug, async { Ok(Command::from(git)) })
            .await
            .unwrap();
        assert_eq!(git::github_origin(&saved).as_deref(), Some(slug));
        assert_eq!(
            fs::read_to_string(path.join("hello")).unwrap(),
            "original\n"
        );
        fs::write(path.join("hello"), "my local edits").unwrap();
        assert_eq!(ensure(path.clone(), slug, offline()).await.unwrap(), saved);
        assert_eq!(
            fs::read_to_string(path.join("hello")).unwrap(),
            "my local edits"
        );
        assert!(ensure(path.clone(), "demo/different", offline())
            .await
            .is_err());
        symlink(&path, &other).unwrap();
        assert!(ensure(other, slug, offline()).await.is_err());
        assert_eq!(
            fs::read_to_string(path.join("hello")).unwrap(),
            "my local edits"
        );
    }

    #[tokio::test]
    async fn reject_traversal_and_preserve_occupied_and_failed_destinations() {
        let home = tempfile::tempdir().unwrap();
        for slug in [
            "../repo",
            "invalid/..",
            "bad/x.git",
            "owner/repo/-x",
            "owner/x?y",
            "a/.",
        ] {
            assert!(directory(home.path(), Role::Manager, slug).is_err());
        }
        let slug = "example/widgets";
        let path = directory(home.path(), Role::Manager, slug).unwrap();
        assert!(
            ensure(path.clone(), slug, async { Ok(Command::new("false")) })
                .await
                .is_err()
        );
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 0);
        fs::create_dir(&path).unwrap();
        fs::write(path.join("hi"), "sentinel").unwrap();
        assert!(ensure(path.clone(), slug, offline()).await.is_err());
        assert!(path.join("hi").is_file());
        symlink(&path, path.parent().unwrap().with_file_name("other")).unwrap();
        assert!(directory(home.path(), Role::Manager, "other/repo").is_err());
    }
}
