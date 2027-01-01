// Display snapshots shared by the live event and saved chat. Never copy a tool
// payload, checkout path, repository contents or an actionable review into one.
use super::factory::{READ, WRITE};
use crate::factory::{Check, Stage};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Ticket {
    id: String,
    title: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Issue {
    Changed,
    Declined,
    Missing,
    Unavailable,
    Unknown,
    NoSession,
    NoCheckout,
    SourceDisabled,
    SourceMissing,
    OriginalChat,
    Questions,
    AlreadyPrepared,
    ReviewTasks,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Target {
    ticket: Ticket,
    repository: String,
    revision: u32,
    #[serde(rename = "designVersion", skip_serializing_if = "Option::is_none")]
    design_version: Option<u32>,
}
impl Target {
    fn from_result(data: &Value, revision: &str) -> Option<Self> {
        let target = Self {
            ticket: Ticket {
                id: label(&data["ticket"]),
                title: label(&data["title"]),
            },
            repository: label(&data["repository"]),
            revision: data[revision].as_u64()?.try_into().ok()?,
            design_version: data["designVersion"]
                .as_u64()
                .and_then(|n| n.try_into().ok()),
        };
        target.valid().then_some(target)
    }
    fn valid(&self) -> bool {
        self.ticket.valid()
            && valid_repo(&self.repository)
            && self
                .design_version
                .is_none_or(|v| v <= self.revision && (v > 0 || self.revision == 0))
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Session {
    target: Target,
    stage: Stage,
    tasks_ready: bool,
    open_questions: bool,
}
impl Session {
    fn from_result(data: &Value) -> Option<Self> {
        Some(Self {
            target: Target::from_result(data, "revision")?,
            stage: serde_json::from_value(data["stage"].clone()).ok()?,
            tasks_ready: data["tasksReady"] == true,
            open_questions: data["questions"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty()),
        })
    }
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum IntakeActivity {
    Discovery {
        total: u32,
        tickets: Vec<Ticket>,
        repositories: Vec<String>,
        #[serde(rename = "repositoryCount")]
        repository_count: u32,
    },
    Specification {
        ticket: Ticket,
        repository: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        position: Option<u32>,
    },
    Inspection {
        repository: String,
        entry: String,
        commit: String,
        directory: bool,
        count: u32,
        shortened: bool,
    },
    Session {
        session: Session,
    },
    Sessions {
        sessions: Vec<Session>,
        total: u32,
    },
    Revision {
        target: Target,
    },
    Tasks {
        target: Target,
    },
    Coding {
        target: Target,
        check: Check,
    },
    Issue {
        reason: Issue,
    },
}

fn label(value: &Value) -> String {
    value
        .as_str()
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control())
        .take(160)
        .collect::<String>()
        .trim()
        .to_owned()
}

fn valid_label(text: &str) -> bool {
    !text.trim().is_empty() && text.chars().count() <= 160 && !text.chars().any(char::is_control)
}

fn valid_repo(name: &str) -> bool {
    valid_label(name)
        && !name.contains(['\\', ':'])
        && name.split('/').count() <= 2
        && name.split('/').all(|part| !matches!(part, "" | "." | ".."))
}

impl Ticket {
    fn valid(&self) -> bool {
        valid_label(&self.id) && valid_label(&self.title)
    }
}

impl IntakeActivity {
    pub(crate) fn valid(&self, name: &str, outcome: Option<&str>) -> bool {
        match (self, name, outcome) {
            (
                Self::Discovery {
                    total,
                    tickets,
                    repositories,
                    repository_count,
                },
                "factory_discover_context",
                Some("success"),
            ) => {
                tickets.len() <= 3
                    && tickets.len() <= *total as usize
                    && tickets.iter().all(Ticket::valid)
                    && repositories.len() <= 3
                    && repositories.len() <= *repository_count as usize
                    && repositories.iter().all(|name| valid_repo(name))
            }
            (
                Self::Specification {
                    ticket,
                    repository,
                    position,
                },
                "factory_generate_spec",
                Some("success"),
            ) => ticket.valid() && valid_repo(repository) && *position != Some(0),
            (
                Self::Inspection {
                    repository,
                    entry,
                    commit,
                    directory,
                    ..
                },
                "factory_inspect_repository",
                Some("success"),
            ) => {
                valid_repo(repository)
                    && valid_label(entry)
                    && !entry.contains(['/', '\\', ':'])
                    && entry != ".."
                    && (entry != "." || *directory)
                    && commit.len() == 8
                    && commit.bytes().all(|b| b.is_ascii_hexdigit())
            }
            (Self::Session { session }, "factory_get_session", Some("success")) => {
                session.target.valid()
            }
            (Self::Sessions { sessions, total }, "factory_get_session", Some("success")) => {
                sessions.len() <= 3
                    && sessions.len() <= *total as usize
                    && sessions.iter().all(|s| s.target.valid())
            }
            (Self::Revision { target }, "factory_revise_spec", Some("success"))
            | (Self::Tasks { target }, "factory_generate_tasks", Some("success"))
            | (Self::Coding { target, .. }, "factory_start_coding", Some("success")) => {
                target.valid() && target.revision > 0
            }
            (Self::Issue { .. }, _, Some("failed" | "declined")) => {
                READ.contains(&name) || WRITE.contains(&name)
            }
            _ => false,
        }
    }

    pub(super) fn project(name: &str, ok: bool, data: &Value) -> Option<Self> {
        if !READ.contains(&name) && !WRITE.contains(&name) {
            return None;
        }
        if !ok {
            let reason = match data["error"].as_str()? {
                "Factory changed. Check the session and ticket again."
                | "Factory busy or stale. Check the latest session before retrying." => {
                    Issue::Changed
                }
                "User declined. Do not retry." => Issue::Declined,
                "Choose an open ticket." => Issue::Missing,
                "Cannot reach the local factory." => Issue::Unavailable,
                "Outcome unknown. Check the factory before retrying." => Issue::Unknown,
                "No matching visible session." => Issue::NoSession,
                "No registered local copy. Do not clone during discussion." => Issue::NoCheckout,
                "Repository inspection is disabled for Intake." => Issue::SourceDisabled,
                "Select a committed source file or directory in the registered repository." => {
                    Issue::SourceMissing
                }
                "Continue in this draft's original Intake conversation." => Issue::OriginalChat,
                "Resolve the open design questions first." => Issue::Questions,
                "Tasks are already prepared for this design." => Issue::AlreadyPrepared,
                "Generate and review tasks before starting Coding and Testing." => {
                    Issue::ReviewTasks
                }
                _ => return None,
            };
            return Some(Self::Issue { reason });
        }
        let snapshot = match name {
            "factory_inspect_repository" => {
                let entries = data["entries"].as_array();
                let count = match entries {
                    Some(items) => items.len(),
                    None => data["text"].as_str()?.lines().count(),
                };
                Self::Inspection {
                    repository: label(&data["repository"]),
                    entry: label(&data["entry"]),
                    commit: data["base"].as_str()?.get(..8)?.to_owned(),
                    directory: entries.is_some(),
                    count: count.try_into().ok()?,
                    shortened: data["shortened"].as_bool()?,
                }
            }
            "factory_get_session" => match data["sessions"].as_array() {
                Some(items) => Self::Sessions {
                    total: items.len().try_into().ok()?,
                    sessions: items
                        .iter()
                        .filter_map(Session::from_result)
                        .take(3)
                        .collect(),
                },
                None => Self::Session {
                    session: Session::from_result(data)?,
                },
            },
            "factory_revise_spec" => Self::Revision {
                target: Target::from_result(data, "requestedRevision")?,
            },
            "factory_generate_tasks" => Self::Tasks {
                target: Target::from_result(data, "requestedRevision")?,
            },
            "factory_start_coding" => Self::Coding {
                target: Target::from_result(data, "requestedRevision")?,
                check: serde_json::from_value(data["check"].clone()).ok()?,
            },
            "factory_discover_context" => {
                let repos = data["repositories"].as_array()?;
                Self::Discovery {
                    total: data["total"].as_u64()?.try_into().ok()?,
                    tickets: data["tickets"]
                        .as_array()?
                        .iter()
                        .map(|row| Ticket {
                            id: label(&row["id"]),
                            title: label(&row["title"]),
                        })
                        .filter(Ticket::valid)
                        .take(3)
                        .collect(),
                    repository_count: repos.len().try_into().ok()?,
                    repositories: repos
                        .iter()
                        .map(|row| label(row.get("github").unwrap_or(&row["name"])))
                        .filter(|name| valid_repo(name))
                        .take(3)
                        .collect(),
                }
            }
            "factory_generate_spec" => Self::Specification {
                ticket: Ticket {
                    id: label(&data["ticket"]),
                    title: label(&data["title"]),
                },
                repository: label(&data["repository"]),
                position: if data["stage"] == "queued" {
                    Some(data["position"].as_u64()?.try_into().ok()?)
                } else {
                    None
                },
            },
            _ => return None,
        };
        snapshot.valid(name, Some("success")).then_some(snapshot)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_bounded_display_data_only() {
        let input = json!({"total":5, "tickets":vec![json!({"id":"ST-42","title":"Trace slow searches","documents":["private"]});5],
            "repositories":[{"github":"studio/search","path":"/private/search"},{"name":"/private/path"}], "sessions":["private"]});
        let discovery = IntakeActivity::project("factory_discover_context", true, &input).unwrap();
        let value = serde_json::to_value(&discovery).unwrap();
        assert_eq!(value["tickets"].as_array().unwrap().len(), 3);
        assert_eq!(value["repositories"], json!(["studio/search"]));
        assert!(!value.to_string().contains("private"));
        assert!(!discovery.valid("factory_generate_spec", Some("success")));
        let mut bad = value;
        bad["arguments"] = json!("private");
        assert!(serde_json::from_value::<IntakeActivity>(bad).is_err());
    }

    #[test]
    fn queued_draft_and_failed_request_cannot_replay_an_action() {
        let name = "factory_generate_spec";
        let data = json!({"title":"Example","ticket":"ST-42","repository":"studio/search","stage":"queued","position":2,"token":"private","intake":"private"});
        let snapshot = IntakeActivity::project(name, true, &data).unwrap();
        let value = serde_json::to_value(&snapshot).unwrap();
        assert_eq!(value["position"], 2);
        assert!(!value.to_string().contains("private"));
        assert!(!snapshot.valid(name, Some("failed")));
        assert!(IntakeActivity::project(name, false, &json!({"error":"private"})).is_none());
        assert!(matches!(
            IntakeActivity::project(
                name,
                false,
                &json!({"error":"User declined. Do not retry."})
            ),
            Some(IntakeActivity::Issue {
                reason: Issue::Declined
            })
        ));
    }

    #[test]
    fn inspection_only_keeps_a_name_commit_and_size() {
        let name = "factory_inspect_repository";
        let mut data = json!({"repository":"demo/search","entry":"search.ts","base":"abcdef0123456789","text":"secret code\nsecond line","shortened":true});
        let project = |value: &Value| {
            serde_json::to_value(IntakeActivity::project(name, true, value).unwrap()).unwrap()
        };
        let file = project(&data);
        assert_eq!(file["count"], 2);
        assert_eq!(file["commit"], "abcdef01");
        assert!(!file.to_string().contains("secret"));
        data["entries"] = json!(["secret"]);
        data["entry"] = json!(".");
        let dir = project(&data);
        assert_eq!(dir["directory"], true);
        assert!(!dir.to_string().contains("secret"));
        data["entry"] = json!("/secret/checkout");
        assert!(IntakeActivity::project(name, true, &data).is_none());
    }

    #[test]
    fn session_and_actions_exclude_excerpts_and_bind_the_exact_requested_revision() {
        let data = json!({"ticket":"ABC","title":"Example","repository":"demo/search","stage":"specReview","revision":3,"requestedRevision":2,"check":"node","questions":"secret","feedback":"secret","specExcerpt":"secret","tasksExcerpt":"secret","id":"secret"});
        let project = |name: &str, value: &Value| {
            let result = IntakeActivity::project(name, true, value).unwrap();
            let saved = serde_json::to_value(&result).unwrap();
            assert!(!saved.to_string().contains("secret"));
            let restored: IntakeActivity = serde_json::from_value(saved.clone()).unwrap();
            for other in READ.into_iter().chain(WRITE) {
                assert_eq!(restored.valid(other, Some("success")), other == name);
            }
            saved
        };
        let session = project("factory_get_session", &data);
        assert_eq!(session["session"]["openQuestions"], true);
        assert_eq!(session["session"]["target"]["revision"], 3);
        let recent = project(
            "factory_get_session",
            &json!({"sessions":vec![data.clone();6]}),
        );
        assert_eq!(recent["sessions"].as_array().unwrap().len(), 3);
        for name in [
            "factory_revise_spec",
            "factory_generate_tasks",
            "factory_start_coding",
        ] {
            assert_eq!(project(name, &data)["target"]["revision"], 2);
        }
    }
}
