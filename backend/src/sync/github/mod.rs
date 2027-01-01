mod engineering;
mod flow;
mod history;
mod personal;
pub(super) mod provider;
#[cfg(test)]
mod tests;

use super::now;
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
use provider::Sample;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tokio::sync::Mutex;

const STREAM: &str = "github/pull-requests";
const INTERVAL: i64 = 900;

#[derive(Clone, Serialize, Deserialize, Default)]
struct Account {
    id: String,
    login: String,
}
#[derive(Serialize)]
struct Discovery {
    viewer: Account,
    repos: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Selection {
    repos: Vec<String>,
    requests: bool,
    first_review: bool,
    merge_time: bool,
    delivery: bool,
    insights: bool,
    #[serde(default)]
    people: bool,
    #[serde(default)]
    flow: bool,
    #[serde(default)]
    personal: bool,
    #[serde(default)]
    engineering: bool,
}
impl Selection {
    fn validate(&self) -> Outcome<()> {
        if self.engineering && !self.flow {
            return Err(Problem::invalid(
                "Enable Flow intelligence for CI and review activity.",
            ));
        }
        if self.flow && !self.insights {
            return Err(Problem::invalid("Enable Insights for Flow intelligence."));
        }
        if !self.personal
            && !self.people
            && !self.flow
            && ((!self.requests && !self.first_review && !self.merge_time)
                || (!self.delivery && !self.insights))
        {
            return Err(Problem::invalid(
                "Choose data and at least one destination.",
            ));
        }
        let mut seen = std::collections::HashSet::new();
        if self.repos.is_empty() || self.repos.len() > 10 {
            return Err(Problem::invalid("Choose 1 to 10 repositories."));
        }
        for name in &self.repos {
            if !name.split_once('/').is_some_and(|(owner, repo)| {
                !owner.is_empty()
                    && owner.len() <= 39
                    && !owner.starts_with('-')
                    && !owner.ends_with('-')
                    && owner
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
                    && !matches!(repo, "" | "." | "..")
                    && repo.len() <= 100
                    && repo
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
            }) || !seen.insert(name.to_ascii_lowercase())
            {
                return Err(Problem::invalid(
                    "Enter each repository once, as owner/repository.",
                ));
            }
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Default)]
struct Connection {
    viewer: Account,
    selection: Option<Selection>,
    paused: bool,
    synced: i64,
    next: i64,
    samples: Vec<Sample>,
    error: Option<String>,
}
#[derive(Default)]
struct Session {
    discovery: Option<Discovery>,
    error: Option<&'static str>,
    activity: Option<&'static str>,
}
#[derive(Clone)]
pub struct Service {
    store: Store,
    lock: Arc<Mutex<()>>,
    session: Arc<Mutex<Session>>,
}
#[derive(Clone)]
pub struct Source {
    pub slug: String,
    pub role: crate::store::Role,
    viewer: String,
}

impl Source {
    #[cfg(test)]
    pub(crate) fn fixture(slug: &str, role: crate::store::Role) -> Self {
        Self {
            slug: slug.into(),
            role,
            viewer: "fixture".into(),
        }
    }

    pub async fn authenticate(
        &self,
        git: &mut tokio::process::Command,
    ) -> Result<(), &'static str> {
        provider::verify(self.role, &self.viewer).await?;
        provider::profile(self.role, git)?;
        // Git starts with an empty environment. Pass only the CLI's profile settings.
        if self.role == crate::store::Role::Manager {
            for name in ["GH_CONFIG_DIR", "XDG_CONFIG_HOME"] {
                if let Some(value) = std::env::var_os(name) {
                    git.env(name, value);
                }
            }
        }
        Ok(())
    }
}

pub enum Action {
    Discover,
    Save(Selection, String),
    Run,
    Pause(bool),
    Disconnect,
}
impl Service {
    pub fn start(store: Store) -> Self {
        let service = Self {
            store,
            lock: Arc::default(),
            session: Arc::default(),
        };
        if !service.store.isolated() {
            let worker = service.clone();
            tokio::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(60)).await;
                    if let Ok(_guard) = worker.lock.try_lock() {
                        if let Ok((version, c)) = worker.load().await {
                            if c.selection.is_some() && !c.paused && c.next <= now() {
                                worker.session.lock().await.activity = Some("sync");
                                worker.refresh(version, c, None).await;
                            }
                        }
                    }
                }
            });
        }
        service
    }
    async fn load(&self) -> Outcome<(u64, Connection)> {
        let (version, c, _) = self.store.stream(STREAM).await?;
        Ok((version, c))
    }
    async fn save(&self, version: u64, c: &Connection) -> Outcome<()> {
        self.store
            .commit_stream(STREAM, version, c, &Default::default(), &Default::default())
            .await
    }
    pub async fn sources(&self) -> Outcome<Vec<Source>> {
        let Some((_, connection)) = self
            .store
            .stream_value::<(u64, Connection)>(STREAM, "")
            .await?
        else {
            return Ok(vec![]);
        };
        Ok(connection.sources(self.store.role))
    }

    pub async fn read(&self, path: &str) -> Outcome<Value> {
        // A finished background job must not expose its old snapshot as idle.
        let guard = self.lock.try_lock();
        let (version, c) = self.load().await?;
        let session = self.session.lock().await;
        if path == "/pull-requests" {
            return Ok(
                json!({"selection":c.selection,"samples":c.samples,"synced":c.synced,"paused":c.paused,"error":c.error}),
            );
        }
        Ok(
            json!({"version":version,"connected":c.selection.is_some(),"account":c.viewer.login,"accountId":c.viewer.id,
            "selection":c.selection,"paused":c.paused,"synced":c.synced,"next":c.next,
            "busy":guard.is_err(),"activity":session.activity,"error":session.error.map(String::from).or(c.error),
            "discovery":session.discovery,"samples":c.samples.iter().map(|s|json!({"repo":s.repo,
                "open":s.open,"merged":s.merged,"waiting":s.waiting.len()})).collect::<Vec<_>>()}),
        )
    }
    async fn discover(&self, expected: &str) -> Result<Discovery, &'static str> {
        #[cfg(test)]
        if self.store.isolated() {
            return Ok(Discovery {
                viewer: Account {
                    id: "example".into(),
                    login: "tester".into(),
                },
                repos: vec!["demo/tools".into()],
            });
        }
        provider::discover(self.store.role, expected).await
    }
    async fn fetch(&self, id: &str, s: &Selection) -> Result<Vec<Sample>, &'static str> {
        #[cfg(test)]
        if self.store.isolated() {
            if s.repos[0] == "demo/missing" {
                return Err("Repository unavailable.");
            }
            return Ok(vec![Sample {
                repo: s.repos[0].clone(),
                merged: 1,
                ..Default::default()
            }]);
        }
        provider::fetch(self.store.role, id, s).await
    }
    async fn refresh(
        &self,
        version: u64,
        mut old: Connection,
        changes: Option<(Account, Selection)>,
    ) {
        let updating = changes.is_some();
        let (viewer, selection) =
            changes.unwrap_or_else(|| (old.viewer.clone(), old.selection.clone().unwrap()));
        let mut failure = None;
        match self.fetch(&viewer.id, &selection).await {
            Ok(mut samples) => {
                if selection.flow {
                    flow::retain(&mut samples, &mut old.samples, now());
                }
                if selection.people {
                    history::retain(&mut samples, old.samples, now());
                }
                old.viewer = viewer;
                old.selection = Some(selection);
                old.samples = samples;
                old.synced = now();
                old.error = None;
            }
            Err(message) => {
                failure = Some(message);
                if !updating {
                    old.error = Some(message.to_string())
                }
            }
        }
        if !updating || failure.is_none() {
            old.next = now() + INTERVAL;
            if self.save(version, &old).await.is_err() {
                failure = Some("Could not save GitHub sync. Retry.")
            }
        }
        let mut session = self.session.lock().await;
        session.activity = None;
        session.error = failure;
    }
    pub async fn command(&self, version: u64, action: Action) -> Outcome<()> {
        let guard = self
            .lock
            .clone()
            .try_lock_owned()
            .map_err(|_| Problem(409, "GitHub sync is busy.".into()))?;
        let (v, mut old) = self.load().await?;
        if version != v {
            return Err(Problem(
                412,
                "GitHub settings changed. Refresh and retry.".into(),
            ));
        }
        #[cfg(not(test))]
        if self.store.isolated() {
            return Err(Problem(
                403,
                "GitHub is disabled in test workspaces.".into(),
            ));
        }
        let connected = old.selection.is_some();
        let service = self.clone();
        let mut session = self.session.lock().await;
        session.error = None;
        let changes = match action {
            Action::Discover => {
                session.activity = Some("discover");
                tokio::spawn(async move {
                    let _hold = guard;
                    let result = service.discover(&old.viewer.id).await;
                    let mut session = service.session.lock().await;
                    session.activity = None;
                    match result {
                        Ok(d) => session.discovery = Some(d),
                        Err(message) => session.error = Some(message),
                    }
                });
                return Ok(());
            }
            Action::Save(settings, account) => {
                settings.validate()?;
                if (settings.personal || settings.engineering)
                    && self.store.role != crate::store::Role::Contributor
                {
                    return Err(Problem::invalid(
                        "Personal pull requests require the IC workspace.",
                    ));
                }
                let viewer = session
                    .discovery
                    .as_ref()
                    .map(|d| d.viewer.clone())
                    .unwrap_or_else(|| old.viewer.clone());
                if account.is_empty()
                    || viewer.id != account
                    || (connected && old.viewer.id != account)
                {
                    return Err(Problem(412, "Verify your GitHub account again.".into()));
                }
                Some((viewer, settings))
            }
            Action::Run if connected => None,
            Action::Pause(paused) if connected => {
                old.paused = paused;
                if !paused {
                    old.next = now()
                }
                return self.save(v, &old).await;
            }
            Action::Disconnect if connected => {
                self.save(v, &Connection::default()).await?;
                *session = Session::default();
                return Ok(());
            }
            _ => return Err(Problem(409, "Connect GitHub first.".into())),
        };
        session.activity = Some("sync");
        tokio::spawn(async move {
            let _hold = guard;
            service.refresh(v, old, changes).await;
        });
        Ok(())
    }
}

impl Connection {
    fn sources(self, role: crate::store::Role) -> Vec<Source> {
        let Some(selection) = self.selection else {
            return vec![];
        };
        if self.paused || self.viewer.id.is_empty() || selection.validate().is_err() {
            return vec![];
        }
        selection
            .repos
            .into_iter()
            .map(|slug| Source {
                slug: slug.to_ascii_lowercase(),
                role,
                viewer: self.viewer.id.clone(),
            })
            .collect()
    }
}
