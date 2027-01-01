pub mod ai;
pub mod apps;
pub mod blogs;
mod engine;
mod event_detail;
pub mod github;
mod google;
pub mod grants;
pub mod infra;
mod job;
mod oauth;
pub mod outbound;
#[cfg(test)]
mod tests;
#[cfg(target_os = "macos")]
mod vault;
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
use chrono::Utc;
use engine::{Failure, Stats};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tokio::sync::Mutex;

const SOURCE: &str = "google-calendar";
#[derive(Default, Serialize, Deserialize)]
struct Connection {
    account: String,
    calendars: Vec<google::Calendar>,
    selected: Vec<String>,
    paused: bool,
    blocked: bool,
    next: i64,
    history: Vec<Run>,
}
#[derive(Serialize, Deserialize)]
struct Run {
    at: i64,
    calendar: String,
    stats: Option<Stats>,
    error: Option<String>,
    duration_ms: u128,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    selected: Vec<String>,
    paused: bool,
}

#[derive(Clone)]
pub struct Service {
    store: Store,
    lock: Arc<Mutex<()>>,
    error: Arc<Mutex<Option<&'static str>>>,
}
fn now() -> i64 {
    Utc::now().timestamp()
}
fn issue(f: Failure) -> Problem {
    Problem(422, f.message().into())
}
fn stream(account: &str, calendar: &str) -> String {
    format!("{SOURCE}/{account}/{calendar}")
}
impl Service {
    pub fn start(store: Store) -> Self {
        let s = Self {
            store,
            lock: Arc::default(),
            error: Arc::default(),
        };
        let worker = s.clone();
        if !s.store.isolated() {
            tokio::spawn(async move {
                loop {
                    if let Ok(_guard) = worker.lock.try_lock() {
                        if let Ok((version, mut connection)) = worker.load().await {
                            if !connection.paused
                                && !connection.blocked
                                && !connection.selected.is_empty()
                                && connection.next <= now()
                            {
                                worker
                                    .run(version, &mut connection, oauth::Access::Scheduled)
                                    .await;
                            }
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(20)).await;
                }
            });
        }
        s
    }
    async fn load(&self) -> Outcome<(u64, Connection)> {
        let (v, c, _) = self.store.stream(SOURCE).await?;
        Ok((v, c))
    }
    async fn persist(&self, v: u64, c: &Connection) -> Outcome<()> {
        self.store
            .commit_stream(SOURCE, v, c, &Default::default(), &Default::default())
            .await
    }
    pub async fn status(&self) -> Outcome<Value> {
        let (version, c) = self.load().await?;
        Ok(
            json!({"version":version,"configured":!self.store.isolated()&&oauth::client().is_ok(),
 "connected":!c.account.is_empty(),"calendars":c.calendars,"selected":c.selected,"paused":c.paused,
 "blocked":c.blocked,"busy":self.lock.try_lock().is_err(),"next":c.next,"history":c.history,"error":*self.error.lock().await}),
        )
    }
    pub async fn events(&self) -> Outcome<Value> {
        let (_, c) = self.load().await?;
        let mut data = vec![];
        for id in &c.selected {
            let (_, _, items) = self
                .store
                .stream::<engine::Checkpoint>(&stream(&c.account, id))
                .await?;
            for (key, value) in items {
                let event: google::Event =
                    serde_json::from_str(&value).map_err(|_| issue(Failure::Storage))?;
                let label = c
                    .calendars
                    .iter()
                    .find(|cal| &cal.id == id)
                    .map(|cal| &cal.summary);
                data.push(json!({"calendar":id,"label":label,"contextId":event_detail::context_id(id,&key),"key":key,"event":event}));
            }
        }
        Ok(Value::Array(data))
    }
    pub async fn command(&self, version: u64, action: Action) -> Outcome<Value> {
        let guard = self
            .lock
            .clone()
            .try_lock_owned()
            .map_err(|_| Problem(409, "Calendar sync is busy.".into()))?;
        let (v, mut c) = self.load().await?;
        if v != version {
            return Err(Problem(
                412,
                "Calendar connection changed. Reload and retry.".into(),
            ));
        }
        let connected = !c.account.is_empty();
        if self.store.isolated() {
            return Err(Problem(
                403,
                "Google sign-in is unavailable in test databases.".into(),
            ));
        }
        let service = self.clone();
        *self.error.lock().await = None;
        match action {
            Action::Connect if !connected => {
                let login = oauth::Login::new().await.map_err(issue)?;
                let url = login.url();
                tokio::spawn(async move {
                    let _hold = guard;
                    let id = uuid::Uuid::new_v4().to_string();
                    match login.finish(id.clone()).await {
                        Ok(calendars) => {
                            let state = Connection {
                                account: id,
                                calendars,
                                ..Default::default()
                            };
                            if service.persist(v, &state).await.is_err() {
                                *service.error.lock().await = Some(Failure::Storage.message())
                            }
                        }
                        Err(e) => *service.error.lock().await = Some(e.message()),
                    }
                });
                return Ok(json!({"url":url}));
            }
            Action::Disconnect if connected => {
                // Stop scheduled requests before removing the local refresh credential.
                c.paused = true;
                self.persist(v, &c).await?;
                oauth::remove(c.account).await.map_err(issue)?;
                self.persist(v + 1, &Connection::default()).await?;
            }
            Action::Configure(selection) if connected => {
                if selection.selected.len() > 12
                    || selection.selected.iter().enumerate().any(|(i, id)| {
                        selection.selected[..i].contains(id)
                            || !c.calendars.iter().any(|cal| cal.id == *id)
                    })
                {
                    return Err(Problem::invalid(
                        "Choose up to 12 distinct calendars from this account.",
                    ));
                }
                c.selected = selection.selected;
                c.paused = selection.paused;
                c.next = 0;
                self.persist(v, &c).await?;
                if !c.paused && !c.blocked && !c.selected.is_empty() {
                    tokio::spawn(async move {
                        let _hold = guard;
                        service.run(v + 1, &mut c, oauth::Access::Manual).await;
                    });
                }
            }
            Action::Run if connected && !c.selected.is_empty() && !c.blocked => {
                if c.next > now() + 300 {
                    return Err(Problem(429, "Wait for the Google retry window.".into()));
                }
                tokio::spawn(async move {
                    let _hold = guard;
                    service.run(v, &mut c, oauth::Access::Manual).await;
                });
            }
            _ => {
                return Err(Problem(
                    409,
                    "Check the Google connection and calendar selection.".into(),
                ))
            }
        }
        Ok(json!({"accepted":true}))
    }
    async fn run(&self, v: u64, c: &mut Connection, access: oauth::Access) {
        *self.error.lock().await = None;
        let now = Utc::now();
        let mut delay = 300;
        let http = google::http();
        let token = match &http {
            Ok(client) => oauth::refresh(client, c.account.clone(), access).await,
            Err(e) => Err(*e),
        };
        for id in &c.selected {
            let started = std::time::Instant::now();
            let result = match (&http, &token) {
                (Ok(client), Ok(access)) => {
                    let feed = google::Feed {
                        client,
                        access,
                        id,
                        now,
                    };
                    engine::sync(&self.store, &stream(&c.account, id), &feed, now.timestamp()).await
                }
                (_, Err(f)) | (Err(f), _) => Err(*f),
            };
            let failure = result.as_ref().err().copied();
            c.history.insert(
                0,
                Run {
                    at: now.timestamp(),
                    calendar: id.clone(),
                    stats: result.ok(),
                    error: failure.map(|e| e.message().into()),
                    duration_ms: started.elapsed().as_millis(),
                },
            );
            c.history.truncate(30);
            if let Some(e) = failure {
                *self.error.lock().await = Some(e.message());
                if e == Failure::Auth {
                    c.blocked = true;
                    break;
                }
                if let Failure::Retry(seconds) = e {
                    delay = delay.max(seconds.min(86400) as i64);
                    if seconds > 0 {
                        break;
                    }
                }
                if token.is_err() {
                    break;
                }
            }
        }
        c.next = Utc::now().timestamp() + delay;
        if self.persist(v, c).await.is_err() {
            *self.error.lock().await = Some(Failure::Storage.message())
        }
    }
}
pub enum Action {
    Connect,
    Disconnect,
    Configure(Selection),
    Run,
}
