use crate::model::{Outcome, Problem};

#[derive(Debug)]
pub enum Resource<'a> {
    Workspace,
    WorkspaceActivity,
    TaskTransitions,
    OwnershipChanges,
    Reversals,
    Rejections,
    Scenarios,
    Comparisons,
    Imports,
    NotificationReads,
    Answers,
    Activity {
        kind: &'static str,
        id: &'a str,
    },
    Records {
        kind: &'static str,
        id: Option<&'a str>,
    },
}

impl<'a> Resource<'a> {
    pub fn parse(path: &'a str) -> Outcome<Self> {
        let missing = || Problem(404, "Unknown resource.".into());
        if path.is_empty() {
            return Ok(Self::Workspace);
        }
        let mut parts = path.strip_prefix('/').ok_or_else(missing)?.split('/');
        let resource = match (parts.next(), parts.next()) {
            (Some("activity"), None) => Self::WorkspaceActivity,
            (Some("ownership-changes"), None) => Self::OwnershipChanges,
            (Some("task-transitions"), None) => Self::TaskTransitions,
            (Some("action-reversals"), None) => Self::Reversals,
            (Some("recommendation-rejections"), None) => Self::Rejections,
            (Some("delivery-scenarios"), None) => Self::Scenarios,
            (Some("action-comparisons"), None) => Self::Comparisons,
            (Some("imports"), None) => Self::Imports,
            (Some("notification-reads"), None) => Self::NotificationReads,
            (Some("answers"), None) => Self::Answers,
            (Some(collection), id) => {
                let kind = kind_for(collection).ok_or_else(missing)?;
                match (id, parts.next(), parts.next()) {
                    (None, None, None) => Self::Records { kind, id },
                    (Some(key), None, None) if valid_id(key) => Self::Records { kind, id },
                    (Some(id), Some("activity"), None) if valid_id(id) => {
                        Self::Activity { kind, id }
                    }
                    _ => return Err(missing()),
                }
            }
            _ => return Err(missing()),
        };
        Ok(resource)
    }

    pub fn allowed(&self) -> &'static str {
        match self {
            Self::WorkspaceActivity
            | Self::OwnershipChanges
            | Self::TaskTransitions
            | Self::Workspace
            | Self::Activity { .. } => "GET",
            Self::Rejections
            | Self::Scenarios
            | Self::Comparisons
            | Self::Reversals
            | Self::Imports
            | Self::Answers => "POST",
            Self::NotificationReads => "PATCH",
            Self::Records { id: None, .. } => "GET, POST",
            Self::Records { id: Some(_), .. } => "GET, PUT, PATCH, DELETE",
        }
    }
}

fn valid_id(id: &str) -> bool {
    (1..=100).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn kind_for(collection: &str) -> Option<&'static str> {
    Some(match collection {
        "candidates" => "candidate",
        "positions" => "position",
        "people" => "person",
        "meetings" => "meeting",
        "delegations" => "delegation",
        "growth-notes" => "growth",
        "projects" => "project",
        "tasks" => "issue",
        "documents" => "document",
        "links" => "link",
        "risks" => "risk",
        "stakeholders" => "stakeholder",
        "decisions" => "decision",
        "commitments" => "commitment",
        "objectives" => "objective",
        "initiatives" => "strategy",
        "allocations" => "budget",
        "metrics" => "metric",
        "check-ins" => "pulse",
        "reports" => "report",
        "services" => "service",
        "deployments" => "deployment",
        "incidents" => "incident",
        _ => return None,
    })
}
