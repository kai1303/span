// Store the approved exception separately from the user's original stage choice.
// Only the matching switch follows a submission into its immutable run snapshot.
use super::{
    agents::{self, Profiles, Role},
    profiles::{self, Applied, Name, Settings},
    Board, Check, Run,
};
use crate::{
    agent_models,
    agents::Agent,
    model::{Outcome, Problem},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

pub(super) fn repository(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))[..16].into()
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Choice {
    model: String,
    effort: String,
}
impl Choice {
    fn valid(&self) -> bool {
        self.model.starts_with("gpt-")
            && agent_models::valid(Agent::Codex, &self.model)
            && matches!(
                self.effort.as_str(),
                "minimal" | "low" | "medium" | "high" | "xhigh"
            )
    }
    fn matches(&self, p: &agents::Profile) -> bool {
        p.provider.unwrap_or_default() == Agent::Codex
            && p.model == self.model
            && p.effort == self.effort
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Switch {
    from: Choice,
    to: Choice,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Rule {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rollout_id: Option<String>,
    repository: String,
    profile: Name,
    check: Check,
    spec_kit: bool,
    role: Role,
    share: u8,
    route: Switch,
}

// Record the decision for both groups before any outcomes are known. A
// fallback stays in the selected group even if the first model never starts.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Assignment {
    rollout_id: String,
    selected: bool,
    share: u8,
    route: Switch,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Fallback {
    ModelUnavailable,
    EffortUnavailable,
    FailedChecks,
    Repair,
    ReviewRetry,
    TestingRetry,
    PreviousFallback,
}

impl Rule {
    fn same_scope(&self, other: &Self) -> bool {
        self.repository == other.repository
            && self.profile == other.profile
            && self.check == other.check
            && self.spec_kit == other.spec_kit
            && self.role == other.role
    }
    fn matches(&self, profiles: &Profiles) -> bool {
        self.role != Role::Delivery
            && !(matches!(self.role, Role::Coding | Role::Testing) && profiles::shared(profiles))
            && profiles
                .get(&self.role)
                .is_some_and(|p| self.route.from.matches(p))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, tag = "action", rename_all = "camelCase")]
pub(super) enum Approval {
    Apply { rules: Vec<Rule> },
    Remove { rules: Vec<Rule> },
}
impl Approval {
    pub(super) fn save(self, board: &mut Board) -> Outcome<()> {
        let mut next = board.factory_profiles.routing.clone();
        let apply = matches!(self, Self::Apply { .. });
        let (Self::Apply { rules } | Self::Remove { rules }) = self;
        if rules.is_empty() || rules.len() > 32 {
            return Err(Problem::invalid(
                "Select up to 32 routing changes at a time.",
            ));
        }
        for mut rule in rules {
            if !apply {
                let index = next
                    .iter()
                    .position(|r| r == &rule)
                    .ok_or_else(|| Problem(409, "Routing changed. Refresh Metrics.".into()))?;
                next.remove(index);
                continue;
            }
            if !matches!(rule.share, 25 | 50 | 100)
                || !rule.route.from.valid()
                || !rule.route.to.valid()
                || rule.route.from == rule.route.to
                || next.len() >= 128
            {
                return Err(Problem::invalid(
                    "Check the route, rollout share and stage models.",
                ));
            }
            let mut profiles = agents::submission_profiles(&board.profiles);
            let applied = board.factory_profiles.resolve("", Some(rule.profile));
            board.factory_profiles.configure(&applied, &mut profiles);
            if !rule.matches(&profiles)
                || next.iter().any(|r| r.same_scope(&rule))
                || !board.repositories.iter().any(|path| {
                    repository(board.origins.get(path).unwrap_or(path)) == rule.repository
                })
            {
                return Err(Problem(
                    409,
                    "The repository, stage model or approved route changed. Refresh Metrics."
                        .into(),
                ));
            }
            rule.rollout_id = Some(Uuid::new_v4().to_string());
            next.push(rule);
        }
        board.factory_profiles.routing = next;
        Ok(())
    }
}

impl Settings {
    pub(super) fn route(
        &self,
        applied: &mut Applied,
        profiles: &Profiles,
        repo: &str,
        check: Check,
        spec_kit: bool,
        id: Uuid,
    ) {
        if self.routing.is_empty() {
            return;
        }
        let key = repository(repo);
        // The first byte of the v4 submission ID is random. Sample once per task,
        // never again on promotion, recovery, stage transition or retry.
        let bucket = (id.as_bytes()[0] % 4) * 25;
        for rule in &self.routing {
            if rule.repository == key
                && rule.profile == applied.name
                && rule.check == check
                && rule.spec_kit == spec_kit
                && rule.matches(profiles)
            {
                let selected = bucket < rule.share;
                applied.assignments.insert(
                    rule.role,
                    Assignment {
                        rollout_id: rule.rollout_id.clone().unwrap_or_else(|| "legacy".into()),
                        selected,
                        share: rule.share,
                        route: rule.route.clone(),
                    },
                );
                if selected {
                    applied.routing.insert(rule.role, rule.route.clone());
                }
            }
        }
    }
}

impl Run {
    pub(super) fn recommended(&self, role: Role) -> Option<agents::Profile> {
        let switch = self.factory_profile.as_ref()?.routing.get(&role)?;
        let mut p = self.profiles.get(&role)?.clone();
        // A later explicit user selection always takes precedence.
        if !switch.from.matches(&p) || self.implementation(role) || role == Role::Delivery {
            return None;
        }
        p.model.clone_from(&switch.to.model);
        p.effort.clone_from(&switch.to.effort);
        Some(p)
    }

    pub(super) fn fallback_reason(&self, role: Role, failed: bool) -> Option<Fallback> {
        if failed {
            return Some(Fallback::FailedChecks);
        }
        if !self.repairs.is_empty() {
            return Some(Fallback::Repair);
        }
        self.turns
            .iter()
            .rev()
            .skip(1)
            .filter(|t| t.role == role && !t.discussion)
            .find_map(|t| {
                if t.routing_fallback {
                    Some(Fallback::PreviousFallback)
                } else if role == Role::Review {
                    Some(Fallback::ReviewRetry)
                } else if role == Role::Testing && !t.test_plan {
                    Some(Fallback::TestingRetry)
                } else {
                    None
                }
            })
    }

    pub(super) fn fallback(&mut self, role: Role, reason: Fallback) {
        if let Some(turn) = self.turns.last_mut().filter(|t| t.role == role) {
            turn.routing_fallback = true;
            turn.routing_reason = Some(reason);
        }
        if let Some(p) = self.profiles.get(&role) {
            self.event(&format!(
                "{role:?} fallback · using {} at {} effort",
                p.model, p.effort
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn rule() -> Rule {
        serde_json::from_value(json!({
            "role":"intake","repository":repository("/sample"),"profile":"quality",
            "check":"auto","specKit":true,"share":25,
            "route":{"from":{"model":"gpt-6.3-astra","effort":"high"},
            "to":{"model":"gpt-5.6-luna","effort":"medium"}}
        }))
        .unwrap()
    }
    fn board() -> Board {
        let mut board = Board::default();
        board.repositories.push("/sample".into());
        board
    }
    fn approve(board: &mut Board, rules: Vec<Rule>) -> Outcome<()> {
        let update: agents::Update =
            serde_json::from_value(json!({"routingApproval":{"action":"apply","rules":rules}}))
                .unwrap();
        update.save(board)
    }
    fn submit(board: &Board, repo: &str, check: Check, spec: bool, bucket: u8) -> Run {
        let mut run = super::super::tests::run(repo.to_string());
        let mut applied = board.factory_profiles.resolve(repo, Some(Name::Quality));
        run.profiles = agents::submission_profiles(&board.profiles);
        board
            .factory_profiles
            .configure(&applied, &mut run.profiles);
        board.factory_profiles.route(
            &mut applied,
            &run.profiles,
            repo,
            check,
            spec,
            Uuid::from_bytes([bucket; 16]),
        );
        run.factory_profile = Some(applied);
        run
    }
    #[test]
    fn approval_is_atomic_scoped_and_snapshotted() {
        let mut board = board();
        assert!(approve(&mut board, vec![rule(), rule()]).is_err());
        assert!(board.factory_profiles.routing.is_empty());
        let before = submit(&board, "/sample", Check::Auto, true, 0);
        approve(&mut board, vec![rule()]).unwrap();
        let board: Board = serde_json::from_value(serde_json::to_value(board).unwrap()).unwrap();
        for row in [
            before,
            submit(&board, "/other", Check::Auto, true, 0),
            submit(&board, "/sample", Check::Patch, true, 0),
            submit(&board, "/sample", Check::Auto, false, 0),
            submit(&board, "/sample", Check::Auto, true, 1),
        ] {
            assert!(row.recommended(Role::Intake).is_none());
        }
        let mut row = submit(&board, "/sample", Check::Auto, true, 0);
        let mut board = board;
        Approval::Remove {
            rules: board.factory_profiles.routing.clone(),
        }
        .save(&mut board)
        .unwrap();
        assert!(submit(&board, "/sample", Check::Auto, true, 0)
            .recommended(Role::Intake)
            .is_none());
        assert_eq!(row.recommended(Role::Intake).unwrap().model, "gpt-5.6-luna");
        assert_eq!(row.profiles[&Role::Intake].model, "gpt-6.3-astra");
        row.profiles.get_mut(&Role::Intake).unwrap().effort = "low".into();
        assert!(row.recommended(Role::Intake).is_none());
    }
    #[test]
    fn metrics_keep_the_original_assignment_and_first_fallback_across_rollback() {
        let mut board = board();
        approve(&mut board, vec![rule()]).unwrap();
        let mut switched = submit(&board, "/sample", Check::Auto, true, 0);
        let control = submit(&board, "/sample", Check::Auto, true, 2);
        switched.begin(Role::Intake, "private input");
        switched.fallback(Role::Intake, Fallback::ModelUnavailable);
        switched.finish_turn("private answer");
        let old = board.factory_profiles.routing.clone();
        Approval::Remove { rules: old.clone() }
            .save(&mut board)
            .unwrap();
        approve(&mut board, vec![rule()]).unwrap();
        assert_ne!(old, board.factory_profiles.routing);
        assert!(Approval::Remove { rules: old }.save(&mut board).is_err());
        let snapshot =
            |row: &Run| serde_json::to_value(super::super::metrics::Snapshot::from(row)).unwrap();
        let a = snapshot(&switched);
        let b = snapshot(&control);
        let selected = &a["factoryProfile"]["assignments"]["intake"];
        let baseline = &b["factoryProfile"]["assignments"]["intake"];
        assert_eq!(selected["selected"], true);
        assert_eq!(baseline["selected"], false);
        assert_eq!(selected["rolloutId"], baseline["rolloutId"]);
        assert_eq!(selected["share"], 25);
        assert_eq!(a["turns"][0]["routingReason"], "modelUnavailable");
        assert!(!a.to_string().contains("private"));
    }
    #[test]
    fn reject_unapproved_scope_or_unsafe_target() {
        let mut board = board();
        for role in [Role::Delivery, Role::Coding, Role::Testing, Role::Review] {
            assert!(approve(&mut board, vec![Rule { role, ..rule() }]).is_err());
        }
        assert!(approve(
            &mut board,
            vec![Rule {
                share: 90,
                ..rule()
            }]
        )
        .is_err());
        let mut invalid = rule();
        invalid.route.to.model = "invalid/selection".into();
        assert!(approve(&mut board, vec![invalid]).is_err());
        let bypass: agents::Update =
            serde_json::from_value(json!({"factoryProfiles":{"routing":[rule()]}})).unwrap();
        assert!(bypass.save(&mut board).is_err());
        assert!(board.factory_profiles.routing.is_empty());
    }
    #[test]
    fn ordinary_intake_continues_but_retries_and_repairs_fall_back() {
        let mut board = board();
        approve(&mut board, vec![rule()]).unwrap();
        let mut row = submit(&board, "/sample", Check::Auto, true, 0);
        row.begin(Role::Intake, "plan");
        row.finish_turn("plan");
        row.begin(Role::Intake, "tasks");
        assert_eq!(row.fallback_reason(Role::Intake, false), None);
        assert_eq!(
            row.fallback_reason(Role::Intake, true),
            Some(Fallback::FailedChecks)
        );
        row.fallback(Role::Intake, Fallback::FailedChecks);
        row.finish_turn("tasks");
        row.begin(Role::Intake, "adjust");
        assert_eq!(
            row.fallback_reason(Role::Intake, false),
            Some(Fallback::PreviousFallback)
        );
        assert!(row.events.last().unwrap().contains("gpt-6.3-astra"));
        row.finish_turn("ok");
        row.begin(Role::Review, "review");
        assert_eq!(row.fallback_reason(Role::Review, false), None);
        row.finish_turn("failed");
        row.begin(Role::Review, "retry");
        assert_eq!(
            row.fallback_reason(Role::Review, false),
            Some(Fallback::ReviewRetry)
        );
        row.finish_turn("repair");
        super::super::repair::next(&mut row, "repair".into()).unwrap();
        assert_eq!(
            row.fallback_reason(Role::Coding, false),
            Some(Fallback::Repair)
        );
    }
}
