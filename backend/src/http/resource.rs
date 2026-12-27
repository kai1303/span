use crate::model::{Outcome, Problem, Space};

#[derive(Debug)]
pub enum Resource<'a> {
    Workspace,
    Imports,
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
    pub fn parse(path: &'a str) -> Outcome<(Space, Self)> {
        let missing = || Problem(404, "Unknown resource.".into());
        let tail = path
            .strip_prefix("/api/v1/workspaces/")
            .ok_or_else(missing)?;
        let mut parts = tail.split('/');
        let space = match parts.next() {
            Some("personal") => Space::Personal,
            Some("example") => Space::Example,
            _ => return Err(missing()),
        };
        let resource = match (parts.next(), parts.next()) {
            (None, None) => Self::Workspace,
            (Some("imports"), None) => Self::Imports,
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
        Ok((space, resource))
    }

    pub fn allowed(&self) -> &'static str {
        match self {
            Self::Workspace | Self::Activity { .. } => "GET",
            Self::Imports | Self::Answers => "POST",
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
        "people" => "person",
        "meetings" => "meeting",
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
