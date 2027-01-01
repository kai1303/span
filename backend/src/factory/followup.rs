// Live input targets one specific turn. A saved visit can only answer read-only
// questions here. Reopening the editable candidate goes through Factory::change.
use super::{agents::Role, tools::Tools, Run, Stage, View};
use crate::{
    agents::Agent,
    codex::{FactoryThread, FactoryTurn, Session},
    model::{Outcome, Problem},
    store::Store,
};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Question {
    role: Role,
    attempt: usize,
    question: String,
    quote: Option<String>,
    history: Vec<Exchange>,
    model: Option<String>,
    effort: Option<String>,
    skill: Option<crate::agent_skills::Selection>,
}
#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Exchange {
    question: String,
    answer: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Direction {
    role: Role,
    attempt: usize,
    started: i64,
    question: String,
}

pub struct Followup {
    role: Role,
    pub(super) turn: FactoryTurn<'static>,
    prompt: serde_json::Value,
    discussion: Option<String>,
}
impl View {
    pub(crate) fn intake_selection(
        &self,
        id: Option<&str>,
        chat: &str,
        model: Option<String>,
        effort: Option<String>,
        requested: Option<super::profiles::Name>,
    ) -> Outcome<(Option<String>, Option<String>)> {
        let mut profile = match self.board.discussion_owner(id, Some(chat)) {
            Some((_, _, profiles)) => profiles.get(&Role::Intake).cloned().unwrap_or_default(),
            None => super::agents::new_profiles(&self.board.profiles)
                .remove(&Role::Intake)
                .unwrap_or_default(),
        };
        profile.select(model, effort)?;
        if self.board.discussion_owner(id, Some(chat)).is_none() {
            let settings = &self.board.factory_profiles;
            settings.intake(settings.resolve("", requested).name, &mut profile);
        }
        let options = profile.options();
        // Session::triage resolves Auto against the selected model's catalog.
        let level = if profile.effort == "auto" {
            Some(profile.effort)
        } else {
            options.effort
        };
        Ok((options.model, level))
    }

    // Only the server can select which stored evidence accompanies a conversation.
    pub(crate) fn triage_context(
        &self,
        chat: &str,
        requested: Option<&str>,
    ) -> Outcome<Option<serde_json::Value>> {
        let found = self.board.runs.iter().find(|run| {
            if run.stage == Stage::Discarded || requested.is_some_and(|id| run.id != id) {
                return false;
            }
            if let Some(owner) = &run.triage_chat {
                return owner == chat;
            }
            // Existing visits use Span's deterministic visitChatId (order zero).
            requested.is_some()
                && super::valid_chat(&run.id)
                && chat == format!("{}8{}00", &run.id[..14], &run.id[15..34])
        });
        let Some(run) = found else {
            return if requested.is_some() {
                Err(super::missing())
            } else {
                Ok(None)
            };
        };
        let latest = run.turns.iter().rev().find(|turn| turn.triage_reply);
        let mut data = run.intake_context(latest);
        data["session"] = json!(run.id);
        data["currentStage"] = json!(run.stage);
        Ok(Some(data))
    }

    pub async fn steer(&self, id: &str, input: Direction, version: u64) -> Outcome<()> {
        let text = input.question.trim();
        if text.is_empty() || text.chars().count() > 12000 {
            return Err(Problem::invalid("Enter a message up to 12,000 characters."));
        }
        let turn = self
            .board
            .runs
            .iter()
            .find(|r| r.id == id && self.version == version)
            .and_then(|r| {
                r.turns
                    .iter()
                    .rev()
                    .find(|t| t.role == input.role && t.attempt == input.attempt)
            })
            .filter(|t| t.started == input.started)
            .and_then(|t| t.steering.as_ref())
            .ok_or_else(|| {
                Problem(
                    409,
                    "The turn has changed. Check the conversation before sending again.".into(),
                )
            })?;
        turn.send(text.to_owned())
            .await
            .map_err(|e| Problem(409, e.into()))
    }

    pub fn followup(&self, id: &str, q: Question) -> Outcome<Followup> {
        if q.question.trim().is_empty()
            || q.question.chars().count() > 12000
            || q.history.len() > 3
            || q.skill
                .as_ref()
                .is_some_and(|s| s.agent != Agent::Codex || !s.valid())
        {
            return Err(Problem::invalid("Invalid factory question."));
        }
        let run = self
            .board
            .runs
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(super::missing)?;
        let visit = run
            .turns
            .iter()
            .rev()
            .find(|v| v.role == q.role && v.attempt == q.attempt);
        let intake = q.role == Role::Intake && q.attempt == 0;
        if run.stage == Stage::Discarded || (visit.is_none() && !intake) {
            return Err(super::missing());
        }
        if visit.is_some_and(|v| v.elapsed_ms.is_none()) {
            return Err(Problem(
                409,
                "Send input to the active turn instead.".into(),
            ));
        }
        // A read-only question on the coordinator uses the saved report. Only the
        // owning worker can resume its writable thread via continuation.
        let mut profile = run.profiles.get(&q.role).cloned().unwrap_or_default();
        let independent = q.role == Role::Review && profile.claude();
        let off_host = independent || (run.worker_key.is_some() && !intake);
        let thread = visit
            .filter(|_| !off_host)
            .and_then(|v| v.thread_id.as_deref());
        if thread.is_none() && !intake && !off_host && !visit.is_some_and(|t| t.automated) {
            return Err(Problem(
                409,
                "This visit predates saved Codex threads. Its transcript is read-only.".into(),
            ));
        }
        if independent {
            // Questions about the saved report are read-only Codex discussions.
            profile.provider = None;
            profile.model.clear();
            profile.effort.clear();
        }
        if !run.implementation(q.role) {
            profile.select(q.model, q.effort)?;
        }
        let mut options = profile.options();
        if q.skill.is_some() {
            options.skill = q.skill;
        }
        let mut tools = Tools::new(run, q.role, &profile, std::path::Path::new(""));
        tools.read_only(visit);
        tools.tracker = None;
        let instructions = super::prompts::followup(q.role, &profile);
        let mut prompt = json!({"phase":"followup","question":q.question,"quote":q.quote,"currentStage":run.stage});
        let discussion = thread.is_none().then(|| {
            if !intake {
                prompt["report"] = json!(visit.map(|t| &t.output));
                return format!(
                    "factory/automated-discussion-v1/{}/{:?}/{}/{}",
                    run.id,
                    q.role,
                    q.attempt,
                    visit.unwrap().started
                );
            }
            prompt["savedIntake"] = run.intake_context(visit);
            format!("factory/intake-discussion-v1/{}", run.id)
        });
        Ok(Followup {
            role: q.role,
            discussion,
            turn: FactoryTurn {
                name: run.worker_name(q.role, q.attempt),
                opening: None,
                thread: thread.map_or(FactoryThread::New, |id| {
                    FactoryThread::Resume(id.to_owned())
                }),
                catalog: None,
                root: None,
                instructions,
                factory_skill: None,
                schema: None,
                writable: false,
                options,
                tools,
            },
            prompt,
        })
    }
}
impl Run {
    fn intake_context(&self, visit: Option<&super::transcript::Turn>) -> serde_json::Value {
        // Reconstruct evidence, never an instruction to execute the stored task.
        let excerpt = |text: &str| {
            let clean = super::transcript::clean(text);
            if clean.len() > 16000 {
                format!("{}… [excerpt]", &clean[..clean.floor_char_boundary(16000)])
            } else {
                clean
            }
        };
        json!({
            "ticket":self.task, "title":excerpt(&self.title),
            "brief":self.spec_kit.as_ref().map(|k| excerpt(&k.discussion_brief())),
            "spec":self.spec_kit.as_ref().and_then(|k| k.discussion_spec()).map(excerpt),
            "design":self.spec_kit.as_ref().map(|kit|kit.discussion_state()),
            "approvedRevision":self.spec_kit.as_ref().and_then(|k|k.approved),
            "input":visit.map(|v|excerpt(&v.input)),
            "report":visit.map(|v|excerpt(&v.output)),
        })
    }
}

impl Followup {
    pub(crate) async fn open(
        mut self,
        store: &Store,
        usage: &super::usage::Discussion,
    ) -> Result<Session, &'static str> {
        self.turn.tools.tracker = Some(usage.tracker(self.role));
        let Some(key) = self.discussion else {
            return Session::factory(self.prompt, self.turn).await;
        };
        // Keep discussion threads separate from executable worker threads and board revisions.
        // Serialize first sends so two windows cannot create competing conversations.
        let _guard = crate::codex::reserve_thread(&key, true).await?;
        let (version, saved, _) = store
            .stream::<String>(&key)
            .await
            .map_err(|_| "Could not load this discussion.")?;
        if version > 0 {
            self.turn.thread = FactoryThread::Resume(saved);
            return Session::factory(self.prompt, self.turn).await;
        }
        let mut session = Session::factory(self.prompt, self.turn).await?;
        let (id, _) = session.factory_channel();
        store
            .commit_stream(&key, version, &id, &Default::default(), &Default::default())
            .await
            .map_err(|_| "Could not save the Codex discussion. Please try again.")?;
        Ok(session)
    }
}
