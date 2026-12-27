use super::{
    engine::{Failure, Result},
    google,
};
use axum::{extract::Query, routing::get, Router};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{collections::HashMap, path::PathBuf, time::Duration};
use tokio::{net::TcpListener, sync::mpsc};
use uuid::Uuid;

const SCOPES:&str="https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.readonly";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
#[derive(Deserialize)]
pub struct Client {
    client_id: String,
    client_secret: String,
}
#[derive(Deserialize)]
struct Desktop {
    installed: Client,
}
#[derive(Deserialize)]
struct Grant {
    access_token: String,
    refresh_token: Option<String>,
    scope: Option<String>,
}

fn path() -> Result<PathBuf> {
    std::env::home_dir()
        .map(|p| p.join("Library/Application Support/Workspace-EM/google-calendar.json"))
        .ok_or(Failure::Config)
}
pub fn client() -> Result<Client> {
    let data = std::fs::read(path()?).map_err(|_| Failure::Config)?;
    let c = serde_json::from_slice::<Desktop>(&data)
        .map_err(|_| Failure::Config)?
        .installed;
    if !c.client_id.ends_with(".apps.googleusercontent.com") || c.client_secret.is_empty() {
        return Err(Failure::Config);
    }
    Ok(c)
}
#[derive(Clone, Copy)]
pub enum Access {
    Manual,
    Scheduled,
}
#[cfg(target_os = "macos")]
use super::vault;
#[cfg(not(target_os = "macos"))]
mod vault {
    use super::*;
    pub fn load(_: &str, _: Access) -> Result<String> {
        Err(Failure::Keychain)
    }
    pub fn save(_: &str, _: &str) -> Result<()> {
        Err(Failure::Keychain)
    }
    pub fn delete(_: &str) -> Result<()> {
        Err(Failure::Keychain)
    }
}
pub async fn remove(id: String) -> Result<()> {
    tokio::task::spawn_blocking(move || vault::delete(&id))
        .await
        .map_err(|_| Failure::Keychain)?
}
pub async fn refresh(http: &reqwest::Client, id: String, access: Access) -> Result<String> {
    let c = client()?;
    let token = read_key(id, access).await?;
    let grant: Grant = google::send(http.post(TOKEN).form(&[
        ("grant_type", "refresh_token"),
        ("refresh_token", &token),
        ("client_id", &c.client_id),
        ("client_secret", &c.client_secret),
    ]))
    .await?;
    Ok(grant.access_token)
}

pub async fn read_key(id: String, access: Access) -> Result<String> {
    tokio::task::spawn_blocking(move || vault::load(&id, access))
        .await
        .map_err(|_| Failure::Keychain)?
}
pub async fn save_key(id: String, key: String) -> Result<()> {
    tokio::task::spawn_blocking(move || vault::save(&id, &key))
        .await
        .map_err(|_| Failure::Keychain)?
}
pub struct Login {
    online: bool,
    scopes: &'static str,
    client: Client,
    listener: TcpListener,
    verifier: String,
    redirect: String,
    state: String,
}
fn random() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}
impl Login {
    pub async fn new() -> Result<Self> {
        Self::scoped(SCOPES).await
    }
    pub async fn once(scopes: &'static str) -> Result<Self> {
        let mut login = Self::scoped(scopes).await?;
        login.online = true;
        Ok(login)
    }
    pub async fn scoped(scopes: &'static str) -> Result<Self> {
        let client = client()?;
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|_| Failure::Config)?;
        let redirect = format!(
            "http://{}/",
            listener.local_addr().map_err(|_| Failure::Config)?
        );
        Ok(Self {
            online: false,
            scopes,
            client,
            listener,
            redirect,
            state: random(),
            verifier: random(),
        })
    }
    pub fn url(&self) -> String {
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(self.verifier.as_bytes()));
        let mut url = url::Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
        url.query_pairs_mut().extend_pairs([
            ("client_id", self.client.client_id.as_str()),
            ("response_type", "code"),
            ("scope", self.scopes),
            ("redirect_uri", &self.redirect),
            (
                "access_type",
                if self.online { "online" } else { "offline" },
            ),
            ("prompt", "consent select_account"),
            ("state", &self.state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
        ]);
        url.into()
    }
    pub async fn finish(self, id: String) -> Result<Vec<google::Calendar>> {
        let (access, refresh) = self.exchange().await?;
        let calendars = google::discover(&google::http()?, &access).await?;
        save_key(id, refresh).await?;
        Ok(calendars)
    }
    pub async fn exchange(self) -> Result<(String, String)> {
        let (tx, mut rx) = mpsc::channel(1);
        let expected = self.state;
        let handler = move |Query(params): Query<HashMap<String, String>>| async move {
            let message = if params.get("state") != Some(&expected) {
                "Invalid login attempt."
            } else {
                let code = params.get("code").cloned().filter(|s| !s.is_empty());
                let _ = tx.try_send(code);
                "Return to Workspace to check your Google connection. You can close this tab."
            };
            (
                [
                    ("Cache-Control", "no-store"),
                    ("Referrer-Policy", "no-referrer"),
                    ("Content-Security-Policy", "default-src 'none'"),
                ],
                message,
            )
        };
        let router = Router::new().route("/", get(handler));
        let (stop, signal) = tokio::sync::oneshot::channel();
        let server = tokio::spawn(async move {
            let _ = axum::serve(self.listener, router)
                .with_graceful_shutdown(async {
                    let _ = signal.await;
                })
                .await;
        });
        let result = tokio::time::timeout(Duration::from_secs(300), rx.recv()).await;
        let _ = stop.send(());
        let _ = tokio::time::timeout(Duration::from_secs(1), server).await;
        let code = result.ok().flatten().flatten().ok_or(Failure::Cancelled)?;
        let http = google::http()?;
        let grant: Grant = google::send(http.post(TOKEN).form(&[
            ("client_id", self.client.client_id.as_str()),
            ("client_secret", &self.client.client_secret),
            ("grant_type", "authorization_code"),
            ("redirect_uri", &self.redirect),
            ("code_verifier", &self.verifier),
            ("code", &code),
        ]))
        .await?;
        if grant.scope.is_some_and(|scopes| {
            !self
                .scopes
                .split_whitespace()
                .all(|s| scopes.split_whitespace().any(|v| v == s))
        }) {
            return Err(Failure::Permission);
        }
        let refresh = if self.online {
            String::new()
        } else {
            grant.refresh_token.ok_or(Failure::Auth)?
        };
        Ok((grant.access_token, refresh))
    }
}
