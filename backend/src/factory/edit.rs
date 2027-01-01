//! A bounded, literal edit inside the writable checkout. Never evaluate a
//! command, follow links, modify an inode in place or expose text in activity.
use super::{tools::Result, verification::suite};
use rustix::fs::{self, AtFlags, Mode, OFlags};
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    fs::File,
    io::{Read, Write},
    os::unix::fs::MetadataExt,
    path::Path,
};

const DENIED: &str =
    "Unavailable edit target. Use an unprotected source file in the current checkout.";
const STALE: &str = "Edit did not match exactly once. Read the current target before retrying.";
const INVALID: &str = "Supply path, before and after. Use an empty before only for a new file.";
const LIMIT: usize = 512 * 1024;
pub(super) fn definition() -> Value {
    json!({"type":"function","name":"edit_file","deferLoading":false,
        "description":"Coding only. Replace one unique literal in a source file, or create a new file with empty before. Existing directories only. No commands, patterns or deletions.",
        "inputSchema":{"type":"object","additionalProperties":false,"required":["path","before","after"],
            "properties":{"path":{"type":"string","maxLength":240},"before":{"type":"string","maxLength":32768},"after":{"type":"string","maxLength":32768}}}})
}

pub(super) struct Edit<'a> {
    path: &'a str,
    before: &'a str,
    after: &'a str,
}
impl<'a> Edit<'a> {
    pub fn parse(args: &'a Value, protected: &BTreeSet<String>) -> Result<Self> {
        let path = args["path"].as_str().ok_or(INVALID)?;
        let before = args["before"].as_str().ok_or(INVALID)?;
        let after = args["after"].as_str().ok_or(INVALID)?;
        if args.as_object().is_none_or(|o| o.len() != 3)
            || before == after
            || [before, after]
                .iter()
                .any(|x| x.len() > 32768 || x.contains('\0'))
        {
            return Err(INVALID);
        }
        let lower = path.to_ascii_lowercase();
        let allowed = super::intake_discovery::source_parts(&lower).is_some()
            || matches!(
                lower.rsplit('.').next(),
                Some("css" | "scss" | "html" | "md" | "txt")
            );
        if !allowed
            || path.len() > 240
            || !path
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b))
            || lower.split('/').any(|part| {
                part.is_empty()
                    || part.starts_with('.')
                    || matches!(
                        part,
                        "target"
                            | "node_modules"
                            | "vendor"
                            | "build"
                            | "dist"
                            | "generated"
                            | "rules.md"
                            | "agents.md"
                    )
            })
            || lower.contains(".config.")
            || lower.starts_with("specs/") && path != "specs/001-span/tasks.md"
            || protected.iter().any(|p| p.eq_ignore_ascii_case(path))
            || (!before.is_empty() && suite(&lower))
        {
            return Err(DENIED);
        }
        Ok(Self {
            path,
            before,
            after,
        })
    }
    pub fn activity(&self) -> Value {
        json!({"path":self.path,"create":self.before.is_empty()})
    }
    pub fn apply(&self, root: &Path) -> Result<Value> {
        let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        let mut dir = fs::open(root, flags, Mode::empty()).map_err(|_| DENIED)?;
        let mut pieces = self.path.split('/');
        let name = pieces.next_back().ok_or(DENIED)?;
        for part in pieces {
            dir = fs::openat(&dir, part, flags, Mode::empty()).map_err(|_| DENIED)?;
        }
        let create = self.before.is_empty();
        let mut mode = 0o600;
        let mut original = None;
        let body = if create {
            self.after.to_owned()
        } else {
            let fd = fs::openat(
                &dir,
                name,
                OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK,
                Mode::empty(),
            )
            .map_err(|_| DENIED)?;
            let file = File::from(fd);
            let meta = file.metadata().map_err(|_| DENIED)?;
            if !meta.is_file() || meta.nlink() != 1 || meta.len() > LIMIT as u64 {
                return Err(DENIED);
            }
            mode = meta.mode() & 0o777;
            original = Some(meta);
            let mut text = String::new();
            file.take(LIMIT as u64 + 1)
                .read_to_string(&mut text)
                .map_err(|_| DENIED)?;
            if text.len() > LIMIT || text.contains('\0') {
                return Err(DENIED);
            }
            let at = text.find(self.before).ok_or(STALE)?;
            if text.rfind(self.before) != Some(at) {
                return Err(STALE);
            }
            text.replace_range(at..at + self.before.len(), self.after);
            text
        };
        if body.len() > LIMIT {
            return Err(DENIED);
        }
        let temp = format!(".span-edit-{}", uuid::Uuid::new_v4());
        let fd = fs::openat(
            &dir,
            temp.as_str(),
            OFlags::CREATE | OFlags::EXCL | OFlags::WRONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW,
            Mode::from_bits_truncate(0o600),
        )
        .map_err(|_| DENIED)?;
        let result = (|| {
            let mut file = File::from(fd);
            file.write_all(body.as_bytes()).map_err(|_| DENIED)?;
            fs::fchmod(&file, Mode::from_bits_truncate(mode as _)).map_err(|_| DENIED)?;
            if let Some(old) = original {
                let current =
                    fs::statat(&dir, name, AtFlags::SYMLINK_NOFOLLOW).map_err(|_| STALE)?;
                if current.st_ino != old.ino()
                    || current.st_nlink != 1
                    || current.st_size != old.size() as i64
                    || current.st_mtime != old.mtime()
                    || current.st_mtime_nsec != old.mtime_nsec()
                {
                    return Err(STALE);
                }
                fs::renameat(&dir, temp.as_str(), &dir, name).map_err(|_| DENIED)?;
            } else {
                fs::linkat(&dir, temp.as_str(), &dir, name, AtFlags::empty()).map_err(|_| {
                    "Cannot create file. Check its path and whether it already exists."
                })?;
            }
            Ok(json!({"edited":true,"created":create,"bytes":body.len()}))
        })();
        if create || result.is_err() {
            let _ = fs::unlinkat(&dir, temp.as_str(), AtFlags::empty());
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::symlink};
    fn edit(root: &Path, path: &str, before: &str, after: &str) -> Result<Value> {
        Edit::parse(
            &json!({"path":path,"before":before,"after":after}),
            &Default::default(),
        )?
        .apply(root)
    }
    #[test]
    fn literal_edit_is_scoped_and_never_blindly_overwrites() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        let path = root.join("a.rs");
        edit(root, "a.rs", "", "original\n🦀\n").unwrap();
        assert!(edit(root, "a.rs", "", "overwrite").is_err());
        assert!(edit(root, "a.rs", "missing", "overwrite").is_err());
        edit(root, "a.rs", "🦀", "changed").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "original\nchanged\n");
        assert!(edit(root, "a.rs", "\n", "ambiguous").is_err());
        assert!(edit(root, "a.rs", "original", &"a".repeat(33000)).is_err());
        let other = tempfile::tempdir().unwrap();
        let external = other.path().join("outside.rs");
        fs::write(&external, "original").unwrap();
        symlink(other.path(), root.join("alias")).unwrap();
        symlink(&external, root.join("file.rs")).unwrap();
        fs::hard_link(&external, root.join("hard.rs")).unwrap();
        for file in ["alias/outside.rs", "file.rs", "hard.rs"] {
            assert!(edit(root, file, "original", "changed").is_err());
        }
        assert!(edit(root, "alias/new.rs", "", "new").is_err());
        assert!(!other.path().join("new.rs").exists());
        assert_eq!(fs::read_to_string(external).unwrap(), "original");
        assert!(!fs::read_dir(root)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with(".span-edit")));
    }
    #[test]
    fn deny_sensitive_paths_frozen_suites_and_invalid_inputs() {
        let protected = BTreeSet::from(["src/One.rs".to_string()]);
        for p in [
            "src/one.rs",
            "/tmp/a.rs",
            "../a.rs",
            "src//x.rs",
            "src/./a.rs",
            "src/../a.rs",
            "src/.env.rs",
            ".git/test.rs",
            "Cargo.toml",
            "tests/helper.ts",
            "a.test.js",
            "src/RULES.md",
            "specs/001-span/plan.md",
            "a.config.ts",
        ] {
            assert!(
                Edit::parse(&json!({"path":p,"before":"one","after":"two"}), &protected).is_err(),
                "{p}"
            );
        }
        assert!(Edit::parse(
            &json!({"path":"user.rs","before":"a","after":"b","cmd":"never"}),
            &protected
        )
        .is_err());
    }
}
