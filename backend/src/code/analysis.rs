use super::{owners::Owners, Result};
use super::{
    resolution,
    symbols::{Module, Symbol},
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use tree_sitter::{Node, Parser};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Graph {
    commit: String,
    pub(super) files: Vec<File>,
    skipped: usize,
    partial_owners: bool,
    pub headings: Vec<String>,
}
#[derive(Serialize, Default)]
pub(super) struct File {
    pub path: String,
    fingerprint: String,
    #[serde(skip)]
    pub(super) oid: String,
    pub symbols: Vec<Symbol>,
    #[serde(skip)]
    pub bindings: BTreeMap<String, (String, String)>,
    imports: BTreeSet<String>,
    owners: Vec<String>,
    unresolved: usize,
    pub partial: bool,
}
fn resolve(path: &str, reference: &str, paths: &BTreeMap<&str, String>) -> Option<String> {
    let mut parts = path.split('/').collect::<Vec<_>>();
    let name = parts.pop()?;
    if let Some(stem) = name.strip_suffix(".rs") {
        if !matches!(stem, "main" | "mod" | "lib" | "build") {
            parts.push(stem)
        }
        parts.push(reference);
        let base = parts.join("/");
        return [format!("{base}.rs"), format!("{base}/mod.rs")]
            .into_iter()
            .find(|p| paths.contains_key(p.as_str()));
    }
    for part in reference.split('/') {
        match part {
            "" | "." => (),
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    let base = parts.join("/");
    if paths.contains_key(base.as_str()) && !base.ends_with(".rs") {
        return Some(base);
    }
    let extensions: &[&str] = match base.rsplit_once('.').map(|(_, s)| s) {
        Some("js" | "jsx") => &["ts", "tsx"],
        Some("mjs") => &["mts"],
        Some("cjs") => &["cts"],
        _ => &[],
    };
    for ext in extensions {
        let candidate = format!("{}.{ext}", base.rsplit_once('.')?.0);
        if paths.contains_key(candidate.as_str()) {
            return Some(candidate);
        }
    }
    for suffix in ["", "/index"] {
        for ext in ["ts", "tsx", "js", "jsx", "mts", "cts", "mjs", "cjs"] {
            let candidate = format!("{base}{suffix}.{ext}");
            if paths.contains_key(candidate.as_str()) {
                return Some(candidate);
            }
        }
    }
    None
}

fn value<'a>(node: Node, source: &'a str) -> &'a str {
    &source[node.byte_range()]
}

fn dependency<'a>(node: Node, source: &'a str, rust: bool) -> Option<&'a str> {
    if rust {
        return (node.kind() == "mod_item"
            && node.child_by_field_name("body").is_none()
            && node.parent()?.kind() == "source_file")
            .then(|| node.child_by_field_name("name").map(|n| value(n, source)))
            .flatten();
    }
    let literal = match node.kind() {
        "import_statement" | "export_statement" => node.child_by_field_name("source")?,
        "call_expression"
            if matches!(
                value(node.child_by_field_name("function")?, source),
                "require" | "import"
            ) =>
        {
            node.child_by_field_name("arguments")?.named_child(0)?
        }
        _ => return None,
    };
    if literal.kind() != "string" {
        return None;
    }
    let s = value(literal, source);
    let text = s.get(1..s.len().checked_sub(1)?)?;
    (text.starts_with("./") || text.starts_with("../")).then_some(text)
}

pub(super) fn analyze(
    commit: &str,
    sources: BTreeMap<&str, String>,
    rules: &str,
    skipped: usize,
) -> Result<Graph> {
    let owners = Owners::parse(rules)?;
    let mut parser = Parser::new();
    let mut files = vec![];
    let mut fields_left = 32_000usize;
    let mut edges = 0;
    let mut next = 0;
    for (&path, source) in &sources {
        let rust = path.ends_with(".rs");
        let language = match path.rsplit('.').next() {
            Some("tsx") => tree_sitter_typescript::LANGUAGE_TSX,
            Some("ts" | "mts" | "cts") => tree_sitter_typescript::LANGUAGE_TYPESCRIPT,
            Some("rs") => tree_sitter_rust::LANGUAGE,
            _ => tree_sitter_javascript::LANGUAGE,
        };
        parser
            .set_language(&language.into())
            .map_err(|_| "Source grammar unavailable.")?;
        let mut file = File {
            path: path.into(),
            fingerprint: format!("{:x}", Sha256::digest(source.as_bytes())),
            owners: owners.for_file(path),
            ..File::default()
        };
        let start = std::time::Instant::now();
        let mut stop = |_: &tree_sitter::ParseState| start.elapsed().as_millis() > 150;
        let options = tree_sitter::ParseOptions::new().progress_callback(&mut stop);
        let Some(tree) = parser.parse_with_options(
            &mut |offset, _| &source.as_bytes()[offset..],
            None,
            Some(options),
        ) else {
            parser.reset();
            file.partial = true;
            files.push(file);
            continue;
        };
        file.partial = tree.root_node().has_error();
        let mut module = Module::default();
        let mut cursor = tree.walk();
        'walk: loop {
            let node = cursor.node();
            if let Some(reference) = dependency(node, source, rust) {
                if edges >= 20000 || reference.len() > 512 {
                    file.partial = true
                } else if let Some(target) = resolve(path, reference, &sources) {
                    module.bind(node, source, &target);
                    if target != path && file.imports.insert(target) {
                        edges += 1;
                    }
                } else {
                    file.unresolved += 1;
                }
            }
            module.visit(node, source, path, &mut next);
            if cursor.goto_first_child() {
                continue;
            }
            while !cursor.goto_next_sibling() {
                if !cursor.goto_parent() {
                    break 'walk;
                }
            }
        }
        super::fields::resolve(&mut module.symbols, &mut module.partial);
        for symbol in &mut module.symbols {
            if symbol.fields.len() > fields_left {
                symbol.fields.truncate(fields_left);
                module.partial = true;
            }
            fields_left -= symbol.fields.len();
        }
        file.symbols = module.symbols;
        file.bindings = module.imports;
        file.partial |= module.partial;
        files.push(file);
    }
    resolution::connect(&mut files);
    Ok(Graph {
        commit: commit.into(),
        files,
        skipped,
        partial_owners: owners.partial,
        headings: vec![],
    })
}
