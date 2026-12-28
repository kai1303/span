use super::{
    ledger, matching, mcp, now, persist,
    schedule::{meeting_key, Config, Frequency, Job, Report, Rule},
    sources, Ledger, Plan, Service, STORAGE,
};
use crate::sync::job::Job as SyncJob;
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
use serde_json::{json, Value};
use std::time::Duration;

pub enum Action {
    Create(Config),
    Replace(String, Config),
    Delete(String),
    Run(String),
}

impl Service {
    pub fn scheduled(store: Store) -> Self {
        let service = Self::default();
        if !store.isolated() {
            let worker = service.clone();
            tokio::spawn(async move {
                loop {
                    let _ = worker.tick(&store, now()).await;
                    tokio::time::sleep(Duration::from_secs(25)).await;
                }
            });
        }
        service
    }

    pub async fn automations(&self, store: &Store) -> Outcome<Value> {
        let active = self.active.lock().await.clone();
        let stage = self.status.lock().await.0;
        let ((version, l), all) = tokio::try_join!(ledger(store), async {
            sources::available(store)
                .await
                .map_err(|_| Problem(503, STORAGE.into()))
        })?;
        let available = sources::APPS
            .iter()
            .filter_map(|id| all.get(*id).map(|a| &a.source))
            .collect::<Vec<_>>();
        let mut rules = json!(l.rules);
        for r in rules.as_array_mut().unwrap() {
            r.as_object_mut().unwrap().remove("meetings");
        }
        Ok(
            json!({"rules":rules,"version":version,"active":active,"stage":stage,"available":available,"pending":l.pending.len(),"offset":chrono::Local::now().format("%:z").to_string()}),
        )
    }

    pub async fn change(&self, store: &Store, version: u64, action: Action) -> Outcome<Value> {
        let guard = self.acquire(store)?;
        let (v, mut l) = ledger(store).await?;
        if v != version {
            return Err(Problem(
                412,
                "Automations or review changed. Refresh and retry.".into(),
            ));
        }
        let at = now();
        let index = |id: &str| {
            l.rules
                .iter()
                .position(|r| r.id == id)
                .ok_or(Problem(404, "Automation not found.".into()))
        };
        let id = match action {
            Action::Create(config) => {
                if l.rules.len() >= 16 {
                    return Err(Problem::invalid("Keep up to 16 automations."));
                }
                validate(store, &config).await?;
                let id = uuid::Uuid::new_v4().to_string();
                l.rules.push(Rule {
                    id: id.clone(),
                    next: config.next(at),
                    config,
                    last: None,
                    meetings: vec![],
                });
                id
            }
            Action::Replace(id, config) => {
                let i = index(&id)?;
                let mut paused = l.rules[i].config.clone();
                paused.enabled = false;
                // Allow pausing even after credentials are revoked.
                if paused != config {
                    validate(store, &config).await?;
                }
                let rule = &mut l.rules[i];
                rule.next = config.next(at);
                if rule.config.sources != config.sources
                    || rule.config.frequency != config.frequency
                {
                    rule.meetings.clear();
                }
                rule.config = config;
                id
            }
            Action::Delete(id) => {
                let i = index(&id)?;
                l.rules.remove(i);
                id
            }
            Action::Run(id) => {
                let i = index(&id)?;
                let cfg = &l.rules[i].config;
                validate(store, cfg).await?;
                if !cfg.briefing && l.pending.len() > 92 {
                    return Err(Problem(409, "Review outstanding suggestions first.".into()));
                }
                self.launch(store, guard, v, l, i, at, None, false).await?;
                return Ok(json!({"id":id}));
            }
        };
        persist(store, v, &l).await?;
        Ok(json!({"id":id}))
    }

    pub(crate) async fn tick(&self, store: &Store, at: i64) -> Outcome<()> {
        let Ok(guard) = self.acquire(store) else {
            return Ok(());
        };
        let (v, mut l) = ledger(store).await?;
        if l.knowledge.due(at) {
            return self.launch_knowledge(store, guard, v, l).await;
        }
        let mut candidates = (0..l.rules.len())
            .filter(|&i| {
                let r = &l.rules[i];
                r.config.enabled
                    && (r.config.frequency == Frequency::Meeting || r.next.is_some_and(|t| t <= at))
            })
            .collect::<Vec<_>>();
        candidates.sort_by_key(|&i| l.rules[i].last.as_ref().map(|r| r.at));
        for i in candidates {
            let rule = &mut l.rules[i];
            let check = async {
                validate(store, &rule.config).await?;
                if l.pending.len() > 92 && !rule.config.briefing {
                    return Err(Problem(
                        409,
                        "Review outstanding suggestions before resuming.".into(),
                    ));
                }
                if rule.config.frequency == Frequency::Meeting {
                    return due_meetings(store, rule, at).await.map(Some);
                }
                Ok(None)
            }
            .await;
            match check {
                Ok(Some(keys)) if keys.is_empty() => continue,
                Ok(keys) => return self.launch(store, guard, v, l, i, at, keys, true).await,
                Err(Problem(503, _)) => return Err(Problem(503, STORAGE.into())),
                Err(Problem(_, message)) => {
                    rule.config.enabled = false;
                    rule.next = None;
                    rule.last = Some(Report::failed(at, &message));
                    return persist(store, v, &l).await;
                }
            }
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn launch(
        &self,
        store: &Store,
        guard: SyncJob,
        v: u64,
        mut l: Ledger,
        i: usize,
        at: i64,
        events: Option<Vec<String>>,
        scheduled: bool,
    ) -> Outcome<()> {
        #[cfg(not(test))]
        if store.isolated() {
            return Err(Problem(
                403,
                "Automations require a personal workspace.".into(),
            ));
        }
        let rule = &mut l.rules[i];
        let job = Job {
            scheduled,
            id: rule.id.clone(),
            config: rule.config.clone(),
            events,
        };
        if scheduled {
            rule.next = rule.config.next(at);
        }
        if let Some(keys) = &job.events {
            rule.meetings.extend(keys.iter().cloned());
            if rule.meetings.len() > 64 {
                rule.meetings.drain(..rule.meetings.len() - 64);
            }
        }
        // Claim the occurrence before any agent call. A restart must not resubmit it.
        rule.last = Some(Report::failed(
            at,
            "Run interrupted before results were saved.",
        ));
        persist(store, v, &l).await?;
        *self.active.lock().await = Some(job.id.clone());
        *self.status.lock().await = ("Reading sources", None);
        let service = self.clone();
        let store = store.clone();
        tokio::spawn(async move {
            let _guard = guard;
            let plan = Plan {
                agent: job.config.agent,
                sources: job.config.sources.clone(),
                version: v + 1,
                gmail_text: false,
                calendar_details: job.config.calendar_details,
            };
            let report = match service.run(&store, plan, None, &mut l, Some(&job)).await {
                Ok(report) => report,
                Err(message) => Report::failed(now(), message),
            };
            if scheduled && report.error.is_some() && report.items.is_empty() {
                l.rules[i].config.enabled = false;
                l.rules[i].next = None;
            }
            l.rules[i].last = Some(report);
            let result = persist(&store, v + 1, &l).await;
            *service.status.lock().await = ("", result.err().map(|_| STORAGE));
            *service.active.lock().await = None;
        });
        Ok(())
    }
}
async fn validate(store: &Store, config: &Config) -> Outcome<()> {
    config.validate()?;
    let all = sources::available(store)
        .await
        .map_err(|_| Problem(503, STORAGE.into()))?;
    matching(all, &config.sources).map_err(|e| Problem(412, e.into()))?;
    if !store.isolated() && config.agent.executable().is_none() {
        return Err(Problem::invalid(config.agent.unavailable()));
    }
    Ok(())
}

async fn due_meetings(store: &Store, rule: &Rule, at: i64) -> Outcome<Vec<String>> {
    let source = rule
        .config
        .sources
        .iter()
        .find(|s| s.id == "googlecalendar")
        .ok_or(Problem::invalid("Select a calendar."))?;
    let access = sources::load(store, "googlecalendar")
        .await
        .ok()
        .flatten()
        .filter(|a| a.source == *source)
        .ok_or(Problem::invalid(sources::CHANGED))?;
    let batch = mcp::collect(
        std::collections::HashMap::from([(source.id.clone(), access)]),
        store.isolated(),
        None,
        false,
    )
    .await
    .map_err(Problem::invalid)?;
    let rows = batch
        .into_iter()
        .next()
        .and_then(|(_, r)| r.ok())
        .ok_or(Problem::invalid("Check Calendar access."))?;
    Ok(rows
        .iter()
        .filter_map(|r| meeting_key(r, at))
        .filter(|key| !rule.meetings.contains(key))
        .collect())
}
