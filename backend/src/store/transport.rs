use super::unavailable;
use crate::model::Outcome;
use reqwest::{
    header::{HeaderMap, HeaderValue},
    redirect::Policy,
    Client,
};
use std::{fs, time::Duration};

#[derive(Clone)]
pub(super) struct ClickHouse(Client);

#[cfg(test)]
impl super::Store {
    // Request validation tests do not need credentials or a database connection.
    pub(crate) fn disconnected(role: super::Role) -> Self {
        Self {
            role,
            client: ClickHouse(Client::new()),
            database: "workspace_test_dispatch".into(),
        }
    }
}

impl ClickHouse {
    pub(super) fn local() -> Outcome<Self> {
        let path = std::env::home_dir()
            .ok_or_else(unavailable)?
            .join("Library/Application Support/Workspace-EM/password");
        let password = fs::read_to_string(path).map_err(|_| unavailable())?;
        let key = password.trim();
        if key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(unavailable());
        }
        let mut secret = HeaderValue::from_str(key).map_err(|_| unavailable())?;
        secret.set_sensitive(true);
        let mut headers = HeaderMap::new();
        headers.insert("x-clickhouse-user", HeaderValue::from_static("default"));
        headers.insert("x-clickhouse-key", secret);
        Client::builder()
            .default_headers(headers)
            .redirect(Policy::none())
            .no_proxy()
            .timeout(Duration::from_secs(12))
            .build()
            .map(Self)
            .map_err(|_| unavailable())
    }

    pub(super) async fn query(&self, sql: &str, body: Vec<u8>) -> Outcome<Vec<u8>> {
        self.query_with_params(sql, body, &[]).await
    }

    pub(super) async fn query_with_params(
        &self,
        sql: &str,
        body: Vec<u8>,
        params: &[(&str, &str)],
    ) -> Outcome<Vec<u8>> {
        let response = self
            .0
            .post("http://127.0.0.1:18123/")
            .query(&[("query", sql), ("wait_end_of_query", "1")])
            .query(params)
            .header(reqwest::header::CONTENT_LENGTH, body.len())
            .body(body)
            .send()
            .await
            .map_err(|_| unavailable())?;
        if !response.status().is_success() {
            return Err(unavailable());
        }
        Ok(response.bytes().await.map_err(|_| unavailable())?.to_vec())
    }
}
