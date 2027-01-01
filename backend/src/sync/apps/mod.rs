mod engineering;
pub(super) mod gmail;
pub(super) mod model;
mod operations;
mod planning;
pub(super) mod providers;
pub(super) mod slack;
mod workspace;
use super::{google, job::Job, now, oauth};
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
pub use model::Setup;
use model::{App, Options, Snapshot, APPS};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tokio::sync::Mutex;

#[cfg(test)]
pub(crate) fn page_fixture(id: &str) -> Value {
    let (options, link) = match id {
        "notion" => (
            json!({
                "fields":[true,true,true],"targets":["Documents"],"notionPageText":true,
                "site":"","email":"","project":""
            }),
            "https://www.notion.so/Plan-12345678123442348234123456789abc",
        ),
        "confluence" => (
            json!({
                "fields":[true,true,true],"targets":["Documents"],
                "site":"https://demo.atlassian.net","email":"demo@example.org","project":"42"
            }),
            "https://demo.atlassian.net/wiki/pages/viewpage.action?pageId=7",
        ),
        _ => unreachable!(),
    };
    json!({
        "key":"background-fixture","paused":false,"options":options,
        "synced":1,"next":0,"error":null,
        "rows":[{"title":"Delivery spec","detail":"2026-12-15","url":link,
                 "body":"  Payment migration depends on Ledger.\n"}]
    })
}

pub enum Action {
    Save(Setup),
    Pause(bool),
    Run,
    Disconnect,
}

#[derive(Clone)]
struct Channel {
    app: App,
    store: Store,
    job: Arc<Mutex<()>>,
    error: Arc<Mutex<Option<&'static str>>>,
}
#[derive(Clone)]
pub struct Service(Arc<HashMap<&'static str, Channel>>);
impl Service {
    fn channels(store: &Store) -> Self {
        let all = APPS
            .into_iter()
            .map(|app| {
                (
                    app.id,
                    Channel {
                        app,
                        store: store.clone(),
                        job: Arc::default(),
                        error: Arc::default(),
                    },
                )
            })
            .collect();
        Self(Arc::new(all))
    }
    pub fn start(store: Store) -> Self {
        let service = Self::channels(&store);
        if !store.isolated() {
            let worker = service.clone();
            tokio::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(60)).await;
                    for channel in worker.0.values() {
                        let Ok(guard) = channel.acquire() else {
                            continue;
                        };
                        let Ok((version, snapshot)) = channel.load().await else {
                            continue;
                        };
                        if snapshot.options.is_some() && !snapshot.paused && snapshot.next <= now()
                        {
                            channel.spawn(
                                guard,
                                version,
                                snapshot,
                                None,
                                None,
                                oauth::Access::Scheduled,
                            )
                        }
                    }
                }
            });
        }
        service
    }
    pub(super) async fn refresh_knowledge(
        store: &Store,
        id: &str,
        at: i64,
        allowed: impl AsyncFnOnce() -> Outcome<bool>,
    ) -> Outcome<()> {
        if !matches!(id, "slack" | "googlemeet" | "notion" | "confluence") {
            return Err(Problem::invalid("Unknown knowledge provider."));
        }
        let channels = Self::channels(store);
        let channel = &channels.0[id];
        let _guard = channel.acquire()?;
        let (version, snapshot) = channel.load().await?;
        if !allowed().await? || snapshot.paused || snapshot.options.is_none() || snapshot.next > at
        {
            return Ok(());
        }
        channel
            .refresh(version, snapshot, None, None, oauth::Access::Scheduled)
            .await
            .map_err(|e| Problem(503, e.into()))
    }
    pub async fn read(&self, destination: Option<&str>) -> Outcome<Value> {
        let mut tasks = tokio::task::JoinSet::new();
        for channel in self.0.values() {
            if destination.is_some_and(|d| !channel.app.destinations.contains(&d)) {
                continue;
            }
            let c = channel.clone();
            let target = destination.map(String::from);
            tasks.spawn(async move {
                // A reader never blocks a new sync or another reader.
                let running = c.job.try_lock().is_err();
                let (version, s) = c.load().await?;
                let error = c.error.lock().await.map(String::from).or(s.error);
                let value = if let Some(target) = target {
                    let Some(options) = s.options.filter(|o| o.targets.contains(&target)) else {
                        return Ok(None);
                    };
                    json!({
                        "rows":s.rows, "synced":s.synced, "paused":s.paused, "error":error,
                        "followUp":target=="My tasks" && (c.app.id=="gmail" || c.app.id=="slack" && options.fields[2])
                    })
                } else {
                    json!({
                        "version":version, "connected":s.options.is_some(), "options":s.options,
                        "synced":s.synced, "paused":s.paused, "count":s.rows.len(),"historyCount":s.history.as_ref().map(slack::History::count), "error":error,
                        "busy":running || c.job.try_lock().is_err(),
                        "configured":c.app.scope.is_none() || oauth::client().is_ok()
                    })
                };
                Ok::<_, Problem>(Some((c.app.id, value)))
            });
        }
        let mut out = json!({});
        while let Some(result) = tasks.join_next().await {
            if let Some((id, value)) =
                result.map_err(|_| Problem(503, "Connection status unavailable.".into()))??
            {
                out[id] = value;
            }
        }
        Ok(out)
    }
    pub fn supports(&self, id: &str) -> bool {
        self.0.contains_key(id)
    }
    pub async fn command(&self, id: &str, version: u64, action: Action) -> Outcome<Value> {
        let c = self.0.get(id).ok_or(Problem(404, "Unknown app.".into()))?;
        #[cfg(not(test))]
        if c.store.isolated() {
            return Err(Problem(
                403,
                "Connections require your personal workspace.".into(),
            ));
        }
        let guard = c.acquire()?;
        let (v, mut s) = c.load().await?;
        if v != version {
            return Err(Problem(
                412,
                "Connection changed. Refresh and retry.".into(),
            ));
        }
        let connected = s.options.is_some();
        let mut result = json!({});
        *c.error.lock().await = None;
        match action {
            Action::Pause(paused) if connected => {
                s.paused = paused;
                if !paused {
                    s.next = now()
                }
                c.save(v, &s).await?;
            }
            Action::Disconnect if connected => {
                let c = c.clone();
                tokio::spawn(async move {
                    let _guard = guard;
                    let error = c.disconnect(v, s).await.err();
                    *c.error.lock().await = error;
                });
            }
            Action::Save(setup) => {
                setup.validate(c.app, s.options.as_ref())?;
                let mut login = None;
                if let Some(scope) = c.app.scope.filter(|_| !connected && !c.store.isolated()) {
                    let auth = oauth::Login::scoped(scope)
                        .await
                        .map_err(|_| Problem::invalid("Check the Google Desktop OAuth client."))?;
                    result = json!({"url":auth.url()});
                    login = Some(auth);
                }
                c.spawn(guard, v, s, Some(setup), login, oauth::Access::Manual);
            }
            Action::Run if connected => c.spawn(guard, v, s, None, None, oauth::Access::Manual),
            _ => return Err(Problem(409, "Connect this app first.".into())),
        }
        Ok(result)
    }
}
const STORAGE: &str = "Could not save the snapshot. Check ClickHouse.";
const KEYCHAIN: &str = "Keychain access is needed. Choose Sync now to retry.";
impl Channel {
    fn acquire(&self) -> Outcome<Job> {
        Job::acquire(&self.store, self.app.id, &self.job, || {
            Problem(409, "This app is busy.".into())
        })
    }
    fn stream(&self) -> String {
        format!("apps/{}", self.app.id)
    }
    async fn load(&self) -> Outcome<(u64, Snapshot)> {
        let (v, s, _) = self.store.stream(&self.stream()).await?;
        Ok((v, s))
    }
    async fn save(&self, v: u64, s: &Snapshot) -> Outcome<()> {
        self.store
            .commit_stream(
                &self.stream(),
                v,
                s,
                &Default::default(),
                &Default::default(),
            )
            .await
    }
    async fn disconnect(&self, v: u64, mut s: Snapshot) -> providers::Result<()> {
        s.paused = true;
        self.save(v, &s).await.map_err(|_| STORAGE)?;
        if !self.store.isolated() {
            oauth::remove(s.key).await.map_err(|_| KEYCHAIN)?
        }
        self.save(v + 1, &Snapshot::default())
            .await
            .map_err(|_| STORAGE)
    }
    fn spawn(
        &self,
        guard: Job,
        v: u64,
        s: Snapshot,
        setup: Option<Setup>,
        login: Option<oauth::Login>,
        access: oauth::Access,
    ) {
        let c = self.clone();
        tokio::spawn(async move {
            let _hold = guard;
            let failure = c.refresh(v, s, setup, login, access).await.err();
            *c.error.lock().await = failure;
        });
    }
    async fn read_provider(
        &self,
        options: &mut Options,
        snapshot: &Snapshot,
        token: String,
        login: Option<oauth::Login>,
        access: oauth::Access,
    ) -> providers::Result<(Vec<model::Row>, Option<String>, Option<slack::History>)> {
        let old_key = snapshot.key.as_str();
        #[cfg(test)]
        if self.store.isolated() {
            if token == "bad" || (self.app.id == "datadog" && token.contains("bad")) {
                return Err(providers::AUTH);
            }
            let mut row = model::row("Sample", vec![], "https://example.org");
            if old_key == "background-fixture" {
                if matches!(self.app.id, "notion" | "confluence") {
                    row.url = page_fixture(self.app.id)["rows"][0]["url"]
                        .as_str()
                        .unwrap()
                        .into();
                }
                row.detail = self.app.id.into();
                row.body = "Payment migration depends on Ledger.".into();
            }
            if options.slack_history.is_some() {
                return Ok((vec![], None, Some(slack::fixture().await?)));
            }
            return Ok((vec![row], None, None));
        }
        let http = google::http().map_err(|_| "HTTP client unavailable.")?;
        let (access, secret) = if let Some(login) = login {
            let (access, key) = login.exchange().await.map_err(|_| {
                "Google authorization failed or timed out. Check the requested permissions."
            })?;
            (access, Some(key))
        } else if self.app.scope.is_some() {
            (
                oauth::refresh(&http, old_key.to_owned(), access)
                    .await
                    .map_err(|failure| match failure {
                        super::engine::Failure::Keychain => KEYCHAIN,
                        _ => "Google authorization failed. Check Keychain or reconnect.",
                    })?,
                None,
            )
        } else if token.is_empty() {
            (
                oauth::read_key(old_key.to_owned(), access)
                    .await
                    .map_err(|_| KEYCHAIN)?,
                None,
            )
        } else {
            (token.clone(), Some(token))
        };
        let (rows, history) = tokio::time::timeout(Duration::from_secs(75), async {
            let history = if let Some(selection) = &options.slack_history {
                let previous = if secret.is_none()
                    && snapshot
                        .options
                        .as_ref()
                        .and_then(|o| o.slack_history.as_ref())
                        == Some(selection)
                {
                    snapshot.history.clone().unwrap_or_default()
                } else {
                    slack::History::default()
                };
                Some(slack::fetch(&http, &access, selection, previous).await?)
            } else {
                None
            };
            let rows = if history.is_some() && !options.fields[0] {
                vec![]
            } else {
                providers::fetch(self.app.id, &http, &access, options).await?
            };
            Ok::<_, &'static str>((rows, history))
        })
        .await
        .map_err(|_| "The provider timed out. Try again.")??;
        Ok((rows, secret, history))
    }
    async fn refresh(
        &self,
        v: u64,
        mut s: Snapshot,
        setup: Option<Setup>,
        login: Option<oauth::Login>,
        access: oauth::Access,
    ) -> providers::Result<()> {
        let updating = setup.is_some();
        let (mut options, token) = match setup {
            Some(setup) => {
                let token = if self.app.id == "datadog" && !setup.api_key.is_empty() {
                    serde_json::to_string(&(setup.api_key, setup.application_key))
                        .map_err(|_| providers::INVALID)?
                } else {
                    setup.token
                };
                (setup.options, token)
            }
            None => (s.options.clone().ok_or("Connect first.")?, String::new()),
        };
        let (rows, secret, history) = match self
            .read_provider(&mut options, &s, token, login, access)
            .await
        {
            Ok(r) => r,
            Err(message) => {
                // A failed settings change must not keep sharing the previous page scope.
                let suspend = updating
                    && s.options
                        .as_ref()
                        .is_some_and(|o| o.page_evidence(self.app.id));
                if !updating || suspend {
                    s.paused |= suspend;
                    s.next = now() + 900;
                    if message == slack::ACCESS || message == providers::AUTH {
                        s.history = None;
                    }
                    s.error = Some(message.into());
                    self.save(v, &s).await.map_err(|_| STORAGE)?;
                }
                return Err(message);
            }
        };
        let mut old = None;
        if let Some(secret) = secret {
            let id = format!("{}-{}", self.app.id, uuid::Uuid::new_v4());
            oauth::save_key(id.clone(), secret)
                .await
                .map_err(|_| KEYCHAIN)?;
            old = Some(std::mem::replace(&mut s.key, id));
        }
        s.options = Some(options);
        s.rows = rows;
        s.history = history;
        s.synced = now();
        s.next = s.synced + 900;
        s.error = None;
        if self.save(v, &s).await.is_err() {
            if old.is_some() {
                let _ = oauth::remove(s.key).await;
            }
            return Err(STORAGE);
        }
        if let Some(key) = old.filter(|key| !key.is_empty()) {
            oauth::remove(key).await.map_err(|_| {
                "Sync succeeded but the previous credential could not be removed from Keychain."
            })?
        }
        Ok(())
    }
}
