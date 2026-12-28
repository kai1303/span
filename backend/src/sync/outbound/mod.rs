mod departure;
mod invitation;
mod model;
mod providers;
#[cfg(test)]
mod tests;
use super::{now, oauth};
use crate::{
    model::{Outcome, Problem, Snapshot, Space},
    store::Store,
};
pub use model::Publish;
use model::{Choices, Job, Ledger, Link, Phase, Preview, Provider};
use providers::Failure;
use serde_json::{json, Value};
use std::sync::Arc;
use tokio::sync::Mutex;
const STREAM: &str = "outbound/v1";
const MEET_SCOPE: &str = "https://www.googleapis.com/auth/meetings.space.created";
const SCOPES:&str="https://www.googleapis.com/auth/calendar.events.owned https://www.googleapis.com/auth/calendar.calendarlist.readonly";

#[derive(Clone)]
pub struct Service {
    store: Store,
    gate: Arc<Mutex<()>>,
}
fn record<'a>(snapshot: &'a Snapshot, id: &str) -> Outcome<&'a Value> {
    snapshot
        .data
        .items
        .iter()
        .find(|r| r["id"] == id)
        .ok_or(Problem(404, "Saved record not found.".into()))
}
impl Service {
    pub fn start(store: Store) -> Self {
        let service = Self {
            store,
            gate: Arc::default(),
        };
        if !service.store.isolated() {
            let worker = service.clone();
            let startup = worker.gate.clone().try_lock_owned().expect("new queue");
            tokio::spawn(async move {
                let _guard = startup;
                if worker.recover().await.is_err() {
                    eprintln!("Unable to recover outbound queue. Check ClickHouse.");
                }
            });
        }
        service
    }
    async fn load(&self) -> Outcome<(u64, Ledger)> {
        let (v, ledger, _) = self.store.stream(STREAM).await?;
        Ok((v, ledger))
    }
    async fn save(&self, v: u64, ledger: &Ledger) -> Outcome<()> {
        self.store
            .commit_stream(STREAM, v, ledger, &Default::default(), &Default::default())
            .await
    }
    async fn recover(&self) -> Outcome<()> {
        let (v, mut ledger) = self.load().await?;
        let mut changes = vec![];
        for job in ledger.jobs.iter_mut().filter(|j| j.phase.active()) {
            // A restart cannot establish whether an in-flight mutation was accepted.
            if job.phase == Phase::Sending {
                job.phase = Phase::Uncertain;
                job.message =
                    "Delivery interrupted. Check the provider before taking further action.".into()
            } else {
                job.phase = Phase::Failed;
                job.message = "Publishing interrupted before sending. Review and retry.".into()
            }
            job.at = now();
            changes.push(job.clone())
        }
        if !changes.is_empty() {
            for job in changes {
                ledger.log(&job)
            }
            self.save(v, &ledger).await?;
        }
        Ok(())
    }
    pub async fn read(&self, snapshot: &Snapshot, id: Option<&str>) -> Outcome<Value> {
        let (v, ledger) = self.load().await?;
        let mut result = json!({"version":v});
        let relevant = ledger
            .jobs
            .iter()
            .filter(|j| id.map_or(j.phase.active(), |id| id == j.record));
        if let Some(id) = id {
            let row = record(snapshot, id)?;
            if row["kind"] == "person" {
                let choices = Choices::load(&self.store, row).await?;
                result["gmail"] = json!(choices.gmail);
                if matches!(self.store.role, crate::store::Role::Manager) {
                    result["departures"] = json!(departure::messages(row));
                }
                result["jobs"] = Value::Array(relevant.map(Job::public).collect());
                return Ok(result);
            }
            let preview = Preview::build(row, false)?;
            result["choices"] = json!(Choices::load(&self.store, row).await?);
            result["preview"] = json!(preview);
            result["kind"] = row["kind"].clone();
            result["tooLong"] = json!(
                row["kind"] != "meeting" && row["body"].as_str().is_some_and(|s| s.len() > 16000)
            );
            let full = Preview::build(row, true).ok();
            result["jobs"] = Value::Array(
                relevant
                    .map(|job| {
                        let mut entry = job.public();
                        let selected = if job.description {
                            full.as_ref()
                        } else {
                            Some(&preview)
                        };
                        entry["unchanged"] = json!(
                            job.phase == Phase::Sent
                                && (job.provider == Provider::GoogleMeet
                                    || selected
                                        .is_some_and(|p| p.fingerprint() == job.fingerprint))
                        );
                        entry
                    })
                    .collect(),
            );
            result["body"] = json!(full.and_then(|p| p.description));
        } else {
            result["jobs"] = Value::Array(relevant.map(Job::public).collect());
            result["history"] = json!(ledger.history);
        }
        Ok(result)
    }
    pub async fn publish(&self, snapshot: &Snapshot, id: &str, request: Publish) -> Outcome<Value> {
        #[cfg(not(test))]
        if self.store.isolated() {
            return Err(Problem(
                403,
                "Publishing is disabled in test workspaces.".into(),
            ));
        }
        let row = record(snapshot, id)?;
        if let Some(departure) = request.departure {
            if !matches!(self.store.role, crate::store::Role::Manager) {
                return Err(Problem(
                    403,
                    "Open the manager workspace for offboarding.".into(),
                ));
            }
            departure.confirm(row, &request)?;
        }
        let invite = (request.departure.is_none() && row["kind"] == "person")
            .then(|| invitation::Mail::confirmed(&request))
            .transpose()?;
        if invite.is_none()
            && request.departure.is_none()
            && Preview::build(row, request.preview.description.is_some())? != request.preview
        {
            return Err(Problem(
                412,
                "Preview changed. Review the saved version.".into(),
            ));
        }
        if request.provider == Provider::Slack
            && request.preview.description.as_ref().is_some_and(|d| {
                d.chars().count() + 2 + request.preview.title.chars().count() > 3000
            })
        {
            return Err(Problem::invalid("Slack messages must fit in 3,000 characters. Shorten the task description or omit it."));
        }
        if request.provider == Provider::PagerDuty
            && request.preview.description.as_ref().is_some_and(|text| {
                text.chars().count() + request.preview.title.chars().count() + 40 > 2000
            })
        {
            return Err(Problem::invalid(
                "Limit the incident note to 2,000 characters including its timestamp.",
            ));
        }
        if request.provider == Provider::Jira && request.preview.title.chars().count() > 255 {
            return Err(Problem::invalid(
                "Jira summaries allow up to 255 characters.",
            ));
        }
        let choices = Choices::load(&self.store, row).await?;
        let binding = choices.binding(request.provider, &request.target)?;
        let _guard = self.gate.lock().await;
        let (v, mut ledger) = self.load().await?;
        if request.version != v {
            return Err(Problem(
                412,
                "Delivery status changed. Refresh and retry.".into(),
            ));
        }
        let job = ledger.enqueue(id, request, binding)?;
        let scope = match job.provider {
            Provider::GoogleCalendar => Some(SCOPES),
            Provider::GoogleMeet => Some(MEET_SCOPE),
            Provider::Gmail if job.target.starts_with("send:")=>Some("https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.metadata"),
            Provider::Gmail =>Some("https://www.googleapis.com/auth/gmail.compose"),
            Provider::GoogleDrive => Some("https://www.googleapis.com/auth/drive.file"),
            _ => None,
        };
        let login =
            if let Some(scopes) = scope.filter(|_| !self.store.isolated()) {
                Some(oauth::Login::once(scopes).await.map_err(|_| {
                    Problem::invalid("Check your Google Desktop OAuth configuration.")
                })?)
            } else {
                None
            };
        self.save(v, &ledger).await?;
        let response = json!({"id":job.id,"url":login.as_ref().map(oauth::Login::url)});
        let service = self.clone();
        tokio::spawn(async move {
            let result = service.run(&job, login, invite.as_ref()).await;
            if service.finish(&job.id, result).await.is_err() {
                eprintln!("Could not record outbound result. Check the provider before retrying.")
            }
        });
        Ok(response)
    }
    async fn verify(
        &self,
        job: &Job,
        invite: Option<&invitation::Mail>,
    ) -> Result<(Preview, Choices), Failure> {
        let local = || Failure::Rejected("Unable to verify the saved record and connection.");
        let snapshot = self
            .store
            .read(Space::Personal)
            .await
            .map_err(|_| local())?;
        let row = record(&snapshot, &job.record).map_err(|_| local())?;
        let preview = match invite {
            Some(mail) if row["kind"] == "person" => mail.verify(&job.record).await?,
            Some(_) => return Err(local()),
            None => match job.departure {
                Some(kind) => kind.preview(row).ok_or_else(local)?,
                None => Preview::build(row, job.description).map_err(|_| local())?,
            },
        };
        if preview.fingerprint() != job.fingerprint {
            return Err(Failure::Rejected(
                "The record changed. Review and publish again.",
            ));
        }
        let choices = Choices::load(&self.store, row).await.map_err(|_| local())?;
        if choices.binding(job.provider, &job.target).ok().as_ref() != Some(&job.binding) {
            return Err(Failure::Rejected("The connection changed or was paused."));
        }
        Ok((preview, choices))
    }
    async fn run(
        &self,
        job: &Job,
        login: Option<oauth::Login>,
        invite: Option<&invitation::Mail>,
    ) -> Result<Link, Failure> {
        let access = if let Some(auth) = login {
            Some(
                auth.exchange()
                    .await
                    .map_err(|_| Failure::Rejected("Google sign-in failed or timed out."))?
                    .0,
            )
        } else {
            None
        };
        let local = || Failure::Rejected("Unable to verify the saved record and connection.");
        let (preview, choices) = self.verify(job, invite).await?;
        let http = super::google::http().map_err(|_| local())?;
        let ready = if self.store.isolated() {
            None
        } else {
            let prepared = providers::prepare(self.store.role, &http, job, choices, access).await?;
            // The record or connection may have changed during a Keychain prompt or network request.
            self.verify(job, invite).await?;
            Some(prepared)
        };
        {
            let _guard = self.gate.lock().await;
            let (v, mut ledger) = self.load().await.map_err(|_| local())?;
            let current = ledger
                .jobs
                .iter_mut()
                .find(|j| j.id == job.id && matches!(j.phase, Phase::Queued | Phase::Authorizing))
                .ok_or_else(local)?;
            current.phase = Phase::Sending;
            current.at = now();
            self.save(v, &ledger).await.map_err(|_| local())?;
        }
        #[cfg(test)]
        if self.store.isolated() {
            return tests::deliver(job, &preview);
        }
        providers::deliver(
            self.store.role,
            &http,
            job,
            preview,
            ready.ok_or_else(local)?,
        )
        .await
    }
    async fn finish(&self, id: &str, result: Result<Link, Failure>) -> Outcome<()> {
        let _guard = self.gate.lock().await;
        let (v, mut ledger) = self.load().await?;
        let job = ledger
            .jobs
            .iter_mut()
            .find(|j| j.id == id)
            .ok_or_else(|| Problem::invalid("Unknown delivery."))?;
        job.at = now();
        match result {
            Ok(link) => {
                job.link = Some(link);
                job.conflict = None;
                job.phase = Phase::Sent;
            }
            Err(Failure::Rejected(msg)) => {
                job.phase = Phase::Failed;
                job.message = msg.into();
            }
            Err(Failure::Changed(stamp)) => {
                job.phase = Phase::Conflict;
                job.conflict = Some(stamp);
                job.message="The external item was edited. Inspect it before replacing the selected fields.".into();
            }
            Err(Failure::Uncertain) => {
                job.phase = Phase::Uncertain;
                job.message="The provider may have accepted this request. Check there. Automatic retries are blocked.".into();
            }
        }
        let entry = job.clone();
        ledger.log(&entry);
        self.save(v, &ledger).await
    }
}
