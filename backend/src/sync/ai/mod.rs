mod analysis;
mod automations;
mod claims;
mod enrichment;
mod graph_schema;
pub(crate) use graph_schema::graph_domains;
pub mod knowledge;
mod knowledge_input;
pub mod ontology;
mod profiles;
mod resolution;
#[cfg(test)]
mod resolution_tests;
mod schedule;
mod temporal;
mod triggers;
mod versions;
pub use automations::Action;
use schedule::{Job, Report, Rule};
mod calendar;
mod mail;
mod mcp;
mod sources;
use super::{now, oauth};
use crate::{
    agents::Agent,
    model::{Outcome, Problem},
    store::Store,
};
use analysis::{Evidence, Suggestion};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sources::{Access, CHANGED};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tokio::sync::Mutex;

type Result<T> = std::result::Result<T, &'static str>;
const STREAM: &str = "ai-sync/v1";
const STORAGE: &str = "Unable to save AI sync results. Check ClickHouse.";
#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(deny_unknown_fields)]
struct Source {
    id: String,
    scope: String,
    binding: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Plan {
    #[serde(default)]
    agent: Agent,
    sources: Vec<Source>,
    gmail_text: bool,
    #[serde(default)]
    calendar_details: bool,
    version: u64,
}

#[derive(Default, Serialize, Deserialize)]
struct Ledger {
    #[serde(default)]
    knowledge: knowledge::Knowledge,
    #[serde(default)]
    rules: Vec<Rule>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    profiles: std::collections::BTreeMap<String, profiles::Profile>,
    pending: Vec<Suggestion>,
    seen: Vec<String>,
    history: Vec<Value>,
}
#[derive(Clone, Default)]
pub struct Service {
    gate: Arc<Mutex<()>>,
    active: Arc<Mutex<Option<String>>>,
    status: Arc<Mutex<(&'static str, Option<&'static str>)>>,
}

async fn ledger(store: &Store) -> Outcome<(u64, Ledger)> {
    // Studio history rows are loaded only when opening one profile.
    let (v, mut l) = store
        .stream_value::<(u64, Ledger)>(STREAM, "")
        .await?
        .unwrap_or_default();
    l.knowledge.ontology.contributor = store.role == crate::store::Role::Contributor;
    Ok((v, l))
}
async fn persist(store: &Store, v: u64, l: &Ledger) -> Outcome<()> {
    store
        .commit_stream(STREAM, v, l, &Default::default(), &Default::default())
        .await
}
fn matching(
    mut all: HashMap<String, Access>,
    sources: &[Source],
) -> Result<HashMap<String, Access>> {
    let mut selected = HashMap::new();
    for entry in sources {
        let item = all
            .remove(&entry.id)
            .filter(|a| a.source == *entry)
            .ok_or(CHANGED)?;
        selected.insert(entry.id.clone(), item);
    }
    Ok(selected)
}
fn busy() -> Problem {
    Problem(409, "AI sync is running. Wait for it to finish.".into())
}
impl Service {
    fn acquire(&self, store: &Store) -> Outcome<super::job::Job> {
        super::job::Job::acquire(store, "knowledge", &self.gate, busy)
    }
    pub async fn read(&self, store: &Store) -> Outcome<Value> {
        // Read progress before storage so an idle result always includes the finished run.
        let (stage, error) = *self.status.lock().await;
        let ((v, mut l), (apps, slack)) = tokio::try_join!(ledger(store), async {
            sources::catalog(store)
                .await
                .map_err(|_| Problem(503, "Storage unavailable.".into()))
        })?;
        let mut knowledge = l.knowledge.view(store).await?;
        let imports = ["googlemeet", "notion", "confluence"]
            .into_iter()
            .filter_map(|id| apps.get(id))
            .filter(|a| a.knowledge_ready())
            .map(|a| &a.source);
        knowledge["available"] = json!(slack.iter().chain(imports).collect::<Vec<_>>());
        let options = sources::APPS
            .iter()
            .filter_map(|name| apps.get(*name).map(|a| &a.source))
            .collect::<Vec<_>>();
        Ok(
            json!({"knowledge":knowledge,"version":v,"available":options,"stage":stage,"error":error,"pending":l.pending,"history":l.history}),
        )
    }
    pub async fn dismiss(&self, store: &Store, id: &str, version: u64) -> Outcome<()> {
        let _guard = self.acquire(store)?;
        let (v, mut l) = ledger(store).await?;
        if v != version {
            return Err(Problem(
                412,
                "Review queue changed. Refresh and retry.".into(),
            ));
        }
        let i = l
            .pending
            .iter()
            .position(|p| p.id == id)
            .ok_or(Problem(404, "Unknown suggestion.".into()))?;
        l.pending.remove(i);
        persist(store, v, &l).await
    }
    pub async fn start(&self, store: Store, plan: Plan) -> Outcome<Value> {
        #[cfg(not(test))]
        if store.isolated() {
            return Err(Problem(
                403,
                "AI sync requires your personal workspace.".into(),
            ));
        }
        let guard = self.acquire(&store)?;
        if !(1..=sources::APPS.len()).contains(&plan.sources.len())
            || plan.calendar_details && !plan.sources.iter().any(|s| s.id == "googlecalendar")
            || plan.gmail_text && !plan.sources.iter().any(|s| s.id == "gmail")
        {
            return Err(Problem::invalid("Choose one or more connected sources."));
        }
        let (v, l) = ledger(&store).await?;
        if v != plan.version {
            return Err(Problem(
                412,
                "Review queue changed. Refresh and retry.".into(),
            ));
        }
        if l.pending.len() > 92 {
            return Err(Problem(
                409,
                "Review outstanding suggestions before syncing again.".into(),
            ));
        }
        let all = sources::available(&store)
            .await
            .map_err(|_| Problem(503, STORAGE.into()))?;
        matching(all, &plan.sources).map_err(|s| Problem(412, s.into()))?;
        if !store.isolated() && plan.agent.executable().is_none() {
            return Err(Problem::invalid(plan.agent.unavailable()));
        }
        let login = if plan.gmail_text && !store.isolated() {
            Some(
                oauth::Login::once("https://www.googleapis.com/auth/gmail.readonly")
                    .await
                    .map_err(|_| Problem::invalid("Check the Google Desktop OAuth client."))?,
            )
        } else {
            None
        };
        let url = login.as_ref().map(oauth::Login::url);
        *self.status.lock().await = (
            if login.is_some() {
                "Waiting for Google"
            } else {
                "Reading sources"
            },
            None,
        );
        let worker = self.clone();
        tokio::spawn(async move {
            let _guard = guard;
            let mut l = l;
            let result = match worker.run(&store, plan, login, &mut l, None).await {
                Ok(_) => persist(&store, v, &l).await.map_err(|_| STORAGE),
                Err(reason) => Err(reason),
            };
            *worker.status.lock().await = ("", result.err());
        });
        Ok(json!({"url":url}))
    }
    async fn run(
        &self,
        store: &Store,
        plan: Plan,
        login: Option<oauth::Login>,
        l: &mut Ledger,
        job: Option<&Job>,
    ) -> Result<Report> {
        let mut trace = vec![];
        let started = std::time::Instant::now();
        let token = if let Some(login) = login {
            Some(
                login
                    .exchange()
                    .await
                    .map_err(|_| "Google approval failed or timed out. Try again.")?
                    .0,
            )
        } else {
            None
        };
        *self.status.lock().await = ("Reading sources", None);
        let mut sources = matching(sources::available(store).await?, &plan.sources)?;
        if !job.is_some_and(|job| job.scheduled) {
            for source in sources.values_mut() {
                source.keychain = oauth::Access::Manual;
            }
        }
        let batches = tokio::time::timeout(
            Duration::from_secs(70),
            mcp::collect(sources, store.isolated(), token, plan.calendar_details),
        )
        .await
        .map_err(|_| "MCP timed out. Please try again.")??;
        let mut evidence = Evidence::default();
        let mut counts = vec![];
        for (app, result) in batches {
            match result {
                Ok(mut rows) => {
                    if app == "googlecalendar" {
                        if let Some(keys) = job.and_then(|j| j.events.as_ref()) {
                            let at = now();
                            rows.retain(|r| {
                                schedule::meeting_key(r, at).is_some_and(|key| keys.contains(&key))
                            });
                            if rows.is_empty() {
                                return Err("The upcoming meeting changed or has started.");
                            }
                        }
                    }
                    counts.push(json!({"app":app,"count":rows.len()}));
                    for row in rows {
                        evidence.push(&app, row)
                    }
                }
                Err(_) if app == "googlecalendar" && job.is_some_and(|j| j.events.is_some()) => {
                    return Err("Could not read upcoming meetings.")
                }
                Err(message) => counts.push(json!({"app":app,"error":message})),
            }
        }
        if counts.len() != plan.sources.len() {
            return Err("MCP did not return all selected sources.");
        }
        matching(sources::available(store).await?, &plan.sources)?;
        if let Some(j) = job {
            evidence.focus(&j.config.instructions, j.config.briefing);
        }
        let partial = counts.iter().any(|row| row.get("error").is_some());
        trace.push(json!({"step":"Sources","input":if job.is_some_and(|j|j.scheduled){"Scheduled or approved"}else{"Manual"},
            "output":format!("{} records",evidence.len()),"sources":counts,"ms":started.elapsed().as_millis(),"error":partial.then_some("Some sources failed.")}));
        let first_started = std::time::Instant::now();
        *self.status.lock().await = (plan.agent.reviewing(), None);
        let mut result = tokio::time::timeout(
            Duration::from_secs(100),
            evidence.extract(store.isolated(), plan.agent),
        )
        .await
        .unwrap_or(Err("The selected agent timed out. Run again."));
        matching(sources::available(store).await?, &plan.sources)?;
        let findings = |items: &Result<Vec<Suggestion>>| {
            items
                .as_ref()
                .map(|v| v.iter().map(|item| item.title.clone()).collect::<Vec<_>>())
                .unwrap_or_default()
        };
        let output = |items: &Result<Vec<Suggestion>>| {
            items
                .as_ref()
                .map(|v| format!("{} findings", v.len()))
                .unwrap_or_else(|_| "No result".into())
        };
        trace.push(json!({"step":"First pass","agent":plan.agent,"input":format!("{} records",evidence.len()),"output":output(&result),"findings":findings(&result),"error":result.as_ref().err(),"ms":first_started.elapsed().as_millis()}));
        let decision_started = std::time::Instant::now();
        // Forward only explicitly selected fields from validated suggestions.
        let second = job.and_then(|j| {
            let branch = j.config.branch.as_ref()?;
            let items = result.as_ref().ok()?;
            if branch.when.matches(items) {
                Some(&branch.profile)
            } else {
                branch.otherwise.as_ref()
            }
        });
        if let (Some(branch), Ok(items)) = (job.and_then(|j| j.config.branch.as_ref()), &result) {
            trace.push(json!({"step":"Condition","input":match branch.when{schedule::Condition::Risk=>"Risk found",schedule::Condition::Findings=>"Any findings",schedule::Condition::Empty=>"No findings"},
            "output":if branch.when.matches(items){"Matched"}else if second.is_some(){"Otherwise"}else{"Kept first result"},
            "ms":decision_started.elapsed().as_millis()}));
        }
        if let (Some(j), Some(profile)) = (job, second) {
            let second_started = std::time::Instant::now();
            let first_count = result.as_ref().map_or(0, Vec::len);
            if let (Ok(items), Some(branch)) = (&result, &j.config.branch) {
                evidence.map_findings(items, &branch.mapping);
            }
            evidence.focus(&profile.instructions, j.config.briefing);
            *self.status.lock().await = ("Running conditional agent", None);
            result = tokio::time::timeout(
                Duration::from_secs(100),
                evidence.extract(store.isolated(), profile.agent),
            )
            .await
            .unwrap_or(Err("The conditional agent timed out. Run again."));
            matching(sources::available(store).await?, &plan.sources)?;
            let fields = j
                .config
                .branch
                .as_ref()
                .map(|b| b.mapping.as_slice())
                .unwrap_or_default();
            let input = if fields.is_empty() {
                format!("{} records", evidence.len())
            } else {
                format!(
                    "{} records and {} mapped findings",
                    evidence.len(),
                    first_count
                )
            };
            trace.push(json!({"step":"Second pass","agent":profile.agent,"profile":profile.name,"input":input,"fields":fields,"output":output(&result),"findings":findings(&result),"error":result.as_ref().err(),"ms":second_started.elapsed().as_millis()}));
        }
        let output_started = std::time::Instant::now();
        let mut added = 0;
        for item in result.as_ref().into_iter().flatten() {
            if job.is_some_and(|j| j.config.briefing) {
                break;
            }
            if l.seen.contains(&item.id) || l.pending.iter().any(|p| p.id == item.id) {
                continue;
            }
            l.seen.insert(0, item.id.clone());
            l.pending.insert(0, item.clone());
            added += 1;
        }
        l.seen.truncate(500);
        if result.is_ok() {
            trace.push(json!({"step":"Output","input":output(&result),"output":if job.is_some_and(|j|j.config.briefing){"Briefing".to_owned()}else{format!("{added} added to review")},"ms":output_started.elapsed().as_millis()}));
        }
        let error = result.as_ref().err().copied();
        l.history.insert(0,json!({"at":now(),"automation":job.map(|j|&j.config.name),"automationId":job.map(|j|&j.id),"briefing":job.is_some_and(|j|j.config.briefing),"agent":plan.agent,"secondAgent":second.map(|p|p.agent),"secondProfile":second.map(|p|&p.name),"calendarDetails":plan.calendar_details,"sources":counts,"records":evidence.len(),"added":added,"error":error}));
        l.history.truncate(10);
        Ok(Report {
            trace,
            second_profile: second.map(|p| p.name.clone()),
            at: now(),
            error: error
                .or_else(|| partial.then_some("Some sources failed. Check AI sync history."))
                .map(String::from),
            added,
            items: result.unwrap_or_default(),
        })
    }
}
