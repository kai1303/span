use super::{
    analysis::{self, Graph},
    Result, FAILED,
};
use crate::factory::{git_command as git, github_origin};
use std::{
    collections::BTreeMap,
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::Stdio,
};

const OWNERS: [&str; 3] = [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"];
const LIMIT: usize = 256 * 1024;

fn read(root: &Path, args: &[&str], limit: u64) -> Result<Vec<u8>> {
    let mut child = git(root)
        .args(args)
        .env("GIT_NO_LAZY_FETCH", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| FAILED)?;
    let mut bytes = vec![];
    let read = child
        .stdout
        .take()
        .unwrap()
        .take(limit + 1)
        .read_to_end(&mut bytes);
    let status = child.wait().map_err(|_| FAILED)?;
    if bytes.len() as u64 > limit {
        return Err("Repository tree exceeds the indexing limit.");
    }
    if read.is_err() || !status.success() {
        return Err(FAILED);
    }
    Ok(bytes)
}

pub(super) fn head(path: &str, origin: Option<&str>) -> Result<String> {
    let root = Path::new(path);
    if !root.is_absolute()
        || root.canonicalize().map_err(|_| FAILED)? != root
        || !root.join(".git").exists()
    {
        return Err(FAILED);
    }
    let (bytes, actual_origin) = std::thread::scope(|scope| {
        let origin = scope.spawn(|| github_origin(path));
        let bytes = read(
            root,
            &["rev-parse", "--show-toplevel", "--verify", "HEAD^{commit}"],
            4096,
        )?;
        Ok::<_, &'static str>((bytes, origin.join().map_err(|_| FAILED)?))
    })?;
    let (top, commit) = std::str::from_utf8(&bytes)
        .map_err(|_| FAILED)?
        .trim_end()
        .split_once('\n')
        .ok_or(FAILED)?;
    if top != path || actual_origin.as_deref() != origin {
        return Err("Checkout changed. Review it in Repositories.");
    }
    if !matches!(commit.len(), 40 | 64) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(FAILED);
    }
    Ok(commit.into())
}

fn source(path: &str) -> bool {
    !path.split('/').any(|p| {
        p.starts_with('.')
            || matches!(
                p,
                "node_modules" | "dist" | "vendor" | "target" | "build" | "coverage"
            )
    }) && !path.ends_with(".min.js")
        && matches!(
            path.rsplit('.').next(),
            Some("ts" | "tsx" | "js" | "jsx" | "mts" | "cts" | "cjs" | "mjs" | "rs")
        )
}

// Only regular blobs from the pinned tree. Never pass a filename to Git or open a worktree file.
pub(super) fn scan(path: &str, commit: &str) -> Result<Graph> {
    let root = Path::new(path);
    let tree = read(root, &["ls-tree", "-rlz", commit], 16 * 1024 * 1024)?;
    let mut files = BTreeMap::new();
    let mut skipped = 0;
    let mut budget = 16 * 1024 * 1024;
    let mut owners = None;
    let mut guides = vec![];
    for row in tree.split(|&b| b == 0).filter(|b| !b.is_empty()) {
        let Ok(row) = std::str::from_utf8(row) else {
            skipped += 1;
            continue;
        };
        let (meta, path) = row.split_once('\t').ok_or(FAILED)?;
        let fields: Vec<_> = meta.split_ascii_whitespace().collect();
        let [mode, "blob", oid, size] = fields.as_slice() else {
            continue;
        };
        if !matches!(*mode, "100644" | "100755") {
            continue;
        }
        let size = size.parse::<usize>().map_err(|_| FAILED)?;
        if let Some(rank) = OWNERS.iter().position(|p| *p == path) {
            if owners.is_none_or(|(old, _, _)| rank < old) {
                owners = Some((rank, *oid, size))
            }
        } else if guides.len() < 8
            && size <= 65536
            && (path.eq_ignore_ascii_case("readme.md")
                || path.eq_ignore_ascii_case("architecture.md")
                || ((path.starts_with("docs/adr/") || path.starts_with("docs/architecture"))
                    && path.ends_with(".md")))
        {
            guides.push((*oid, size));
        } else if source(path) {
            if size > LIMIT
                || size > budget
                || files.len() >= 2000
                || path.len() > 512
                || path.chars().any(char::is_control)
            {
                skipped += 1;
                continue;
            }
            budget -= size;
            files.insert(path, (*oid, size));
        }
    }
    let mut child = git(root)
        .args(["cat-file", "--batch"])
        .env("GIT_NO_LAZY_FETCH", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| FAILED)?;
    let result = (|| {
        let mut input = child.stdin.take().unwrap();
        let mut output = BufReader::new(child.stdout.take().unwrap());
        let mut blob = |oid: &str, size: usize| -> Result<Option<String>> {
            writeln!(input, "{oid}").map_err(|_| FAILED)?;
            let mut header = String::new();
            output.read_line(&mut header).map_err(|_| FAILED)?;
            if header != format!("{oid} blob {size}\n") {
                return Err(FAILED);
            }
            let mut buf = vec![0; size + 1];
            output.read_exact(&mut buf).map_err(|_| FAILED)?;
            buf.pop();
            Ok(String::from_utf8(buf)
                .ok()
                .filter(|s| !s.contains('\0') && !s.contains("PRIVATE KEY-----")))
        };
        let rules = match owners {
            Some((_, oid, size)) if size <= LIMIT => {
                blob(oid, size)?.ok_or("Unreadable CODEOWNERS file.")?
            }
            Some(_) => return Err("CODEOWNERS exceeds 256 KiB."),
            None => String::new(),
        };
        let mut headings = vec![];
        for (oid, size) in guides {
            if let Some(guide) = blob(oid, size)? {
                // Sample introductory Markdown headings only. A shell comment in a
                // fenced code block must not be treated as repository documentation.
                for heading in guide
                    .lines()
                    .take_while(|line| {
                        !line.contains("```") && !line.contains("~~~") && !line.contains("<!--")
                    })
                    .filter_map(|s| {
                        s.strip_prefix('#')?
                            .trim_start_matches('#')
                            .strip_prefix(' ')
                    })
                    .map(str::trim)
                    .filter(|s| {
                        !s.is_empty()
                            && s.len() <= 100
                            && s.chars()
                                .all(|c| c.is_alphanumeric() || " &.,():/-".contains(c))
                            && s.split_whitespace().all(|word| word.chars().count() <= 32)
                            && !s.chars().any(char::is_control)
                    })
                    .take(4)
                {
                    headings.push(heading.to_owned());
                }
            }
        }
        let mut sources = BTreeMap::new();
        for (&path, &(oid, size)) in &files {
            if let Some(text) = blob(oid, size)? {
                sources.insert(path, text);
            } else {
                skipped += 1
            }
        }
        Ok((sources, rules, skipped, headings))
    })();
    let status = child.wait().map_err(|_| FAILED)?;
    let (sources, rules, skipped, headings) = result?;
    if !status.success() {
        return Err(FAILED);
    }
    let mut graph = analysis::analyze(commit, sources, &rules, skipped)?;
    for file in &mut graph.files {
        file.oid = files[file.path.as_str()].0.to_owned();
    }
    graph.headings = headings;
    Ok(graph)
}

// Only the index supplies the blob ID and declaration range. No checkout
// filenames, worktree buffers or client-supplied Git references are read.
pub(super) fn declaration(root: &str, oid: &str, span: tree_sitter::Range) -> Result<String> {
    let bytes = read(
        Path::new(root),
        &["--no-replace-objects", "cat-file", "blob", oid],
        LIMIT as u64,
    )?;
    let text = std::str::from_utf8(&bytes).map_err(|_| FAILED)?;
    if text.contains('\0') || text.contains("PRIVATE KEY-----") {
        return Err(FAILED);
    }
    text.get(span.start_byte..span.end_byte)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or(FAILED)
}
