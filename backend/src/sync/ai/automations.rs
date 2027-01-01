use super::{
    ledger, matching, mcp, now, persist,
    schedule::{meeting_key, Approval, Config, Frequency, Job, Report, Rule},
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
    Profile(Option<String>, Option<super::profiles::Update>),
    Create(Config),
    Replace(String, Config),
    Delete(String),
    Run(String),
    Decide {
        rule: String,
        approval: String,
        approve: bool,
    },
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
            r.as_object_mut().unwrap().remove("cursor");
            if let Some(approval) = r.get_mut("approval").and_then(Value::as_object_mut) {
                approval.remove("events");
            }
        }
        Ok(
            json!({"rules":rules,"profiles":l.profiles,"version":version,"active":active,"stage":stage,"available":available,"pending":l.pending.len(),"offset":chrono::Local::now().format("%:z").to_string()}),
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
        let mut previous = None;
        let mut archive = true;
        let id = match action {
            Action::Profile(id, profile) => {
                let id = super::profiles::save(store, v, &mut l, id, profile).await?;
                return Ok(json!({"id":id, "version":v+1}));
            }
            Action::Create(config) => {
                if l.rules.len() >= 16 {
                    return Err(Problem::invalid("Keep up to 16 automations."));
                }
                validate(store, &config).await?;
                let id = uuid::Uuid::new_v4().to_string();
                l.rules.push(Rule {
                    cursor: super::triggers::cursor(store, &config).await?,
                    approval: None,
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
                rule.approval = None;
                rule.next = config.next(at);
                if rule.config.sources != config.sources
                    || rule.config.frequency != config.frequency
                {
                    rule.meetings.clear();
                }
                if rule.config.enabled != config.enabled
                    || rule.config.frequency != config.frequency
                    || rule.config.sources != config.sources
                {
                    rule.cursor = super::triggers::cursor(store, &config).await?;
                }
                if rule.config != config {
                    previous = Some(std::mem::replace(&mut rule.config, config));
                } else {
                    archive = false;
                }
                id
            }
            Action::Delete(id) => {
                let i = index(&id)?;
                l.rules.remove(i);
                id
            }
            Action::Decide {
                rule: id,
                approval,
                approve,
            } => {
                let i = index(&id)?;
                let rule = &mut l.rules[i];
                let waiting = rule
                    .approval
                    .take()
                    .filter(|a| {
                        a.id == approval && rule.config.enabled && rule.config.require_approval
                    })
                    .ok_or(Problem(
                        409,
                        "This approval is no longer pending. Refresh the workflow.".into(),
                    ))?;
                if approve {
                    validate(store, &rule.config).await?;
                    if !rule.config.briefing && l.pending.len() > 92 {
                        return Err(Problem(409, "Review outstanding suggestions first.".into()));
                    }
                    self.launch(store, guard, v, l, i, at, waiting.events, true)
                        .await?;
                    return Ok(json!({"id":id}));
                }
                remember_meetings(rule, waiting.events.as_deref());
                rule.next = rule.config.next(at);
                archive = false;
                id
            }
            Action::Run(id) => {
                let i = index(&id)?;
                if l.rules[i].approval.is_some() {
                    return Err(Problem(
                        409,
                        "Approve or skip the pending run first.".into(),
                    ));
                }
                let cfg = &l.rules[i].config;
                validate(store, cfg).await?;
                if !cfg.briefing && l.pending.len() > 92 {
                    return Err(Problem(409, "Review outstanding suggestions first.".into()));
                }
                self.launch(store, guard, v, l, i, at, None, false).await?;
                return Ok(json!({"id":id}));
            }
        };
        if archive {
            super::versions::save(store, v, &l, &id, previous, at).await?;
        } else {
            persist(store, v, &l).await?;
        }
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
                    && r.approval.is_none()
                    && (r.config.frequency.event()
                        || r.config.frequency == Frequency::Meeting
                        || r.next.is_some_and(|t| t <= at))
            })
            .collect::<Vec<_>>();
        candidates.sort_by_key(|&i| l.rules[i].last.as_ref().map(|r| r.at));
        for i in candidates {
            let rule = &mut l.rules[i];
            let check = async {
                validate(store, &rule.config).await?;
                if rule.config.frequency.event() {
                    let cursor = super::triggers::cursor(store, &rule.config).await?;
                    if cursor == rule.cursor {
                        return Ok(Some(Vec::new()));
                    }
                    rule.cursor = cursor;
                }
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
                Ok(events) if rule.config.require_approval => {
                    rule.approval = Some(Approval {
                        id: uuid::Uuid::new_v4().to_string(),
                        at,
                        events,
                    });
                    rule.next = None;
                    return persist(store, v, &l).await;
                }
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
        remember_meetings(rule, job.events.as_deref());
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
            let started = std::time::Instant::now();
            let report = match service.run(&store, plan, None, &mut l, Some(&job)).await {
                Ok(report) => report,
                Err(message) => {
                    let mut failed = Report::failed(now(), message);
                    failed.trace.push(json!({"step":"Workflow","input":format!("{} selected sources",job.config.sources.len()),"output":"Stopped","error":message,"ms":started.elapsed().as_millis()}));
                    failed
                }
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
fn remember_meetings(rule: &mut Rule, events: Option<&[String]>) {
    if let Some(keys) = events {
        rule.meetings.extend_from_slice(keys);
        if rule.meetings.len() > 64 {
            rule.meetings.drain(..rule.meetings.len() - 64);
        }
    }
}

async fn validate(store: &Store, config: &Config) -> Outcome<()> {
    config.validate()?;
    let all = sources::available(store)
        .await
        .map_err(|_| Problem(503, STORAGE.into()))?;
    matching(all, &config.sources).map_err(|e| Problem(412, e.into()))?;
    if !store.isolated() {
        for agent in std::iter::once(config.agent).chain(config.branch.iter().flat_map(|b| {
            std::iter::once(b.profile.agent).chain(b.otherwise.as_ref().map(|p| p.agent))
        })) {
            if agent.executable().is_none() {
                return Err(Problem::invalid(agent.unavailable()));
            }
        }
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
