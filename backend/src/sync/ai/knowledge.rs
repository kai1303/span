use super::{
    claims::{Batch, Claim},
    enrichment::{gaps, Checked, Focus},
    knowledge_input::{collect, Cursor, Selection, BATCH_SIZE},
    ledger, now,
    ontology::{Decision, Ontology},
    persist, Ledger, Service, STORAGE,
};
use crate::sync::job::Job as SyncJob;
use crate::{
    model::{Outcome, Problem},
    store::Store,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashSet, time::Duration};

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Knowledge {
    selection: Option<Selection>,
    next: Option<i64>,
    last: Option<Value>,
    cursor: Cursor,
    #[serde(default)]
    checked: Checked,
    #[serde(default)]
    extraction_version: u8,
    claims: Vec<Claim>,
    #[serde(default)]
    pub(super) ontology: Ontology,
    #[serde(default)]
    automatic: bool,
    #[serde(default)]
    removed: std::collections::BTreeMap<String, String>,
    #[serde(default)]
    dismissals: Vec<Dismissal>,
}

#[derive(Serialize, Deserialize)]
struct Dismissal {
    id: u64,
    key: String,
    at: i64,
    approved: bool,
    claim: Option<Claim>,
    undone: Option<i64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Run {
    selection: Selection,
    schedule: bool,
    #[serde(default)]
    rediscover: bool,
    #[serde(default)]
    automatic: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Review {
    approve: bool,
    #[serde(skip)]
    pub(crate) action: Option<String>,
}
pub enum Change {
    Run(Run),
    Pause,
    Restore(u64),
    Review(String, Review),
    Define(String, Decision),
}

impl Knowledge {
    pub(super) fn due(&self, at: i64) -> bool {
        self.next.is_some_and(|time| time <= at)
    }

    fn expire_dismissals(&mut self) {
        for entry in &mut self.dismissals {
            if entry
                .claim
                .as_ref()
                .is_some_and(|c| self.removed.get(&c.id) != Some(&c.revision))
            {
                entry.claim = None
            }
        }
    }

    async fn refresh(&mut self, store: &Store) -> Outcome<()> {
        if self.claims.is_empty() && self.cursor.is_empty() && self.removed.is_empty() {
            return Ok(());
        }
        let Some(plan) = &self.selection else {
            return Ok(());
        };
        let current = collect(store, plan, None, false, None)
            .await
            .map_err(|_| Problem(503, "Cannot verify knowledge sources.".into()))?;
        let versions: HashSet<_> = current.into_iter().map(|(_, r)| r.detail).collect();
        self.claims.retain(|c| versions.contains(&c.revision));
        self.cursor.retain(|id, _| versions.contains(id));
        self.checked.retain(|id, _| versions.contains(id));
        self.removed.retain(|_, rev| versions.contains(rev));
        self.expire_dismissals();
        self.ontology.reconcile(&mut self.claims, None);
        Ok(())
    }

    fn actions(&self) -> Vec<Value> {
        self.dismissals
            .iter()
            .map(|a| {
                let c = a.claim.as_ref();
                json!({
                    "id": a.id, "key": a.key, "at": a.at, "undone": a.undone, "field": "claim",
                    "record": c.map(|c| &c.id),
                    "label": c.map(|c| format!("{} → {}", c.subject, c.object)),
                    "before": if a.approved { "Approved" } else { "Pending" },
                    "after": "Dismissed"
                })
            })
            .collect()
    }

    pub(super) async fn view(&mut self, store: &Store) -> Outcome<Value> {
        self.refresh(store).await?;
        let snapshot = store.read(crate::model::Space::Personal).await?;
        let links = self.ontology.links(&self.claims);
        let gaps = gaps(&snapshot.data.items, &links);
        Ok(
            json!({"actions":self.actions(),"automatic":self.automatic,"selection":self.selection,"next":self.next,"last":self.last,"claims":links,"gaps":gaps,"ontology":self.ontology.view(&self.claims)}),
        )
    }

    async fn extract(&mut self, store: &Store) -> super::Result<Value> {
        let plan = self.selection.as_ref().ok_or(STORAGE)?;
        // Existing selections need one pass over unchanged excerpts after
        // upgrading the EM schema. Preserve IC cursors and all review decisions.
        let version = if self.ontology.contributor { 3 } else { 4 };
        if self.extraction_version < version {
            self.cursor.clear();
            self.extraction_version = version;
        }
        let rows = collect(store, plan, Some(&self.cursor), true, None).await?;
        let current: HashSet<_> = rows.iter().map(|(_, r)| r.detail.clone()).collect();
        self.claims.retain(|c| current.contains(&c.revision));
        self.cursor.retain(|k, _| current.contains(k));
        self.removed.retain(|_, rev| current.contains(rev));
        self.ontology.reconcile(&mut self.claims, None);
        let mut batch = Batch::new(rows, self.cursor.clone());
        let mut checked = self.checked.clone();
        checked.retain(|id, _| current.contains(id));
        let incoming = batch.inputs.len();
        let mut hints = vec![];
        if self.automatic {
            let snapshot = store
                .read(crate::model::Space::Personal)
                .await
                .map_err(|_| STORAGE)?;
            let needs = gaps(&snapshot.data.items, &self.ontology.links(&self.claims));
            let focus = std::sync::Arc::new(Focus::new(needs, checked.clone()));
            // Use spare batch capacity for previously scanned revisions. Rechecks
            // never advance the ordinary ingestion cursor or displace fresh input.
            let spare = BATCH_SIZE - incoming;
            if spare > 0 && !focus.empty() && !self.cursor.is_empty() {
                let mut rows = collect(store, plan, None, true, Some(focus.clone())).await?;
                rows.retain(|(_, r)| {
                    self.cursor.contains_key(&r.detail)
                        && !batch.inputs.iter().any(|(_, new)| new.detail == r.detail)
                });
                let retry = Batch::new(rows, Cursor::new());
                batch.remaining |= retry.remaining || retry.inputs.len() > spare;
                batch.inputs.extend(retry.inputs.into_iter().take(spare));
            }
            for (app, row) in &batch.inputs {
                hints.push(focus.hints(app, &row.detail, &row.body, &mut checked));
            }
        }
        let targeted = hints.iter().filter(|kinds| !kinds.is_empty()).count();
        let claims = batch
            .extract(plan.agent, store.isolated(), &self.ontology, &hints)
            .await?;
        // A document may have changed while the model was running.
        let fresh = collect(store, plan, None, true, None).await?;
        self.expire_dismissals();
        let versions: HashSet<_> = fresh.into_iter().map(|(_, r)| r.detail).collect();
        if batch
            .inputs
            .iter()
            .any(|(_, r)| !versions.contains(&r.detail))
        {
            return Err("Sources changed during extraction. Run again.");
        }
        self.claims.retain(|c| versions.contains(&c.revision));
        let mut ids: HashSet<_> = self.claims.iter().map(|c| c.id.clone()).collect();
        let added = claims
            .into_iter()
            .filter(|c| !self.removed.contains_key(&c.id) && ids.insert(c.id.clone()))
            .collect::<Vec<_>>();
        if ids.len() > 300 {
            return Err("Remove older knowledge links to make room for new ones.");
        }
        let snapshot = if self.automatic {
            Some(
                store
                    .read(crate::model::Space::Personal)
                    .await
                    .map_err(|_| STORAGE)?,
            )
        } else {
            None
        };
        let new = added.len();
        self.claims.splice(0..0, added);
        self.ontology.reconcile(
            &mut self.claims,
            snapshot.as_ref().map(|s| s.data.items.as_slice()),
        );
        let count = self.claims[..new]
            .iter()
            .filter(|c| self.ontology.enabled(c))
            .count();
        if self.automatic && batch.remaining && self.next.is_some() {
            self.next = Some(now() + 60);
        }
        checked.retain(|id, _| versions.contains(id));
        self.checked = checked;
        self.cursor = batch.cursor;
        Ok(json!({
           "at":now(),"processed":batch.inputs.len(),"targeted":targeted,
           "revisited":batch.inputs.len()-incoming,"added":count,"remaining":batch.remaining
        }))
    }
}

// Read both graph projections from the same source revision. Do not start sync or model jobs.
pub(crate) async fn outcome_input(store: &Store, records: bool) -> Outcome<(u64, Value)> {
    let (version, mut l) = ledger(store).await?;
    let k = &mut l.knowledge;
    if !records && k.dismissals.is_empty() {
        return Ok((version, Value::Null));
    }
    let unavailable = k.refresh(store).await.is_err();
    if unavailable {
        k.claims.clear();
    }
    let raw = k.ontology.links(&k.claims);
    let actions = k.actions();
    k.claims.retain(|c| c.approved && !c.resolved.conflict);
    Ok((
        version,
        json!({"raw":raw, "actions":actions, "timeline":k.ontology.links(&k.claims), "unavailable":unavailable}),
    ))
}

pub(crate) async fn outcome_version(store: &Store) -> Outcome<u64> {
    Ok(ledger(store).await?.0)
}

impl Service {
    pub async fn approved(&self, store: &Store) -> Outcome<Value> {
        self.evidence(store, false).await
    }

    pub async fn evidence(&self, store: &Store, timeline: bool) -> Outcome<Value> {
        let (_, mut l) = ledger(store).await?;
        if l.knowledge.claims.iter().any(|c| c.approved) {
            l.knowledge.refresh(store).await?
        }
        l.knowledge
            .claims
            .retain(|c| c.approved && (c.resolved.current() || (timeline && !c.resolved.conflict)));
        Ok(json!(l.knowledge.ontology.links(&l.knowledge.claims)))
    }

    pub async fn knowledge(&self, store: &Store, version: u64, change: Change) -> Outcome<()> {
        let guard = self.acquire(store)?;
        let (v, mut l) = ledger(store).await?;
        if version != v {
            return Err(Problem(412, "Knowledge changed. Refresh and retry.".into()));
        }
        match change {
            Change::Run(run) => {
                #[cfg(not(test))]
                if store.isolated() {
                    return Err(Problem(
                        403,
                        "Extraction requires a personal workspace.".into(),
                    ));
                }
                if !run.selection.valid(run.schedule) {
                    return Err(Problem::invalid(
                        "Choose valid sources. Waiting for a connection requires a schedule.",
                    ));
                }
                if !store.isolated() && run.selection.agent.executable().is_none() {
                    return Err(Problem::invalid(run.selection.agent.unavailable()));
                }
                collect(store, &run.selection, None, true, None)
                    .await
                    .map_err(Problem::invalid)?;
                if run.rediscover {
                    l.knowledge.cursor.clear();
                    l.knowledge.checked.clear();
                }
                l.knowledge.automatic = run.automatic;
                l.knowledge.selection = Some(run.selection);
                l.knowledge.next = run.schedule.then_some(now() + 14400);
                return self.launch_knowledge(store, guard, v, l).await;
            }
            Change::Pause => l.knowledge.next = None,
            Change::Define(id, decision) => {
                l.knowledge.refresh(store).await?;
                l.knowledge
                    .ontology
                    .decide(id, decision, &mut l.knowledge.claims)?;
            }
            Change::Restore(id) => {
                let k = &mut l.knowledge;
                k.refresh(store).await?;
                let expired = || {
                    Problem(
                        409,
                        "The source or claim has changed. Cannot restore this claim.".into(),
                    )
                };
                let entry = k
                    .dismissals
                    .iter_mut()
                    .find(|a| a.id == id && a.undone.is_none())
                    .ok_or_else(expired)?;
                let c = entry.claim.take().ok_or_else(expired)?;
                if k.removed.get(&c.id) != Some(&c.revision)
                    || k.claims.iter().any(|other| other.id == c.id)
                    || (c.approved && !k.ontology.enabled(&c))
                {
                    return Err(expired());
                }
                let snapshot = store.read(crate::model::Space::Personal).await?;
                let visible = crate::domain::activity::reportable_records(
                    &snapshot.data.items,
                    super::ontology::KINDS,
                );
                for target in [&c.subject_id, &c.object_id].into_iter().flatten() {
                    if !visible.contains(target.as_str())
                        && !snapshot
                            .data
                            .items
                            .iter()
                            .any(|r| r["kind"] == "person" && r["id"] == *target)
                    {
                        return Err(expired());
                    }
                }
                k.removed.remove(&c.id);
                k.claims.push(c);
                k.ontology.reconcile(&mut k.claims, None);
                entry.undone = Some(chrono::Local::now().timestamp_millis());
            }
            Change::Review(id, review) => {
                l.knowledge.refresh(store).await?;
                let i = l
                    .knowledge
                    .claims
                    .iter()
                    .position(|c| c.id == id)
                    .ok_or(Problem(404, "Link no longer available.".into()))?;
                if review.approve && !l.knowledge.ontology.enabled(&l.knowledge.claims[i]) {
                    return Err(Problem::invalid(
                        "Certify this relationship before approving links.",
                    ));
                }
                if review.approve {
                    if !l.knowledge.claims[i].approved {
                        let snapshot = store.read(crate::model::Space::Personal).await?;
                        l.knowledge.claims[i]
                            .approve(&snapshot.data.items)
                            .map_err(Problem::invalid)?;
                    }
                } else {
                    let c = l.knowledge.claims.remove(i);
                    l.knowledge.removed.insert(c.id.clone(), c.revision.clone());
                    if let Some(key) = review.action {
                        l.knowledge.dismissals.push(Dismissal {
                            id: v + 1,
                            key,
                            at: chrono::Local::now().timestamp_millis(),
                            approved: c.approved,
                            claim: Some(c),
                            undone: None,
                        });
                    }
                    l.knowledge
                        .ontology
                        .reconcile(&mut l.knowledge.claims, None);
                }
            }
        }
        persist(store, v, &l).await
    }

    pub(super) async fn launch_knowledge(
        &self,
        store: &Store,
        guard: SyncJob,
        v: u64,
        mut l: Ledger,
    ) -> Outcome<()> {
        prepare(store, v, &mut l).await?;
        *self.status.lock().await = ("Extracting knowledge", None);
        let worker = self.clone();
        let store = store.clone();
        tokio::spawn(async move {
            let _guard = guard;
            let saved = finish(&store, v, &mut l).await;
            *worker.status.lock().await = ("", saved.err().map(|_| STORAGE));
        });
        Ok(())
    }
}

async fn prepare(store: &Store, v: u64, l: &mut Ledger) -> Outcome<()> {
    if l.knowledge.next.is_some() {
        if let Some(plan) = &mut l.knowledge.selection {
            plan.bind_ready(store).await.map_err(Problem::invalid)?;
        }
        l.knowledge.next = Some(now() + 14400)
    }
    l.knowledge.last = Some(json!({"at":now(),"error":"Extraction was interrupted."}));
    persist(store, v, l).await
}

async fn finish(store: &Store, v: u64, l: &mut Ledger) -> Outcome<()> {
    let result = tokio::time::timeout(Duration::from_secs(100), l.knowledge.extract(store))
        .await
        .unwrap_or(Err("Knowledge extraction timed out."));
    l.knowledge.last = Some(match result {
        Ok(report) => report,
        Err(message) => {
            l.knowledge.next = None;
            json!({"at":now(),"error":message})
        }
    });
    persist(store, v + 1, l).await
}

// The short-lived job must wait for extraction to finish. Only continue an existing
// schedule and never run general AI automations or start any other integrations.
pub(crate) async fn refresh_due(store: &Store, at: i64) -> Outcome<()> {
    #[cfg(not(test))]
    if store.isolated() {
        return Ok(());
    }
    let service = Service::default();
    let _guard = service.acquire(store)?;
    let (mut v, mut l) = ledger(store).await?;
    if l.knowledge.next.is_none() {
        return Ok(());
    }
    let Some(plan) = l.knowledge.selection.as_mut() else {
        return Ok(());
    };
    if !plan.valid(true) {
        return Err(Problem::invalid("Review the knowledge sources."));
    }
    let before = plan.bound_count();
    plan.bind_ready(store).await.map_err(Problem::invalid)?;
    if plan.bound_count() != before {
        // Pin the first matching connection even if extraction is not due yet.
        persist(store, v, &l).await?;
        v += 1;
    }
    let plan = l
        .knowledge
        .selection
        .as_ref()
        .ok_or_else(|| Problem::invalid("Review the knowledge sources."))?;
    plan.refresh_imports(store, at).await?;
    if !l.knowledge.due(at) {
        return Ok(());
    }
    if !store.isolated() && plan.agent.executable().is_none() {
        return Err(Problem::invalid(plan.agent.unavailable()));
    }
    prepare(store, v, &mut l).await?;
    finish(store, v, &mut l).await?;
    if l.knowledge
        .last
        .as_ref()
        .is_some_and(|r| r["error"].is_string())
    {
        return Err(Problem(503, "Review the knowledge schedule.".into()));
    }
    Ok(())
}

#[tokio::test]
#[ignore = "isolated ClickHouse with synthetic scheduled connections"]
async fn background_knowledge_refresh() {
    use crate::model::{Space, Workspace};
    let store = Store::new_calendar_fixture().await;
    let data = Workspace {
        items: vec![
            json!({"kind":"project","id":"p","title":"Payment migration"}),
            json!({"kind":"service","id":"s","title":"Ledger"}),
            json!({"kind":"document","id":"d","title":"Plan","body":"Payment migration depends on Ledger."}),
            json!({"kind":"growth","id":"g"}),
            json!({"kind":"document","id":"private","title":"Hidden","sourceId":"g","body":"private-text"}),
        ],
        ..Default::default()
    };
    store
        .append(Space::Personal, &Default::default(), &data)
        .await
        .unwrap();
    let app = json!({"key":"background-fixture","paused":false,"options":{"fields":[true,true,false],"targets":["My tasks"],"email":"","project":"","site":""},"rows":[],"synced":0,"next":0,"error":null});
    let empty = Default::default();
    for stream in ["apps/slack", "apps/googlemeet", "apps/gmail"] {
        store
            .commit_stream(stream, 0, &app, &empty, &empty)
            .await
            .unwrap();
    }
    let mut l = Ledger::default();
    l.knowledge.selection=Some(serde_json::from_value(json!({"agent":"codex","sources":[],"documents":[],"allDocuments":true,"waiting":["slack","googlemeet"]})).unwrap());
    l.knowledge.automatic = true;
    let at = now();
    persist(&store, 0, &l).await.unwrap();
    refresh_due(&store, at).await.unwrap();
    assert_eq!(store.stream::<Value>("apps/slack").await.unwrap().0, 1);
    l.knowledge.next = Some(at + 50);
    persist(&store, 1, &l).await.unwrap();
    refresh_due(&store, at).await.unwrap();
    for name in ["apps/slack", "apps/googlemeet"] {
        let (v, head, _) = store.stream::<Value>(name).await.unwrap();
        assert_eq!(v, 2);
        assert_eq!(
            head["rows"][0]["body"],
            "Payment migration depends on Ledger."
        );
    }
    assert_eq!(store.stream::<Value>("apps/gmail").await.unwrap().0, 1);
    let (v, l) = ledger(&store).await.unwrap();
    assert_eq!(l.knowledge.selection.unwrap().bound_count(), 2);
    assert!(l.knowledge.last.is_none());
    refresh_due(&store, at + 50).await.unwrap();
    let (version, l) = ledger(&store).await.unwrap();
    assert_eq!(version, v + 2);
    assert_eq!(l.knowledge.last.unwrap()["processed"], 3);
    assert_eq!(l.knowledge.claims.len(), 3);
    assert!(l.knowledge.claims.iter().all(|c| c.approved));
    refresh_due(&store, at + 51).await.unwrap();
    assert_eq!(ledger(&store).await.unwrap().0, version);
    let mut changed = app.clone();
    changed["key"] = json!("different-account");
    store
        .commit_stream("apps/slack", 2, &changed, &empty, &empty)
        .await
        .unwrap();
    changed["paused"] = json!(true);
    store
        .commit_stream("apps/googlemeet", 2, &changed, &empty, &empty)
        .await
        .unwrap();
    refresh_due(&store, at + 901).await.unwrap();
    assert!(refresh_due(&store, at + 20000).await.is_err());
    assert!(ledger(&store).await.unwrap().1.knowledge.next.is_none());
    for name in ["apps/slack", "apps/googlemeet"] {
        assert_eq!(store.stream::<Value>(name).await.unwrap().0, 3);
    }
    store.drop_calendar_fixture().await;
}

#[tokio::test]
#[ignore = "isolated ClickHouse with synthetic scheduled page imports"]
async fn background_knowledge_pages() {
    use crate::sync::apps::page_fixture;
    let store = Store::new_calendar_fixture().await;
    let empty = Default::default();
    for id in ["notion", "confluence"] {
        let mut app = page_fixture(id);
        app["rows"][0]["body"] = json!("Earlier text.");
        store
            .commit_stream(&format!("apps/{id}"), 0, &app, &empty, &empty)
            .await
            .unwrap();
    }
    let service = Service::default();
    let state = service.read(&store).await.unwrap();
    let sources = &state["knowledge"]["available"];
    assert_eq!(sources.as_array().unwrap().len(), 2);
    let mut l = Ledger::default();
    let at = now();
    l.knowledge.next = Some(at);
    l.knowledge.selection = Some(
        serde_json::from_value(json!({"agent":"codex","documents":[],"sources":[sources[0]]}))
            .unwrap(),
    );
    persist(&store, 0, &l).await.unwrap();
    refresh_due(&store, at).await.unwrap();
    assert_eq!(store.stream::<Value>("apps/notion").await.unwrap().0, 2);
    assert_eq!(store.stream::<Value>("apps/confluence").await.unwrap().0, 1);
    let (v, mut l) = ledger(&store).await.unwrap();
    assert_eq!(l.knowledge.claims.len(), 1);
    assert_eq!(
        l.knowledge.claims[0].quote,
        "Payment migration depends on Ledger."
    );
    assert!(!l.knowledge.claims[0].approved);
    let access = super::sources::load(&store, "notion")
        .await
        .unwrap()
        .unwrap();
    let general = access.collect(true, None, false).await.unwrap();
    assert!(general[0].body.is_empty());
    l.knowledge.selection = Some(
        serde_json::from_value(json!({"agent":"codex","documents":[],"sources":sources})).unwrap(),
    );
    l.knowledge.next = Some(at);
    persist(&store, v, &l).await.unwrap();
    refresh_due(&store, at).await.unwrap();
    assert_eq!(store.stream::<Value>("apps/confluence").await.unwrap().0, 2);
    let (_, l) = ledger(&store).await.unwrap();
    assert_eq!(l.knowledge.claims.len(), 2);
    assert!(l.knowledge.claims.iter().all(|c| !c.approved));

    let mut stale = page_fixture("confluence");
    stale["options"]["project"] = json!("43");
    store
        .commit_stream("apps/confluence", 2, &stale, &empty, &empty)
        .await
        .unwrap();
    refresh_due(&store, at + 1).await.unwrap();
    assert_eq!(store.stream::<Value>("apps/confluence").await.unwrap().0, 3);
    let state = service.read(&store).await.unwrap();
    assert_eq!(state["knowledge"]["claims"].as_array().unwrap().len(), 1);
    assert_eq!(state["knowledge"]["claims"][0]["app"], "notion");
    store.drop_calendar_fixture().await;
}

#[tokio::test]
#[ignore = "isolated ClickHouse and synthetic MCP sources"]
async fn knowledge_enrichment_revisits_only_unchecked_gaps() {
    use crate::model::{Space, Workspace};
    let store = Store::new_calendar_fixture().await;
    let quote = "Payment migration depends on Ledger.";
    let data = Workspace {
        items: vec![
            json!({"id":"p","kind":"project","title":"Payment migration"}),
            json!({"id":"s","kind":"service","title":"Ledger"}),
            json!({"id":"doc","kind":"document","title":"Plan","body":quote}),
            json!({"id":"skip","kind":"document","title":"Unselected","body":quote}),
            json!({"id":"irrelevant","kind":"document","title":"Other","body":"Unrelated text."}),
        ],
        ..Default::default()
    };
    store
        .append(Space::Personal, &Default::default(), &data)
        .await
        .unwrap();
    let app = json!({"key":"test-key","paused":false,"options":{"fields":[true,true,false]},"rows":[{"title":"Sync","body":quote,"url":"","detail":"Public"}]});
    for stream in ["apps/slack", "apps/googlemeet"] {
        store
            .commit_stream(stream, 0, &app, &Default::default(), &Default::default())
            .await
            .unwrap();
    }
    let mut plan:Selection=serde_json::from_value(json!({"agent":"codex","sources":[],"waiting":["slack","googlemeet"],"documents":["doc","irrelevant"]})).unwrap();
    plan.bind_ready(&store).await.unwrap();
    // Simulate a previous pass which reached the end of each source without
    // noticing this relationship, before either record was added.
    let inputs = collect(&store, &plan, Some(&Cursor::new()), true, None)
        .await
        .unwrap();
    let fresh = inputs
        .iter()
        .find(|(_, r)| r.title == "Other")
        .unwrap()
        .1
        .detail
        .clone();
    let cursor = Batch::new(inputs, Cursor::new()).cursor;
    assert_eq!(cursor.len(), 4);
    let mut k = Knowledge {
        selection: Some(plan),
        cursor: cursor.clone(),
        extraction_version: 4,
        automatic: true,
        ..Default::default()
    };
    // One new excerpt must share the run with the three older matches.
    k.cursor.remove(&fresh);
    let run = k.extract(&store).await.unwrap();
    assert_eq!(run["processed"], 4);
    assert_eq!(run["revisited"], 3);
    assert_eq!(run["targeted"], 3);
    assert_eq!(run["added"], 3);
    assert_eq!(k.cursor, cursor);
    let view = k.view(&store).await.unwrap();
    assert!(view["claims"]
        .as_array()
        .unwrap()
        .iter()
        .all(|c| c["automatic"] == true && c["confidence"]["providers"] == 3));
    assert!(!view["gaps"]
        .as_array()
        .unwrap()
        .iter()
        .any(|g| g["kind"] == "dependency" && g["record"] == "p"));
    assert!(!json!(&k.checked).to_string().contains("Ledger"));
    let mut resumed: Knowledge = serde_json::from_value(json!(&k)).unwrap();
    assert_eq!(resumed.extract(&store).await.unwrap()["processed"], 0);
    assert_eq!(store.read(Space::Personal).await.unwrap().revision, 1);
    store.drop_calendar_fixture().await;
}

#[tokio::test]
#[ignore = "isolated ClickHouse with personal channel history fixtures"]
async fn background_slack_history() {
    let store = Store::new_calendar_fixture().await;
    let app = json!({"key":"background-fixture","paused":false,"options":{"fields":[false,false,false],"targets":[],"site":"","email":"","project":"","slackHistory":{"channels":["C123"],"threads":["https://example.slack.com/archives/C123/p1700000000000001"]}},"rows":[],"synced":0,"next":0,"error":null});
    let empty = Default::default();
    store
        .commit_stream("apps/slack", 0, &app, &empty, &empty)
        .await
        .unwrap();
    let at = now();
    let mut l = Ledger::default();
    let status = Service::default().read(&store).await.unwrap();
    assert_eq!(status["available"], json!([]));
    let source = &status["knowledge"]["available"][0];
    assert_eq!(source["id"], "slack");
    let mut mentions: Selection = serde_json::from_value(
        json!({"agent":"codex","sources":[],"waiting":["slack"],"documents":[]}),
    )
    .unwrap();
    mentions.bind_ready(&store).await.unwrap();
    assert_eq!(mentions.bound_count(), 0);
    l.knowledge.selection = Some(
        serde_json::from_value(json!({"agent":"codex","sources":[source],"documents":[]})).unwrap(),
    );
    l.knowledge.next = Some(at);
    persist(&store, 0, &l).await.unwrap();
    refresh_due(&store, at).await.unwrap();
    let (v, mut l) = ledger(&store).await.unwrap();
    assert_eq!(l.knowledge.last.as_ref().unwrap()["processed"], 2);
    assert_eq!(l.knowledge.claims.len(), 1);
    let view = l.knowledge.view(&store).await.unwrap();
    assert!(view["claims"][0]["url"]
        .as_str()
        .unwrap()
        .contains("thread_ts="));
    assert_eq!(view["claims"][0]["title"], "Reply · delivery · U2");
    let (_, snapshot, _) = store.stream::<Value>("apps/slack").await.unwrap();
    assert_eq!(snapshot["rows"], json!([]));
    l.knowledge.next = Some(at + 901);
    persist(&store, v, &l).await.unwrap();
    refresh_due(&store, at + 901).await.unwrap();
    let (_, mut l) = ledger(&store).await.unwrap();
    assert_eq!(l.knowledge.last.as_ref().unwrap()["processed"], 0);
    let (v, mut snapshot, _) = store.stream::<Value>("apps/slack").await.unwrap();
    snapshot["options"]["slackHistory"]["channels"] = json!(["C456"]);
    store
        .commit_stream("apps/slack", v, &snapshot, &empty, &empty)
        .await
        .unwrap();
    assert!(l.knowledge.view(&store).await.unwrap()["claims"]
        .as_array()
        .unwrap()
        .is_empty());
    store.drop_calendar_fixture().await;
}
