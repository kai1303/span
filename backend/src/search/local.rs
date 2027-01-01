use super::cache;
use reqwest::{redirect::Policy, Client, Method};
use serde_json::{json, Value};
use std::{
    net::TcpListener,
    process::{Child, Command, Stdio},
    time::Duration,
};
use tokio::time::sleep;

const MODEL: &str = "all-minilm:22m";

fn embedding_key(uid: &str, q: &str) -> Result<[u8; 32], ()> {
    // Share query vectors across records and Knowledge in the same access
    // scope. The mcp_ prefix keeps the public and browser namespaces apart.
    let (_, space) = uid.split_once('_').ok_or(())?;
    cache::key(&(MODEL, space, q))
}

pub(super) struct Local {
    #[cfg(test)]
    pub embedded_inputs: std::sync::atomic::AtomicUsize,
    vectors: cache::Cache<Vec<f32>, 128, 300>,
    pub background_jobs: tokio::sync::Semaphore,
    pub document_batches: tokio::sync::Semaphore,
    pub warm_model: tokio::sync::OnceCell<bool>,
    child: Child,
    _cache: tempfile::TempDir,
    root: String,
    key: String,
    client: Client,
}

impl Drop for Local {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Local {
    pub async fn start() -> Result<Self, ()> {
        let cache = tempfile::Builder::new()
            .prefix("span-search-")
            .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
            .tempdir()
            .map_err(|_| ())?;
        let addr = TcpListener::bind("127.0.0.1:0")
            .and_then(|s| s.local_addr())
            .map_err(|_| ())?;
        let key = uuid::Uuid::new_v4().simple().to_string();
        let client = Client::builder()
            .redirect(Policy::none())
            .no_proxy()
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|_| ())?;
        // No inherited cloud credentials, proxies, analytics, or shared data directory.
        let child = Command::new("meilisearch")
            .env_clear()
            .env("PATH", std::env::var_os("PATH").unwrap_or_default())
            .env("MEILI_MASTER_KEY", &key)
            .current_dir(cache.path())
            .args([
                "--env",
                "production",
                "--no-analytics",
                "--http-addr",
                &addr.to_string(),
                "--max-indexing-threads",
                "2",
                "--max-indexing-memory",
                "256MiB",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| ())?;
        let mut local = Self {
            #[cfg(test)]
            embedded_inputs: Default::default(),
            vectors: Default::default(),
            background_jobs: tokio::sync::Semaphore::new(1),
            document_batches: tokio::sync::Semaphore::new(1),
            warm_model: Default::default(),
            child,
            _cache: cache,
            root: format!("http://{addr}"),
            key,
            client,
        };
        for _ in 0..150 {
            if local.child.try_wait().map_err(|_| ())?.is_some() {
                return Err(());
            }
            if local.call(Method::GET, "/version", None).await.is_ok() {
                return Ok(local);
            }
            sleep(Duration::from_millis(20)).await;
        }
        Err(())
    }

    pub(super) async fn call(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<Value, ()> {
        let mut request = self
            .client
            .request(method, format!("{}{path}", self.root))
            .bearer_auth(&self.key);
        if let Some(body) = body {
            request = request.json(body);
        }
        request
            .send()
            .await
            .map_err(|_| ())?
            .error_for_status()
            .map_err(|_| ())?
            .json()
            .await
            .map_err(|_| ())
    }

    pub async fn task(&self, method: Method, path: &str, data: &Value) -> Result<(), ()> {
        let id = self
            .call(method, path, (!data.is_null()).then_some(data))
            .await?["taskUid"]
            .as_u64()
            .ok_or(())?;
        for _ in 0..600 {
            sleep(Duration::from_millis(20)).await;
            match self
                .call(Method::GET, &format!("/tasks/{id}"), None)
                .await?["status"]
                .as_str()
            {
                Some("succeeded") => return Ok(()),
                Some("processing" | "enqueued") => {}
                _ => return Err(()),
            }
        }
        Err(())
    }

    pub async fn model_available(&self) -> bool {
        if std::env::var("SPAN_PREWARM_EMBEDDINGS").as_deref() == Ok("0") {
            return false;
        }
        let Ok(response) = self
            .client
            .get("http://127.0.0.1:11434/api/tags")
            .timeout(Duration::from_secs(2))
            .send()
            .await
        else {
            return false;
        };
        let Ok(tags) = response.json::<Value>().await else {
            return false;
        };
        tags["models"]
            .as_array()
            .is_some_and(|list| list.iter().any(|m| m["name"] == MODEL))
    }

    pub async fn query_vector(&self, uid: &str, q: &str) -> Result<Vec<f32>, ()> {
        let vector = self
            .vectors
            .load(embedding_key(uid, q)?, async {
                self.embed(&[q.to_owned()]).await?.pop().ok_or(())
            })
            .await?;
        Ok((*vector).clone())
    }

    pub async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, ()> {
        #[cfg(test)]
        self.embedded_inputs
            .fetch_add(texts.len(), std::sync::atomic::Ordering::Relaxed);
        let response: Value = self
            .client
            .post("http://127.0.0.1:11434/api/embed")
            .json(&json!({"model":MODEL,"input":texts,"truncate":true}))
            .send()
            .await
            .map_err(|_| ())?
            .error_for_status()
            .map_err(|_| ())?
            .json()
            .await
            .map_err(|_| ())?;
        let vectors: Vec<Vec<f32>> =
            serde_json::from_value(response["embeddings"].clone()).map_err(|_| ())?;
        if vectors.len() != texts.len() || vectors.iter().any(|v| v.len() != 384) {
            return Err(());
        }
        Ok(vectors)
    }
}

#[test]
fn query_vectors_are_scoped_by_access_and_workspace() {
    let key = |uid| embedding_key(uid, "query").unwrap();
    assert_eq!(key("span_example"), key("knowledge_example"));
    for uid in [
        "span_ic-example",
        "span_personal",
        "span_mcp_example",
        "knowledge_mcp_example",
    ] {
        assert_ne!(key("span_example"), key(uid))
    }
    assert_ne!(
        key("span_example"),
        embedding_key("span_example", "other").unwrap()
    );
}
