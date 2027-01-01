//! A workflow visit may open many App Server turns. Keep receipts shared across
//! parallel snapshots, including when cancellation drops an in-flight read.
use super::agents::Role;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Receipt {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    auto: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    breakdown: Option<Breakdown>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    counters: Option<Breakdown>,
    role: Role,
    visit: Option<usize>,
    thread: String,
    turn: String,
    effort: Option<String>,
    tokens: Option<u64>,
    total: Option<u64>,
    complete: bool,
}

#[derive(Clone, Default, Debug)]
pub(crate) struct Ledger(Arc<Mutex<Vec<Receipt>>>);

impl Serialize for Ledger {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.lock().unwrap().serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for Ledger {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(Self(Arc::new(Mutex::new(Vec::deserialize(d)?))))
    }
}

impl Ledger {
    pub(super) fn empty(&self) -> bool {
        self.0.lock().unwrap().is_empty()
    }

    pub(super) fn track(&self, role: Role, visit: Option<usize>) -> Tracker {
        Tracker {
            ledger: self.clone(),
            role,
            visit,
            index: None,
            base: None,
            reset: false,
            selection: None,
            origin: None,
            invalid: false,
        }
    }

    // Direct discussions finish independently of the worker's board snapshot.
    pub(super) fn merge_discussions(&self, other: &Self) {
        if Arc::ptr_eq(&self.0, &other.0) {
            return;
        }
        let extra = other.0.lock().unwrap().clone();
        let mut rows = self.0.lock().unwrap();
        for entry in extra.into_iter().filter(|r| r.visit.is_none()) {
            if !rows
                .iter()
                .any(|r| r.thread == entry.thread && r.turn == entry.turn)
            {
                rows.push(entry);
            }
        }
    }
}

pub(crate) struct Tracker {
    ledger: Ledger,
    role: Role,
    visit: Option<usize>,
    index: Option<usize>,
    base: Option<u64>,
    reset: bool,
    selection: Option<(String, bool)>,
    origin: Option<Breakdown>,
    invalid: bool,
}

impl Tracker {
    // Sum verified per-turn deltas only. Cumulative thread totals can include
    // earlier visits, and discussions have no visit owner.
    pub(super) fn visit_tokens(&self) -> Option<u64> {
        let visit = self.visit?;
        self.ledger
            .0
            .lock()
            .unwrap()
            .iter()
            .filter(|r| r.role == self.role && r.visit == Some(visit))
            .filter_map(|r| r.tokens)
            .reduce(u64::saturating_add)
    }

    pub(crate) fn selection(&mut self, model: &str, auto: bool) {
        self.selection = Some((model.to_owned(), auto));
    }
    pub(crate) fn details(&mut self, counts: &serde_json::Value) {
        let Some(i) = self.index else { return };
        let mut rows = self.ledger.0.lock().unwrap();
        let row = &mut rows[i];
        let current = Breakdown::parse(counts).filter(|v| v.sum() == row.total);
        if let (Some(prev), Some(next)) = (row.counters.or(self.origin), current) {
            self.invalid |= next.delta(prev).is_none();
        }
        row.counters = current.filter(|_| !self.invalid);
        row.breakdown = row
            .counters
            .zip(self.origin)
            .and_then(|(new, old)| new.delta(old))
            .filter(|v| v.sum() == row.tokens);
    }

    pub(crate) fn previous(&self, thread: &str, turn: &str) -> Option<u64> {
        let rows = self.ledger.0.lock().unwrap();
        let last = rows.iter().rev().find(|r| r.thread == thread)?;
        if last.turn == turn && last.complete {
            last.total
        } else {
            None
        }
    }

    pub(crate) fn start(
        &mut self,
        thread: &str,
        turn: &str,
        effort: Option<&str>,
        base: Option<u64>,
    ) {
        let mut rows = self.ledger.0.lock().unwrap();
        self.index = None;
        if rows.iter().any(|r| r.thread == thread && r.turn == turn) {
            return;
        }
        self.index = Some(rows.len());
        self.base = base;
        self.reset = false;
        self.invalid = false;
        self.origin = match base {
            Some(0) => Some(Breakdown::default()),
            Some(_) => rows
                .iter()
                .rev()
                .find(|r| r.thread == thread)
                .filter(|r| r.complete && r.total == base)
                .and_then(|r| r.counters),
            None => None,
        };
        rows.push(Receipt {
            model: self.selection.as_ref().map(|v| v.0.clone()),
            auto: self.selection.as_ref().map(|v| v.1),
            breakdown: None,
            counters: None,
            role: self.role,
            visit: self.visit,
            thread: thread.into(),
            turn: turn.into(),
            effort: effort.map(str::to_owned),
            tokens: None,
            total: None,
            complete: false,
        });
    }

    pub(crate) fn update(&mut self, total: u64) {
        let Some(i) = self.index else { return };
        let mut rows = self.ledger.0.lock().unwrap();
        let row = &mut rows[i];
        self.reset |= row.total.or(self.base).is_some_and(|old| old > total);
        if self.reset {
            row.tokens = None;
            row.total = None;
        } else {
            row.total = Some(total);
            row.tokens = self.base.and_then(|base| total.checked_sub(base));
        }
    }

    pub(crate) fn complete(&self) {
        if let Some(i) = self.index {
            self.ledger.0.lock().unwrap()[i].complete = true;
        }
    }
}

// Saved conversations do not create visits. Snapshot their baseline privately;
// merge only newly received rows under the same locks as worker settlement.
pub(crate) struct Discussion {
    factory: super::Factory,
    runtime: super::Runtime,
    run: Option<String>,
    chat: Option<String>,
    ledger: Ledger,
    offset: usize,
    saved: bool,
}

impl super::Board {
    // The first Intake message can enqueue its own task. Once identified, bind
    // to the stable submission ID even if the chat is subsequently reused.
    pub(super) fn discussion_owner(
        &self,
        id: Option<&str>,
        chat: Option<&str>,
    ) -> Option<(&str, &Ledger, &super::agents::Profiles)> {
        let matches = |key: &str, origin: Option<&str>| match id {
            Some(id) => key == id,
            None => chat.is_some() && origin == chat,
        };
        self.runs
            .iter()
            .find(|r| {
                r.stage != super::Stage::Discarded && matches(&r.id, r.triage_chat.as_deref())
            })
            .map(|r| (r.id.as_str(), &r.usage, &r.profiles))
            .or_else(|| {
                self.queue
                    .iter()
                    .find(|q| matches(&q.id, q.triage_chat.as_deref()))
                    .map(|q| (q.id.as_str(), &q.usage, &q.profiles))
            })
    }
}

impl super::View {
    pub(crate) fn discussion(
        &self,
        factory: super::Factory,
        runtime: super::Runtime,
        id: Option<&str>,
        chat: Option<&str>,
    ) -> Discussion {
        let owner = self.board.discussion_owner(id, chat);
        let rows = owner
            .map(|(_, ledger, _)| ledger.0.lock().unwrap().clone())
            .unwrap_or_default();
        Discussion {
            factory,
            runtime,
            run: owner.map(|(key, _, _)| key).or(id).map(str::to_owned),
            chat: chat.map(str::to_owned),
            offset: rows.len(),
            ledger: Ledger(Arc::new(Mutex::new(rows))),
            saved: false,
        }
    }
}

impl Discussion {
    pub(super) fn tracker(&self, role: Role) -> Tracker {
        self.ledger.track(role, None)
    }

    pub(crate) fn intake(&self) -> Tracker {
        self.tracker(Role::Intake)
    }

    fn checkpoint(&mut self) -> Option<tokio::task::JoinHandle<()>> {
        if self.saved {
            return None;
        }
        self.saved = true;
        let extra = self.ledger.0.lock().unwrap()[self.offset..].to_vec();
        if extra.is_empty() {
            return None;
        }
        let factory = self.factory.clone();
        let runtime = self.runtime.clone();
        let id = self.run.clone();
        let chat = self.chat.clone();
        Some(tokio::spawn(async move {
            let _writer = runtime.writer.lock().await;
            let _guard = factory.0.lock().await;
            let additions = Ledger(Arc::new(Mutex::new(extra)));
            for _ in 0..3 {
                let Ok(mut view) = super::load(&runtime.store).await else {
                    continue;
                };
                let Some((_, ledger, _)) =
                    view.board.discussion_owner(id.as_deref(), chat.as_deref())
                else {
                    return;
                };
                ledger.merge_discussions(&additions);
                if super::save(&runtime.store, &mut view).await.is_ok() {
                    return;
                }
            }
        }))
    }

    pub(crate) async fn finish(&mut self) {
        if let Some(save) = self.checkpoint() {
            let _ = save.await;
        }
    }
}

impl Drop for Discussion {
    fn drop(&mut self) {
        // A disconnected response drops the stream mid-read.
        drop(self.checkpoint());
    }
}

// Cached input is a subset of input. Reasoning is already in output.
#[derive(Default, Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
struct Breakdown {
    cached: u64,
    uncached: u64,
    output: u64,
}
impl Breakdown {
    fn parse(v: &serde_json::Value) -> Option<Self> {
        let cached = v["cachedInputTokens"].as_u64()?;
        Some(Self {
            cached,
            uncached: v["inputTokens"].as_u64()?.checked_sub(cached)?,
            output: v["outputTokens"].as_u64()?,
        })
    }
    fn sum(self) -> Option<u64> {
        self.cached
            .checked_add(self.uncached)?
            .checked_add(self.output)
    }
    fn delta(self, base: Self) -> Option<Self> {
        Some(Self {
            cached: self.cached.checked_sub(base.cached)?,
            uncached: self.uncached.checked_sub(base.uncached)?,
            output: self.output.checked_sub(base.output)?,
        })
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct Usage {
    role: Role,
    visit: Option<usize>,
    model: Option<String>,
    effort: Option<String>,
    auto: Option<bool>,
    tokens: Option<u64>,
    breakdown: Option<Breakdown>,
    complete: bool,
}

impl Ledger {
    pub(super) fn metrics(&self) -> Vec<Usage> {
        let rows = self.0.lock().unwrap();
        let mut seen = std::collections::BTreeSet::new();
        rows.iter()
            .filter(|r| seen.insert((&r.thread, &r.turn)))
            .map(|r| Usage {
                role: r.role,
                visit: r.visit,
                model: r.model.clone(),
                effort: r.effort.clone(),
                auto: r.auto,
                tokens: r.tokens,
                breakdown: r.breakdown,
                complete: r.complete,
            })
            .collect()
    }
}

#[test]
fn token_mix_uses_verified_deltas_and_keeps_reset_or_missing_counts_unknown() {
    let ledger = Ledger::default();
    for (i, (total, input, cached, output)) in [
        (150, 120, 80, 30),
        (205, 170, 120, 35),
        (225, 180, 200, 45),
        (3, 2, 1, 1),
    ]
    .into_iter()
    .enumerate()
    {
        let mut t = ledger.track(Role::Coding, Some(i));
        t.selection("astra", true);
        let base = if i == 0 {
            Some(0)
        } else {
            t.previous("t", &i.to_string())
        };
        t.start("t", &(i + 1).to_string(), Some("high"), base);
        t.update(total);
        t.details(&serde_json::json!({"inputTokens":input,"cachedInputTokens":cached,"outputTokens":output,"reasoningOutputTokens":1}));
        t.complete();
    }
    let rows = ledger.metrics();
    assert_eq!(
        rows[1].breakdown,
        Some(Breakdown {
            cached: 40,
            uncached: 10,
            output: 5
        })
    );
    assert_eq!(rows[1].auto, Some(true));
    assert!(rows[2].breakdown.is_none() && rows[3].tokens.is_none());
}
