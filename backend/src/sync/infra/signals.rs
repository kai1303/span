// Optional readers share the same service map and isolation boundary in both setup modes.
use super::*;
use crate::model::{Outcome, Problem};
use reqwest::{Client, Url};
use serde::Serialize;

#[derive(Default, Clone, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Sources {
    logs: Option<Reader>,
    traces: Option<Reader>,
    ingress: bool,
    gateway: bool,
    aws: Option<aws::Settings>,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Reader {
    pub provider: String,
    pub url: String,
    pub entry_service: Option<String>,
}
impl Reader {
    fn valid(&self, env: &str, local_port: u16) -> bool {
        let Ok(url) = Url::parse(&self.url) else {
            return false;
        };
        let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"))
            && url.port() == Some(local_port);
        let approved =
            url.scheme() == "https" && std::env::var(env).as_deref() == Ok(self.url.as_str());
        self.url.len() <= 512
            && !self.url.chars().any(char::is_whitespace)
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && matches!(url.scheme(), "http" | "https")
            && (local || approved)
    }
    pub fn get(&self, path: &str) -> Option<reqwest::RequestBuilder> {
        let http = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(5))
            .build()
            .ok()?;
        Some(
            http.get(format!("{}{path}", self.url.trim_end_matches('/')))
                .header("Accept", "application/json"),
        )
    }
}
impl Sources {
    pub fn endpoints(&self) -> impl Iterator<Item = &str> {
        self.logs
            .iter()
            .chain(self.traces.iter())
            .map(|s| s.url.as_str())
    }
    pub fn unmapped_aws(&self, c: &Config) -> bool {
        self.aws.as_ref().is_some_and(|a| a.unmapped(c))
    }
    pub fn validate(&self) -> Outcome<()> {
        if let Some(l) = &self.logs {
            if l.entry_service.is_some()
                || !match l.provider.as_str() {
                    "Loki" => l.valid("SPAN_LOGS_URL", 3100),
                    "VictoriaLogs" => l.valid("SPAN_LOGS_URL", 9428),
                    _ => false,
                }
            {
                return Err(Problem::invalid("Use a local VictoriaLogs (9428) or Loki (3100) URL, or the exact HTTPS SPAN_LOGS_URL. Omit credentials and queries."));
            }
        }
        if let Some(t) = &self.traces {
            if !match t.provider.as_str() {
                "Tempo" => t.valid("SPAN_TRACES_URL", 3200) && t.entry_service.is_none(),
                "Jaeger" => {
                    t.valid("SPAN_TRACES_URL", 16686)
                        && t.entry_service.as_deref().is_some_and(valid_name)
                }
                _ => false,
            } {
                return Err(Problem::invalid("Use local Tempo (3200), Jaeger (16686) with an entry service, or the exact HTTPS SPAN_TRACES_URL. Omit credentials and queries."));
            }
        }
        if let Some(a) = &self.aws {
            a.validate()?;
        }
        Ok(())
    }
}
pub async fn body(request: reqwest::RequestBuilder) -> Option<Vec<u8>> {
    let mut resp = request.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = resp.chunk().await.ok()? {
        if bytes.len() + chunk.len() > 2_000_000 {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    Some(bytes)
}
pub async fn json_body(request: reqwest::RequestBuilder) -> Option<Value> {
    serde_json::from_slice(&body(request).await?).ok()
}
pub type Rows = Option<Vec<Value>>;
type ResultSet = (&'static str, Rows);
async fn bounded(name: &'static str, future: impl std::future::Future<Output = Rows>) -> ResultSet {
    (
        name,
        timeout(Duration::from_secs(12), future)
            .await
            .ok()
            .flatten(),
    )
}
pub async fn read(c: &Config, at: i64) -> Vec<ResultSet> {
    let s = &c.investigation;
    let (logs, traces, ingress, gateway, aws) = tokio::join!(
        async {
            let r = s.logs.as_ref()?;
            Some(
                bounded(
                    if r.provider == "Loki" {
                        "Loki"
                    } else {
                        "VictoriaLogs"
                    },
                    logs::read(c, r),
                )
                .await,
            )
        },
        async {
            let r = s.traces.as_ref()?;
            Some(
                bounded(
                    if r.provider == "Tempo" {
                        "Tempo"
                    } else {
                        "Jaeger"
                    },
                    traces::read(c, r, at),
                )
                .await,
            )
        },
        async {
            if s.ingress {
                Some(bounded("Ingress", routes::ingress(c)).await)
            } else {
                None
            }
        },
        async {
            if s.gateway {
                Some(bounded("Gateway API", routes::gateway(c)).await)
            } else {
                None
            }
        },
        async {
            let a = s.aws.as_ref()?;
            Some(bounded("AWS", a.read(c)).await)
        }
    );
    [logs, traces, ingress, gateway, aws]
        .into_iter()
        .flatten()
        .collect()
}
