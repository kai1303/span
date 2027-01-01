// Resolve direct calls against the defining file, never a repository-wide name match.
use super::analysis::File;
use super::symbols::CallSite;
use std::collections::HashMap;

type Definitions = HashMap<String, Option<usize>>;
fn declare(names: &mut Definitions, name: &str, id: usize) {
    names
        .entry(name.into())
        .and_modify(|v| *v = None)
        .or_insert(Some(id));
}

fn rust_module<'a>(
    path: &'a str,
    target: &str,
    index: &'a HashMap<String, Definitions>,
) -> Option<&'a str> {
    let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
    let mut parts: Vec<_> = dir.split('/').filter(|v| !v.is_empty()).collect();
    if !matches!(name, "mod.rs" | "main.rs" | "lib.rs") {
        parts.push(name.strip_suffix(".rs")?)
    }
    for part in target.split("::") {
        match part {
            "self" => {}
            "super" => {
                parts.pop()?;
            }
            "crate" => {
                parts.truncate(parts.iter().rposition(|s| *s == "src").map_or(0, |i| i + 1));
            }
            s if s.chars().all(|c| c.is_alphanumeric() || c == '_') => parts.push(s),
            _ => return None,
        }
    }
    let base = parts.join("/");
    let mut found = [
        format!("{base}.rs"),
        format!("{base}/mod.rs"),
        format!("{base}/lib.rs"),
        format!("{base}/main.rs"),
    ]
    .into_iter()
    .filter_map(|name| index.get_key_value(&name).map(|(k, _)| k.as_str()));
    let first = found.next()?;
    found.next().is_none().then_some(first)
}

pub(super) fn connect(files: &mut [File]) {
    let mut local = HashMap::new();
    let mut exports = HashMap::new();
    for file in files.iter() {
        let mut names = Definitions::new();
        let mut public = Definitions::new();
        for symbol in &file.symbols {
            if symbol.kind != "function" {
                continue;
            }
            declare(&mut names, &symbol.name, symbol.id);
            if symbol.exported {
                declare(
                    &mut public,
                    if symbol.default {
                        "default"
                    } else {
                        &symbol.name
                    },
                    symbol.id,
                );
            }
        }
        local.insert(file.path.clone(), names);
        exports.insert(file.path.clone(), public);
    }
    let mut remaining = 50000;
    let mut sites_left = 100000;
    for file in files {
        let rust = file.path.ends_with(".rs");
        for symbol in &mut file.symbols {
            for (call, ends) in std::mem::take(&mut symbol.candidates) {
                if remaining == 0 {
                    file.partial = true;
                    break;
                }
                let (base, member) = call
                    .split_once(if rust { "::" } else { "." })
                    .unwrap_or((&call, ""));
                if symbol.shadows.contains(base) {
                    continue;
                }
                let target = if rust && !member.is_empty() {
                    let (module, name) = call.rsplit_once("::").unwrap();
                    rust_module(&file.path, module, &local).and_then(|path| local[path].get(name))
                } else if let Some((module, name)) = file.bindings.get(base) {
                    if rust {
                        rust_module(&file.path, module, &local)
                            .and_then(|path| local[path].get(name))
                    } else {
                        let key = match (name.as_str(), member) {
                            ("*", property) if !property.is_empty() => property,
                            (original, "") => original,
                            _ => continue,
                        };
                        exports.get(module).and_then(|names| names.get(key))
                    }
                } else {
                    local[&file.path].get(&call)
                };
                if let Some(Some(id)) = target {
                    if *id == symbol.id {
                        continue;
                    }
                    if symbol.calls.insert(*id) {
                        remaining -= 1;
                    }
                    // Link the local spelling (including aliases), excluding the module prefix.
                    let width = call
                        .rsplit(if rust { "::" } else { "." })
                        .next()
                        .unwrap()
                        .len();
                    for end in ends {
                        if sites_left == 0 {
                            file.partial = true;
                            break;
                        }
                        symbol.sites.push(CallSite {
                            start: end - width,
                            end,
                            target: *id,
                        });
                        sites_left -= 1;
                    }
                }
            }
            symbol.shadows.clear();
            symbol.sites.sort_unstable_by_key(|site| site.start);
        }
    }
}
