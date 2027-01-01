// Transfer only a pinned commit and its tree. No working files, refs, remotes,
// config, hooks, parent commits, or untracked data cross the SSH connection.
use super::{git, verification::Signals, Check, Run};
use std::{
    io::{Read, Write},
    path::Path,
    process::Stdio,
};
type Result<T> = std::result::Result<T, &'static str>;
const SNAPSHOT: &str = "Cannot transfer the pinned Factory snapshot.";
const MAX_PACK: u64 = 256 * 1024 * 1024;

fn oid(id: &str) -> bool {
    id.len() == 40 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

pub(super) fn pack(repo: &str, base: &str) -> Result<Vec<u8>> {
    if !oid(base) {
        return Err(SNAPSHOT);
    }
    let path = Path::new(repo);
    let listing = git::git(path)
        .args([
            "rev-list",
            "--objects",
            "--no-object-names",
            &format!("{base}^{{tree}}"),
        ])
        .output()
        .map_err(|_| SNAPSHOT)?;
    if !listing.status.success() {
        return Err(SNAPSHOT);
    }
    let mut input = tempfile::tempfile().map_err(|_| SNAPSHOT)?;
    use std::io::Seek;
    writeln!(input, "{base}")
        .and_then(|_| input.write_all(&listing.stdout))
        .and_then(|_| input.rewind())
        .map_err(|_| SNAPSHOT)?;
    let mut child = git::git(path)
        .args(["pack-objects", "--stdout", "--threads=2", "--window=0"])
        .stdin(input)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| SNAPSHOT)?;
    let mut data = Vec::new();
    let read = child
        .stdout
        .take()
        .ok_or(SNAPSHOT)?
        .take(MAX_PACK + 1)
        .read_to_end(&mut data);
    if !child.wait().map_err(|_| SNAPSHOT)?.success()
        || read.is_err()
        || data.len() as u64 > MAX_PACK
    {
        return Err(SNAPSHOT);
    }
    Ok(data)
}

pub(super) fn unpack(
    path: &Path,
    run: &Run,
    pack: &[u8],
) -> Result<(git::Checkout, Option<Signals>)> {
    if !oid(&run.base) || pack.len() as u64 > MAX_PACK || !pack.starts_with(b"PACK") {
        return Err(SNAPSHOT);
    }
    let exec = |args: &[&str]| {
        git::git(path)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .ok()
            .filter(|s| s.success())
            .map(|_| ())
            .ok_or(SNAPSHOT)
    };
    exec(&["init", "--quiet", "--initial-branch=source", "--template="])?;
    let mut child = git::git(path)
        .args(["index-pack", "--stdin"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| SNAPSHOT)?;
    let result = child.stdin.take().ok_or(SNAPSHOT)?.write_all(pack);
    if !child.wait().map_err(|_| SNAPSHOT)?.success() || result.is_err() {
        return Err(SNAPSHOT);
    }
    exec(&["update-ref", "HEAD", &run.base])?;
    let mut copy = git::Checkout::prepare(path.to_str().ok_or(SNAPSHOT)?)?;
    if copy.base != run.base {
        return Err(SNAPSHOT);
    }
    let signals = (run.check == Check::Auto)
        .then(|| Signals::read(&copy.root))
        .transpose()?;
    if !run.patch.is_empty() {
        copy.restore(&run.patch, &run.tree)?;
    }
    // The real branch and its expected previous head stay on the coordinator.
    let mut isolated = run.clone();
    isolated.feature_head = None;
    isolated.path = path.to_str().ok_or(SNAPSHOT)?.to_owned();
    isolated.github = None;
    copy.link(&isolated)?;
    Ok((copy, signals))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transfers_only_the_selected_tree() {
        let src = tempfile::tempdir().unwrap();
        let root = src.path().canonicalize().unwrap();
        let git = |args: &[&str]| {
            let out = git::git(&root)
                .args([
                    "-c",
                    "user.email=test@example.invalid",
                    "-c",
                    "user.name=Test",
                ])
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success());
            String::from_utf8(out.stdout).unwrap().trim().to_owned()
        };
        git(&["init", "-q"]);
        std::fs::write(root.join("x"), "first").unwrap();
        git(&["add", "x"]);
        git(&["commit", "-qm", "first"]);
        let parent = git(&["rev-parse", "HEAD"]);
        std::fs::write(root.join("x"), "pinned").unwrap();
        git(&["commit", "-qam", "second"]);
        let mut run = super::super::tests::run(root.to_str().unwrap().into());
        run.base = git(&["rev-parse", "HEAD"]);
        std::fs::write(root.join("x"), "dirty").unwrap();
        std::fs::write(root.join("private"), "untracked").unwrap();
        let bytes = pack(&run.path, &run.base).unwrap();
        let dest = tempfile::tempdir().unwrap();
        let path = dest.path().canonicalize().unwrap();
        let (copy, _) = unpack(&path, &run, &bytes).unwrap();
        assert_eq!(
            std::fs::read_to_string(copy.root.join("x")).unwrap(),
            "pinned"
        );
        assert!(!copy.root.join("private").exists());
        assert!(!git::git(&path)
            .args(["cat-file", "-e", &parent])
            .status()
            .unwrap()
            .success());
        assert!(pack(&run.path, "--all").is_err());
    }
}
