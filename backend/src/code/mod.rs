mod analysis;
pub mod architecture;
mod fields;
mod objects;
mod owners;
mod resolution;
mod symbols;
#[cfg(test)]
mod tests;

use crate::model::{Outcome, Problem};
use axum::body::Bytes;
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
};

type Result<T> = std::result::Result<T, &'static str>;
const FAILED: &str = "Cannot read the committed repository. Check its registration and HEAD.";

// Immutable commit trees can share parsing work within a registration. Callers resolve the role's registration first.
// Keep no source or paths to local checkouts in the cache.
struct Entry {
    key: String,
    result: Option<Result<Arc<Index>>>,
}

pub struct Index {
    pub bytes: Bytes,
    commit: String,
    definitions: std::collections::HashMap<usize, Definition>,
}

#[derive(Clone)]
struct Definition {
    oid: Arc<str>,
    span: tree_sitter::Range,
    sites: Vec<symbols::CallSite>,
}

// Convert sorted Tree-sitter byte offsets to JavaScript string offsets in one pass.
fn source_offsets(code: &str, sites: &mut [symbols::CallSite]) -> Result<()> {
    let (mut byte, mut units) = (0, 0);
    for site in sites {
        for offset in [&mut site.start, &mut site.end] {
            units += code
                .get(byte..*offset)
                .ok_or(FAILED)?
                .encode_utf16()
                .count();
            byte = *offset;
            *offset = units;
        }
    }
    Ok(())
}

impl Index {
    fn build(commit: String, graph: analysis::Graph) -> Result<Self> {
        let bytes = serde_json::to_vec(&graph)
            .map(Bytes::from)
            .map_err(|_| FAILED)?;
        let mut definitions = std::collections::HashMap::new();
        for file in graph.files {
            let oid: Arc<str> = file.oid.into();
            for symbol in file.symbols {
                definitions.insert(
                    symbol.id,
                    Definition {
                        oid: oid.clone(),
                        span: symbol.span,
                        sites: symbol.sites,
                    },
                );
            }
        }
        Ok(Self {
            bytes,
            commit,
            definitions,
        })
    }

    pub async fn source(
        &self,
        path: String,
        commit: &str,
        id: usize,
    ) -> Outcome<serde_json::Value> {
        if commit != self.commit {
            return Err(Problem(409, "HEAD changed. Refresh the repository.".into()));
        }
        let Definition {
            oid,
            span,
            mut sites,
        } = self
            .definitions
            .get(&id)
            .cloned()
            .ok_or_else(|| Problem(404, "Symbol is not in this index.".into()))?;
        let code = tokio::task::spawn_blocking(move || objects::declaration(&path, &oid, span))
            .await
            .unwrap_or(Err(FAILED))
            .map_err(|e| Problem(409, e.into()))?;
        source_offsets(&code, &mut sites).map_err(|e| Problem(409, e.into()))?;
        Ok(serde_json::json!({
            "commit":commit,"symbol":id,"firstLine":span.start_point.row+1,"code":code,"sites":sites
        }))
    }
}

#[derive(Default, Clone)]
pub struct Indexes(Arc<Mutex<VecDeque<Entry>>>);

impl Indexes {
    pub async fn get(
        &self,
        id: &str,
        path: String,
        origin: Option<String>,
    ) -> Outcome<Option<Arc<Index>>> {
        let (path, commit) = tokio::task::spawn_blocking(move || {
            objects::head(&path, origin.as_deref()).map(|commit| (path, commit))
        })
        .await
        .unwrap_or(Err(FAILED))
        .map_err(|e| Problem(409, e.into()))?;
        let key = format!("{id}:{commit}");
        let mut entries = self.0.lock().unwrap();
        if let Some(i) = entries.iter().position(|e| e.key == key) {
            let result = entries[i].result.clone();
            if matches!(result, Some(Err(_))) {
                entries.remove(i);
            }
            return result.transpose().map_err(|e| Problem(422, e.into()));
        }
        if entries.iter().filter(|e| e.result.is_none()).count() >= 2 {
            return Err(Problem(
                429,
                "Two repositories are indexing. Try again shortly.".into(),
            ));
        }
        if entries.len() >= 6 {
            if let Some(i) = entries.iter().position(|e| e.result.is_some()) {
                entries.remove(i);
            }
        }
        entries.push_back(Entry {
            key: key.clone(),
            result: None,
        });
        let cache = self.clone();
        tokio::spawn(async move {
            let base = commit.clone();
            let result = tokio::task::spawn_blocking(move || {
                let graph = objects::scan(&path, &base)?;
                Index::build(base, graph).map(Arc::new)
            })
            .await
            .unwrap_or(Err(FAILED));
            if let Some(entry) = cache.0.lock().unwrap().iter_mut().find(|e| e.key == key) {
                entry.result = Some(result);
            }
        });
        Ok(None)
    }
}
