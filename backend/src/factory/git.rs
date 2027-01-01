use super::{Check, Run};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex, Weak},
};
use tempfile::TempDir;

type Result<T> = std::result::Result<T, &'static str>;
const GIT: &str = "Git operation failed. Check repository access and HEAD.";
const TEMP: &str = "Cannot create a private checkout.";
const LIMIT: u64 = 128 * 1024;

// The same repository can be registered in both roles. Only lock shared
// filesystem mutations, never a worker, its snapshots or the Delivery turn.
type RepositoryLock = tokio::sync::Mutex<()>;
pub(super) fn repository_lock(path: &Path) -> Arc<RepositoryLock> {
    static LOCKS: Mutex<BTreeMap<PathBuf, Weak<RepositoryLock>>> = Mutex::new(BTreeMap::new());
    let mut locks = LOCKS.lock().unwrap();
    locks.retain(|_, lock| lock.strong_count() > 0);
    if let Some(lock) = locks.get(path).and_then(Weak::upgrade) {
        return lock;
    }
    let lock = Arc::new(RepositoryLock::new(()));
    locks.insert(path.to_owned(), Arc::downgrade(&lock));
    lock
}

pub(crate) fn git(path: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.env_clear()
        .env("PATH", "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_NO_REPLACE_OBJECTS", "1")
        .env("GIT_ALLOW_PROTOCOL", "file")
        .current_dir(path)
        .args([
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.quotePath=true",
        ]);
    // Let isolated macOS tests use the standalone Command Line Tools selected
    // for cargo, without inheriting any user settings in worker processes.
    #[cfg(all(test, target_os = "macos"))]
    if std::env::var("DEVELOPER_DIR").as_deref() == Ok("/Library/Developer/CommandLineTools") {
        cmd.env("DEVELOPER_DIR", "/Library/Developer/CommandLineTools");
    }
    cmd
}

fn read(cmd: &mut Command, args: &[&str], input: Option<&str>) -> Result<String> {
    let mut child = cmd
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| GIT)?;
    if let Some(data) = input {
        let _ = child.stdin.take().unwrap().write_all(data.as_bytes());
    }
    let mut bytes = Vec::new();
    let output = child
        .stdout
        .take()
        .unwrap()
        .take(LIMIT + 1)
        .read_to_end(&mut bytes);
    let status = child.wait().map_err(|_| GIT)?;
    if bytes.len() as u64 > LIMIT {
        return Err("Patch exceeds 128 KiB. Split the ticket into smaller changes.");
    }
    if output.is_err() || !status.success() {
        return Err(GIT);
    }
    String::from_utf8(bytes).map_err(|_| "Only UTF-8 changes can be reviewed.")
}
fn value(cmd: &mut Command, args: &[&str]) -> Result<String> {
    Ok(read(cmd, args, None)?.trim_end().into())
}

fn origin_url(path: &str) -> Option<String> {
    value(
        &mut git(Path::new(path)),
        &[
            "config",
            "--local",
            "--no-includes",
            "--get-all",
            "remote.origin.url",
        ],
    )
    .ok()
}

pub(crate) fn github_origin(path: &str) -> Option<String> {
    super::repositories::github_origin(&origin_url(path)?)
}

// Local registrations need not have a GitHub slug or even an origin. Pin
// the Git metadata and remote without storing private URLs or pinning HEAD.
pub(super) fn local_identity(path: &str) -> Option<String> {
    use sha2::{Digest, Sha256};
    use std::os::unix::fs::MetadataExt;

    let mut directory = Path::new(path).join(".git");
    // A worktree or separate Git directory has a pointer file. Its inode
    // stays the same when the repository behind it is replaced.
    if directory.is_file() {
        let args = ["rev-parse", "--absolute-git-dir"];
        directory = PathBuf::from(value(&mut git(Path::new(path)), &args).ok()?);
    }
    let metadata = directory.metadata().ok()?;
    if !metadata.is_dir() {
        return None;
    }
    let mut hash = Sha256::new();
    hash.update(metadata.dev().to_le_bytes());
    hash.update(metadata.ino().to_le_bytes());
    if let Some(url) = origin_url(path) {
        hash.update(url.as_bytes());
    }
    Some(format!("{:x}", hash.finalize()))
}

pub fn repository(path: &str) -> Result<String> {
    let error = "Choose the absolute root of a local Git checkout with a commit.";
    if path.len() > 2048 || !Path::new(path).is_absolute() || path.chars().any(char::is_control) {
        return Err(error);
    }
    let root = Path::new(path).canonicalize().map_err(|_| error)?;
    if !root.join(".git").exists()
        || Path::new(&value(&mut git(&root), &["rev-parse", "--show-toplevel"])?) != root
    {
        return Err(error);
    }
    value(&mut git(&root), &["rev-parse", "--verify", "HEAD^{commit}"])?;
    root.into_os_string().into_string().map_err(|_| error)
}

// Read one object at a pinned HEAD. No worktree content, pathspecs, checkout or external filters.
pub(crate) fn inspect(repo: &str, path: &str) -> Result<serde_json::Value> {
    const DENIED: &str =
        "Select a committed source file or directory in the registered repository.";
    if repository(repo)? != repo
        || path.len() > 512
        || path.chars().any(char::is_control)
        || (path != "."
            && path.split('/').any(|part| {
                let name = part.to_ascii_lowercase();
                matches!(
                    name.as_str(),
                    "" | "."
                        | ".."
                        | ".git"
                        | ".npmrc"
                        | ".netrc"
                        | ".ssh"
                        | ".aws"
                        | "id_rsa"
                        | "id_ed25519"
                ) || name.starts_with(".env")
                    || name.ends_with(".pem")
                    || name.ends_with(".key")
                    || name.contains([':', '\\'])
            }))
    {
        return Err(DENIED);
    }
    let root = Path::new(repo);
    let base = value(&mut git(root), &["rev-parse", "--verify", "HEAD^{commit}"])?;
    let object = format!("{base}:{}", if path == "." { "" } else { path });
    match value(&mut git(root), &["cat-file", "-t", &object]).as_deref() {
        Ok("tree") => {
            let listing = read(&mut git(root), &["ls-tree", "--name-only", &object], None)?;
            let entries = listing
                .lines()
                .filter(|s| !s.starts_with(".env"))
                .take(200)
                .collect::<Vec<_>>();
            Ok(
                serde_json::json!({"base":base,"entries":entries,"shortened":listing.lines().count()>200}),
            )
        }
        Ok("blob") => {
            let source =
                read(&mut git(root), &["cat-file", "blob", &object], None).map_err(|_| DENIED)?;
            if source.contains('\0') || source.contains("PRIVATE KEY-----") {
                return Err(DENIED);
            }
            let excerpt = super::transcript::clean(
                &source[..source.floor_char_boundary(source.len().min(12000))],
            );
            Ok(serde_json::json!({"base":base,"text":excerpt,"shortened":source.len()>12000}))
        }
        _ => Err(DENIED),
    }
}

// Registration belongs to this private directory alone. Never prune other worktrees.
struct Linked {
    repo: PathBuf,
    root: PathBuf,
}
impl Drop for Linked {
    fn drop(&mut self) {
        let _ = git(&self.repo)
            .args(["worktree", "remove", "--force"])
            .arg(&self.root)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

fn lock_for(root: &Path) -> Result<Arc<RepositoryLock>> {
    let common = value(&mut git(root), &["rev-parse", "--git-common-dir"])?;
    Ok(repository_lock(
        &root.join(common).canonicalize().map_err(|_| GIT)?,
    ))
}

const MOVED: &str =
    "The feature branch changed or is in use. Check the local branch before retrying.";

fn available(repo: &Path, reference: &str, expected: &str) -> Result<()> {
    let head = value(&mut git(repo), &["rev-parse", "--verify", reference]).map_err(|_| MOVED)?;
    let trees = value(&mut git(repo), &["worktree", "list", "--porcelain"])?;
    if head != expected
        || trees
            .lines()
            .any(|line| line.strip_prefix("branch ") == Some(reference))
    {
        return Err(MOVED);
    }
    Ok(())
}

// Keep the verification index private and pinned to the original base, even on a repair.

pub struct Checkout {
    linked: Option<Linked>,
    _private: TempDir,
    meta: PathBuf,
    pub root: PathBuf,
    pub base: String,
}
impl Checkout {
    pub fn prepare(repo: &str) -> Result<Self> {
        if repository(repo)? != repo {
            return Err(GIT);
        }
        let private = tempfile::tempdir().map_err(|_| TEMP)?;
        let dir = private.path().canonicalize().map_err(|_| TEMP)?;
        let root = dir.join("source");
        std::fs::create_dir(&root).map_err(|_| TEMP)?;
        value(
            &mut git(&dir),
            &[
                "clone",
                "-q",
                "--shared",
                "--local",
                "--no-checkout",
                "--no-tags",
                "--",
                repo,
                "metadata",
            ],
        )?;
        let meta = dir.join("metadata/.git");
        let base = value(&mut git(&dir.join("metadata")), &["rev-parse", "HEAD"])?;
        let copy = Self {
            linked: None,
            _private: private,
            meta,
            root,
            base,
        };
        value(&mut copy.command(), &["read-tree", "HEAD"])?;
        value(&mut copy.command(), &["checkout-index", "--all"])?;
        Ok(copy)
    }
    pub(super) fn link(&mut self, run: &Run) -> Result<Option<String>> {
        let repo = Path::new(&run.path);
        let lock = lock_for(repo)?;
        let _guard = lock.blocking_lock();
        if self.base != run.base
            || value(&mut git(repo), &["rev-parse", "HEAD"])? != self.base
            || github_origin(&run.path) != run.github
        {
            return Err(
                "The repository changed before Coding. Check the checkout and start again.",
            );
        }
        let name = format!("span/{}", run.id);
        let root = self.root.with_file_name("coding");
        let mut cmd = git(repo);
        cmd.args(["worktree", "add", "--no-checkout"]);
        let target = if let Some(expected) = &run.feature_head {
            if run.branch != name {
                return Err(MOVED);
            }
            available(repo, &format!("refs/heads/{name}"), expected)?;
            cmd.arg(&root).arg(&name);
            run.base_branch.clone()
        } else {
            let target = value(&mut git(repo), &["symbolic-ref", "-q", "HEAD"])
                .ok()
                .and_then(|s| s.strip_prefix("refs/heads/").map(String::from));
            cmd.arg("-b").arg(&name).arg(&root).arg(&self.base);
            target
        };
        value(&mut cmd, &[])
            .map_err(|_| "Cannot create the Coding worktree. Check for a branch name conflict.")?;
        self.linked = Some(Linked {
            repo: repo.to_owned(),
            root: root.clone(),
        });
        value(&mut git(&root), &["read-tree", "HEAD"])?;
        self.materialize(&root)?;
        self.root = root;
        Ok(target)
    }

    // The verified tree lives in the private index. Release our own linked
    // checkout before Review so a crash cannot leave the branch in use.
    pub(super) fn release_for_review(&mut self) {
        if let Some(link) = self.linked.take() {
            self.root = link.root.with_file_name("source");
            drop(link);
        }
    }

    fn command(&self) -> Command {
        let mut cmd = git(&self.root);
        cmd.env("GIT_DIR", &self.meta)
            .env("GIT_WORK_TREE", &self.root);
        cmd
    }
    pub(super) fn restore(&self, patch: &str, tree: &str) -> Result<()> {
        read(
            &mut self.command(),
            &["apply", "--whitespace=nowarn", "-"],
            Some(patch),
        )?;
        if self.inspect()?.1 != tree {
            return Err("The saved patch could not be restored exactly.");
        }
        Ok(())
    }
    pub fn inspect(&self) -> Result<(String, String)> {
        value(&mut self.command(), &["add", "-A", "--", "."])?;
        let diff = read(
            &mut self.command(),
            &[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--cached",
                "--full-index",
                "--no-renames",
                "HEAD",
                "--",
            ],
            None,
        )?;
        if diff.is_empty() {
            return Err("Codex produced no changes.");
        }
        if diff.lines().any(|line| {
            line.starts_with("Binary files ")
                || line.starts_with("new file mode 160000")
                || line.starts_with("new file mode 120000")
                || line.starts_with("new mode 120000")
                || line.starts_with("index ") && line.ends_with(" 160000")
        }) {
            return Err(
                "Binary, submodule or new symlink changes require manual review outside Span.",
            );
        }
        Ok((diff, value(&mut self.command(), &["write-tree"])?))
    }
    pub(super) fn changed_paths(&self, previous: &str) -> Result<Vec<String>> {
        let files = read(
            &mut self.command(),
            &[
                "diff",
                "--cached",
                "--name-only",
                "--no-renames",
                "-z",
                previous,
                "--",
            ],
            None,
        )?;
        Ok(files.split_terminator('\0').map(str::to_owned).collect())
    }
    pub(super) fn guard_repair(files: &[String], protect_tests: bool) -> Result<()> {
        for file in files {
            let name = file.rsplit('/').next().unwrap_or("");
            let config = name == "package.json"
                || name == ".npmrc"
                || name.contains(".config.")
                || file.starts_with(".agents/")
                || file.starts_with(".specify/")
                || file.starts_with("specs/001-span/");
            let test = file
                .split('/')
                .any(|p| matches!(p, "test" | "tests" | "__tests__"))
                || name.contains(".test.")
                || name.contains(".spec.")
                || name.starts_with("test.");
            if config || (protect_tests && test) {
                return Err("Repair attempted to change tests or configuration. Inspect the failure manually.");
            }
        }
        Ok(())
    }

    pub(super) fn hygiene(&self) -> Result<bool> {
        match self
            .command()
            .args(["diff", "--cached", "--check", "HEAD", "--"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|_| GIT)?
            .code()
        {
            Some(0) => Ok(true),
            Some(2) => Ok(false),
            _ => Err(GIT),
        }
    }

    pub fn check(
        &self,
        check: Check,
        cancel: &tokio::sync::watch::Receiver<bool>,
        logs: &mut String,
    ) -> std::result::Result<String, super::checks::Failure> {
        value(
            &mut self.command(),
            &["diff", "--cached", "--check", "HEAD", "--"],
        )
        .map_err(|_| "Git found whitespace errors or conflict markers.")?;
        if check == Check::Patch {
            return Ok("Git patch check passed.".into());
        }
        // Re-materialize only the staged files. Ignored files left by the worker cannot affect tests.
        let tests = self.snapshot()?;
        super::checks::run(tests.path(), check, cancel, logs)
    }

    // Each test or reviewer receives a separate copy of the exact staged tree.
    pub(super) fn snapshot(&self) -> Result<TempDir> {
        let dir = tempfile::tempdir_in(self._private.path()).map_err(|_| TEMP)?;
        let root = dir.path().canonicalize().map_err(|_| TEMP)?;
        self.materialize(&root)?;
        Ok(dir)
    }

    pub(super) fn workspace(&self) -> Result<TempDir> {
        let dir = tempfile::tempdir_in(self._private.path()).map_err(|_| TEMP)?;
        let root = dir.path().join("source");
        std::fs::create_dir(&root).map_err(|_| TEMP)?;
        self.materialize(&root)?;
        Ok(dir)
    }

    fn materialize(&self, root: &Path) -> Result<()> {
        value(
            self.command().env("GIT_WORK_TREE", root).current_dir(root),
            &["checkout-index", "--all"],
        )?;
        Ok(())
    }
}

pub(super) fn checkpoint(run: &Run) -> Result<String> {
    write_commit(run, true).map(|(_, head)| head)
}

pub fn approve(run: &Run) -> Result<(String, String)> {
    write_commit(run, false)
}

fn write_commit(run: &Run, checkpoint: bool) -> Result<(String, String)> {
    if run.check == Check::Auto && !run.approval_evidence() {
        return Err(super::verification::STALE);
    }
    let repo = &run.path;
    if repository(repo)? != *repo {
        return Err(GIT);
    }
    let root = Path::new(repo);
    let lock = lock_for(root)?;
    let _guard = lock.blocking_lock();
    let private = tempfile::tempdir().map_err(|_| TEMP)?;
    let index = private.path().join("index");
    let command = || {
        let mut cmd = git(root);
        cmd.env("GIT_INDEX_FILE", &index);
        cmd
    };
    value(&mut command(), &["read-tree", &run.base])?;
    read(
        &mut command(),
        &["apply", "--cached", "--whitespace=nowarn", "-"],
        Some(&run.patch),
    )?;
    if value(&mut command(), &["write-tree"])? != run.tree {
        return Err("Patch verification failed.");
    }
    let name = format!("span/{}", run.id);
    let reference = format!("refs/heads/{name}");
    let mut cmd = command();
    for key in ["AUTHOR", "COMMITTER"] {
        cmd.env(format!("GIT_{key}_NAME"), "Span Factory")
            .env(format!("GIT_{key}_EMAIL"), "factory@localhost")
            .env(
                format!("GIT_{key}_DATE"),
                format!("{} +0000", run.created / 1000),
            );
    }
    let commit = read(
        &mut cmd,
        &["commit-tree", &run.tree, "-p", &run.base],
        Some(&format!("{}\n", run.title)),
    )?;
    if let Some(expected) = &run.feature_head {
        if run.branch != name || github_origin(repo) != run.github {
            return Err(MOVED);
        }
        available(root, &reference, expected)?;
        if commit.trim() != expected {
            if !checkpoint {
                return Err(MOVED);
            }
            value(
                &mut command(),
                &[
                    "update-ref",
                    "--no-deref",
                    &reference,
                    commit.trim(),
                    expected,
                ],
            )
            .map_err(|_| MOVED)?;
        }
    } else if checkpoint {
        return Err(MOVED);
    }
    // Legacy runs created before worktrees still support local delivery only.
    else if value(&mut command(), &["rev-parse", "--verify", &reference])
        .ok()
        .as_deref()
        != Some(commit.trim())
    {
        value(
            &mut command(),
            &["update-ref", "--no-deref", &reference, commit.trim(), ""],
        )
        .map_err(|_| "Cannot create the branch. Check for a name conflict.")?;
    }
    Ok((name, commit.trim().to_owned()))
}

// Discard removes only a branch that still points to Factory's saved commit.
pub(super) fn cleanup(run: &Run) -> Result<()> {
    let root = Path::new(&run.path);
    let expected = run.feature_head.as_deref().ok_or(MOVED)?;
    if run.branch != format!("span/{}", run.id)
        || run.commit.is_some()
        || github_origin(&run.path) != run.github
    {
        return Err(MOVED);
    }
    let reference = format!("refs/heads/{}", run.branch);
    let lock = lock_for(root)?;
    let _guard = lock.blocking_lock();
    available(root, &reference, expected)?;
    value(
        &mut git(root),
        &["update-ref", "--no-deref", "-d", &reference, expected],
    )?;
    Ok(())
}
