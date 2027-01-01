// Host configuration only. Never consult the running user's package managers,
// checkout, rustup settings or credential stores to resolve dependencies.
use std::{
    env, fs,
    os::unix::fs::symlink,
    path::{Path, PathBuf},
    process::Command,
};
use tokio::sync::watch;

type Result<T> = std::result::Result<T, &'static str>;
const DEPS: &str = "Provision a clean offline SPAN_FACTORY_DEPS/<base>/node_modules or cargo/registry bundle outside the repository. No external links or credentials.";
const RUST: &str = "Set SPAN_FACTORY_RUST_TOOLCHAIN to the absolute installed toolchain directory containing bin/cargo, bin/rustc and lib/rustlib.";
pub(super) const PATH: &str = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";
const SDK: &str = "/Library/Developer/CommandLineTools";

fn trusted(path: &Path, repo: &Path, message: &'static str) -> Result<PathBuf> {
    let root = path.canonicalize().map_err(|_| message)?;
    if !path.is_absolute()
        || !root.is_dir()
        || root.starts_with(repo)
        || repo.starts_with(&root)
        || root.components().any(|c| c.as_os_str() == ".cargo")
        || env::var_os("HOME").is_some_and(|home| Path::new(&home).starts_with(&root))
    {
        return Err(message);
    }
    Ok(root)
}

// A recording retry can span process restarts. Bind reuse to the actual
// worker, tool installations and offline inputs. Persist only the digest.
// No shell, version probes, dependency contents or inherited credentials.
fn fingerprint(
    hash: &mut sha2::Sha256,
    path: &Path,
    depth: usize,
    budget: &mut usize,
) -> Option<()> {
    use sha2::Digest;
    use std::os::unix::fs::MetadataExt;
    *budget = budget.checked_sub(1)?;
    hash.update(path.as_os_str().as_encoded_bytes());
    hash.update([0]);
    let m = match path.symlink_metadata() {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            hash.update(b"absent");
            return Some(());
        }
        Err(_) => return None,
    };
    for n in [
        m.dev(),
        m.ino(),
        m.size(),
        m.mtime() as u64,
        m.mtime_nsec() as u64,
        m.ctime() as u64,
        m.ctime_nsec() as u64,
    ] {
        hash.update(n.to_le_bytes());
    }
    if m.is_dir() {
        if depth == 0 {
            return None;
        }
        let mut entries = Vec::new();
        for file in fs::read_dir(path).ok()? {
            if entries.len() >= *budget {
                return None;
            }
            entries.push(file.ok()?.path());
        }
        entries.sort_unstable();
        for entry in entries {
            fingerprint(hash, &entry, depth - 1, budget)?;
        }
    }
    Some(())
}

pub(super) fn environment(
    repo: &Path,
    base: &str,
    worker: Option<&str>,
    rust: bool,
) -> Option<String> {
    use sha2::{Digest, Sha256};
    let mut hash = Sha256::new();
    for value in [
        "recording-v1",
        env::consts::OS,
        env::consts::ARCH,
        base,
        worker.unwrap_or("local"),
    ] {
        hash.update(value);
        hash.update([0]);
    }
    let mut budget = 250_000;
    fingerprint(&mut hash, &env::current_exe().ok()?, 0, &mut budget)?;
    for name in ["node", "npm", "cargo", "rustc", "rustdoc", "clang"] {
        hash.update(name);
        if let Some(path) = env::split_paths(PATH)
            .map(|dir| dir.join(name))
            .find(|p| p.is_file())
        {
            fingerprint(&mut hash, &path.canonicalize().ok()?, 0, &mut budget)?;
        }
    }
    if rust {
        if let Some(root) = env::var_os("SPAN_FACTORY_RUST_TOOLCHAIN") {
            let root = trusted(Path::new(&root), repo, RUST).ok()?;
            for name in ["cargo", "rustc", "rustdoc"] {
                fingerprint(&mut hash, &root.join("bin").join(name), 0, &mut budget)?;
            }
        }
        fingerprint(
            &mut hash,
            &Path::new(SDK).join("version.plist"),
            0,
            &mut budget,
        )?;
    }
    if let Some(bundle) = env::var_os("SPAN_FACTORY_DEPS") {
        let dir = trusted(Path::new(&bundle), repo, DEPS).ok()?.join(base);
        fingerprint(&mut hash, &dir.join("node_modules"), 64, &mut budget)?;
        if rust {
            for part in ["index", "cache"] {
                fingerprint(
                    &mut hash,
                    &dir.join("cargo/registry").join(part),
                    64,
                    &mut budget,
                )?;
            }
        }
    }
    Some(format!("{:x}", hash.finalize()))
}

#[test]
fn retry_fingerprint_detects_nested_dependency_changes() {
    use sha2::{Digest, Sha256};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("pkg");
    fs::create_dir(&path).unwrap();
    let digest = || {
        let mut hash = Sha256::new();
        fingerprint(&mut hash, dir.path(), 64, &mut 10).unwrap();
        hash.finalize()
    };
    fs::write(path.join("entry.js"), "one").unwrap();
    let before = digest();
    assert_eq!(before, digest());
    fs::write(path.join("entry.js"), "changed").unwrap();
    assert_ne!(before, digest());
    assert!(fingerprint(&mut Sha256::new(), dir.path(), 1, &mut 10).is_none());
}

pub(super) fn sandbox(cmd: &mut Command, repo: &Path, cargo: bool) -> Result<()> {
    let mut read = String::new();
    let mut search = PATH.to_owned();
    if cargo {
        if let Some(path) = env::var_os("SPAN_FACTORY_RUST_TOOLCHAIN") {
            let root = trusted(Path::new(&path), repo, RUST)?;
            let name = root.to_str().ok_or(RUST)?;
            if !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/._-+ ".contains(&b))
                || ["bin", "lib", "lib/rustlib"]
                    .iter()
                    .any(|path| !root.join(path).symlink_metadata().is_ok_and(|m| m.is_dir()))
                || ["cargo", "rustc", "rustdoc"].iter().any(|bin| {
                    !root
                        .join("bin")
                        .join(bin)
                        .symlink_metadata()
                        .is_ok_and(|m| m.is_file())
                })
            {
                return Err(RUST);
            }
            search = format!("{name}/bin:{PATH}");
            read.push_str(&format!(r#","{name}"="read""#));
        }
        if cfg!(target_os = "macos") {
            read.push_str(&format!(r#","{SDK}"="read""#));
            cmd.env("SDKROOT", format!("{SDK}/SDKs/MacOSX.sdk"));
        }
    }
    let profile = format!(
        r#"permissions.factory={{filesystem={{":minimal"="read",":workspace_roots"="write","/opt/homebrew/bin"="read","/opt/homebrew/Cellar"="read","/opt/homebrew/opt"="read","/opt/homebrew/lib/node_modules"="read","/usr/local/bin"="read"{read}}},network={{enabled=false}}}}"#
    );
    cmd.env("PATH", search)
        .args(["sandbox", "-c", &profile, "-P", "factory", "-C"]);
    Ok(())
}

fn copy(root: &Path, from: &Path, to: &Path, cancel: &watch::Receiver<bool>) -> Result<()> {
    fs::create_dir(to).map_err(|_| DEPS)?;
    for entry in fs::read_dir(from).map_err(|_| DEPS)? {
        if *cancel.borrow() || cancel.has_changed().is_err() {
            return Err("Verification cancelled.");
        }
        let entry = entry.map_err(|_| DEPS)?;
        let name = entry.file_name().into_string().map_err(|_| DEPS)?;
        let lower = name.to_ascii_lowercase();
        if matches!(lower.as_str(), ".git" | ".vite" | ".vite-temp")
            || lower == ".cache" && root.ends_with("node_modules")
        {
            continue;
        }
        if matches!(
            lower.as_str(),
            ".npmrc" | ".netrc" | "credentials" | "credentials.toml" | ".ssh" | ".aws"
        ) || lower.starts_with(".env")
            || lower.ends_with(".key")
            || lower.ends_with(".pem")
        {
            return Err(DEPS);
        }
        let target = to.join(name);
        let ty = entry.file_type().map_err(|_| DEPS)?;
        if ty.is_dir() {
            copy(root, &entry.path(), &target, cancel)?;
        } else if ty.is_file() {
            fs::copy(entry.path(), target).map_err(|_| DEPS)?;
        } else if ty.is_symlink() && from.ends_with(".bin") && root.ends_with("node_modules") {
            let link = fs::read_link(entry.path()).map_err(|_| DEPS)?;
            let file = entry.path().canonicalize().map_err(|_| DEPS)?;
            if link.is_absolute() || !file.starts_with(root) || !file.is_file() {
                return Err(DEPS);
            }
            // Rebuild a relative link from the canonical target. A relative
            // link escaping and re-entering the bundle need not stay safe when moved.
            let mut relative = PathBuf::new();
            for _ in from.strip_prefix(root).map_err(|_| DEPS)?.components() {
                relative.push("..");
            }
            relative.push(file.strip_prefix(root).map_err(|_| DEPS)?);
            symlink(relative, target).map_err(|_| DEPS)?;
        } else {
            return Err(DEPS);
        }
    }
    Ok(())
}

// One host-only snapshot per dependency family for this execution and base.
// No writable files or package manager state cross a sandbox boundary.
#[derive(Default)]
pub(super) struct Cache {
    modules: std::sync::OnceLock<Result<tempfile::TempDir>>,
    registry: std::sync::OnceLock<Result<tempfile::TempDir>>,
}

fn folder(dir: &Path) -> Result<()> {
    if dir.symlink_metadata().is_ok_and(|m| m.is_dir()) {
        Ok(())
    } else {
        Err(DEPS)
    }
}

fn snapshot(
    bundle: &Path,
    cargo: bool,
    cancel: &watch::Receiver<bool>,
) -> Result<tempfile::TempDir> {
    let host = tempfile::tempdir().map_err(|_| DEPS)?;
    let dest = host
        .path()
        .join(if cargo { "registry" } else { "node_modules" });
    folder(bundle)?;
    if cargo {
        folder(&bundle.join("cargo"))?;
        let registry = bundle.join("cargo/registry");
        folder(&registry)?;
        fs::create_dir(&dest).map_err(|_| DEPS)?;
        for part in ["index", "cache"] {
            let source = registry.join(part);
            folder(&source)?;
            copy(&registry, &source, &dest.join(part), cancel)?;
        }
    } else {
        let modules = bundle.join("node_modules");
        folder(&modules)?;
        copy(&modules, &modules, &dest, cancel)?;
    }
    Ok(host)
}

fn materialize(source: &Path, dest: &Path, cancel: &watch::Receiver<bool>) -> Result<()> {
    if *cancel.borrow() || cancel.has_changed().is_err() {
        return Err("Verification cancelled.");
    }
    // clonefile copies the whole validated tree on APFS. A directory clone
    // cannot follow an untrusted link because snapshot rebuilt .bin links.
    #[cfg(target_os = "macos")]
    {
        use std::{ffi::CString, os::unix::ffi::OsStrExt};
        unsafe extern "C" {
            fn clonefile(
                src: *const std::ffi::c_char,
                dst: *const std::ffi::c_char,
                flags: u32,
            ) -> i32;
        }
        let src = CString::new(source.as_os_str().as_bytes()).map_err(|_| DEPS)?;
        let dst = CString::new(dest.as_os_str().as_bytes()).map_err(|_| DEPS)?;
        // SAFETY: both NUL-terminated paths live for the duration of the call.
        if unsafe { clonefile(src.as_ptr(), dst.as_ptr(), 0) } == 0 {
            return Ok(());
        }
    }
    copy(source, source, dest, cancel)
}

impl Cache {
    pub fn prepare(
        &self,
        workspace: &Path,
        repo: &Path,
        base: &str,
        cargo: bool,
        dependencies: bool,
        cancel: &watch::Receiver<bool>,
    ) -> Result<Option<bool>> {
        let home = workspace.join("home");
        fs::create_dir(&home).map_err(|_| DEPS)?;
        let Some(bundle) = env::var_os("SPAN_FACTORY_DEPS") else {
            return if !cargo && dependencies {
                Err(DEPS)
            } else {
                Ok(None)
            };
        };
        let bundle = trusted(Path::new(&bundle), repo, DEPS)?.join(base);
        if (!cargo && !dependencies && !bundle.join("node_modules").exists())
            || (cargo && !bundle.join("cargo").exists())
        {
            return Ok(None);
        }
        self.install(workspace, &bundle, cargo, cancel).map(Some)
    }
    fn install(
        &self,
        workspace: &Path,
        bundle: &Path,
        cargo: bool,
        cancel: &watch::Receiver<bool>,
    ) -> Result<bool> {
        let (cell, name, root) = if cargo {
            (&self.registry, "registry", "home")
        } else {
            (&self.modules, "node_modules", "source")
        };
        let mut reused = true;
        let host = cell
            .get_or_init(|| {
                reused = false;
                snapshot(bundle, cargo, cancel)
            })
            .as_ref()
            .map_err(|e| *e)?;
        materialize(
            &host.path().canonicalize().map_err(|_| DEPS)?.join(name),
            &workspace.join(root).join(name),
            cancel,
        )?;
        Ok(reused)
    }
}

#[test]
fn cached_dependencies_are_isolated_even_after_a_worker_edit() {
    let tmp = tempfile::tempdir().unwrap();
    let modules = tmp.path().join("node_modules");
    fs::create_dir_all(modules.join(".bin")).unwrap();
    fs::write(modules.join("tool"), "clean").unwrap();
    symlink("../tool", modules.join(".bin/tool")).unwrap();
    let cache = Cache::default();
    let (_tx, rx) = watch::channel(false);
    for idx in 0..2 {
        let worker = tempfile::tempdir().unwrap();
        let dest = worker.path().join("source");
        fs::create_dir(&dest).unwrap();
        assert_eq!(
            cache
                .install(
                    worker.path(),
                    &tmp.path().canonicalize().unwrap(),
                    false,
                    &rx
                )
                .unwrap(),
            idx == 1
        );
        let bin = dest.join("node_modules/.bin/tool");
        assert_eq!(fs::read(&bin).unwrap(), b"clean");
        fs::write(bin, b"changed").unwrap();
        assert_eq!(fs::read(modules.join("tool")).unwrap(), b"clean");
    }
}

#[test]
fn copy_recreates_internal_bins_without_sharing_writable_files_or_external_links() {
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path().canonicalize().unwrap();
    let src = root.join("node_modules");
    let dest = root.join("dest");
    fs::create_dir_all(src.join(".bin")).unwrap();
    fs::write(src.join("tool"), "original").unwrap();
    symlink("../tool", src.join(".bin/tool")).unwrap();
    let (_sender, cancel) = watch::channel(false);
    copy(&src, &src, &dest, &cancel).unwrap();
    fs::write(dest.join(".bin/tool"), "changed").unwrap();
    assert_eq!(fs::read(src.join("tool")).unwrap(), b"original");
    symlink("../../dest/tool", src.join(".bin/escape")).unwrap();
    assert!(copy(&src, &src, &dest.with_extension("bad"), &cancel).is_err());
}
