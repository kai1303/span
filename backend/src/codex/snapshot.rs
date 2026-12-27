use super::{
    files::{valid, Files, INVALID, LIMIT},
    Result,
};
use rustix::fs::{open, openat, Dir, FileType, Mode, OFlags};
use std::{fs::File, io::Read, os::fd::OwnedFd, path::Path};

const FLAGS: OFlags = OFlags::RDONLY
    .union(OFlags::NOFOLLOW)
    .union(OFlags::CLOEXEC)
    .union(OFlags::NONBLOCK);

// Walk descriptor-relative paths. Never follow links or read special files from a tool.
pub fn collect(root: &Path) -> Result<Files> {
    let mut files = Files::new();
    let dir = open(root, FLAGS | OFlags::DIRECTORY, Mode::empty()).map_err(|_| INVALID)?;
    visit(dir, "", &mut files, &mut 100)?;
    Ok(files)
}

fn visit(dir: OwnedFd, prefix: &str, files: &mut Files, budget: &mut usize) -> Result<()> {
    for entry in Dir::read_from(&dir).map_err(|_| INVALID)? {
        let entry = entry.map_err(|_| INVALID)?;
        let name = entry.file_name().to_str().map_err(|_| INVALID)?;
        if name == "." || name == ".." {
            continue;
        }
        *budget = budget.checked_sub(1).ok_or(INVALID)?;
        let path = format!("{prefix}{name}");
        if !valid(&path) {
            return Err(INVALID);
        }
        match entry.file_type() {
            FileType::Directory => {
                let next = openat(&dir, name, FLAGS | OFlags::DIRECTORY, Mode::empty())
                    .map_err(|_| INVALID)?;
                visit(next, &format!("{path}/"), files, budget)?;
            }
            FileType::RegularFile if files.len() < 20 => {
                let fd = openat(&dir, name, FLAGS, Mode::empty()).map_err(|_| INVALID)?;
                let info = rustix::fs::fstat(&fd).map_err(|_| INVALID)?;
                if info.st_nlink != 1
                    || FileType::from_raw_mode(info.st_mode) != FileType::RegularFile
                {
                    return Err(INVALID);
                }
                let mut content = String::new();
                File::from(fd)
                    .take((LIMIT + 1) as u64)
                    .read_to_string(&mut content)
                    .map_err(|_| INVALID)?;
                if content.len() > LIMIT || content.contains('\0') {
                    return Err(INVALID);
                }
                files.insert(path, content);
            }
            _ => return Err(INVALID),
        }
    }
    Ok(())
}
