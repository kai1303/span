// A build owns its scratch tree. As in codex/snapshot, never give a privileged
// consumer a path through directories that candidate processes could replace.
use rustix::fs::{fstat, open, openat, Dir, FileType, Mode, OFlags};
use std::{fs, io::Read, os::fd::OwnedFd, path::Path};
use tempfile::TempDir;

pub(super) const INVALID: &str =
    "Provide a fresh production dist with regular static assets, no links, under 128 MiB.";
type Result<T> = std::result::Result<T, &'static str>;
const READ: OFlags = OFlags::RDONLY
    .union(OFlags::NOFOLLOW)
    .union(OFlags::CLOEXEC)
    .union(OFlags::NONBLOCK);

pub(super) fn seal(root: &Path) -> Result<TempDir> {
    let flags = READ | OFlags::DIRECTORY;
    let dir = open(root, flags, Mode::empty()).map_err(|_| INVALID)?;
    let source = openat(&dir, "source", flags, Mode::empty()).map_err(|_| INVALID)?;
    let dist = openat(&source, "dist", flags, Mode::empty()).map_err(|_| INVALID)?;
    let preview = tempfile::tempdir().map_err(|_| INVALID)?;
    visit(dist, preview.path(), &mut 10000, &mut (128 * 1024 * 1024))?;
    Ok(preview)
}

fn visit(dir: OwnedFd, dest: &Path, files: &mut usize, bytes: &mut u64) -> Result<()> {
    for entry in Dir::read_from(&dir).map_err(|_| INVALID)? {
        let entry = entry.map_err(|_| INVALID)?;
        let name = entry.file_name().to_str().map_err(|_| INVALID)?;
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        *files = files.checked_sub(1).ok_or(INVALID)?;
        let path = dest.join(name);
        match entry.file_type() {
            FileType::Directory => {
                let next = openat(&dir, name, READ | OFlags::DIRECTORY, Mode::empty())
                    .map_err(|_| INVALID)?;
                fs::create_dir(&path).map_err(|_| INVALID)?;
                visit(next, &path, files, bytes)?;
            }
            FileType::RegularFile => {
                let fd = openat(&dir, name, READ, Mode::empty()).map_err(|_| INVALID)?;
                let info = fstat(&fd).map_err(|_| INVALID)?;
                if info.st_nlink != 1
                    || FileType::from_raw_mode(info.st_mode) != FileType::RegularFile
                {
                    return Err(INVALID);
                }
                let mut output = fs::File::create_new(path).map_err(|_| INVALID)?;
                let size = std::io::copy(&mut fs::File::from(fd).take(*bytes + 1), &mut output)
                    .map_err(|_| INVALID)?;
                *bytes = bytes.checked_sub(size).ok_or(INVALID)?;
            }
            _ => return Err(INVALID),
        }
    }
    Ok(())
}

#[test]
fn preview_is_detached_and_rejects_linked_files_or_dist() {
    use std::os::unix::fs::symlink;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let dist = root.join("source/dist");
    fs::create_dir_all(&dist).unwrap();
    fs::write(dist.join("index.html"), "fresh").unwrap();
    let saved = seal(root).unwrap();
    fs::write(dist.join("index.html"), "replaced").unwrap();
    assert_eq!(fs::read(saved.path().join("index.html")).unwrap(), b"fresh");
    symlink("../outside", dist.join("x")).unwrap();
    assert!(seal(root).is_err());
    fs::remove_dir_all(&dist).unwrap();
    symlink(root, dist).unwrap();
    assert!(seal(root).is_err());
}
