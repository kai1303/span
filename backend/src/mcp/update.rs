use super::{records::record, Result};
use crate::{domain, model::Snapshot};
use rmcp::schemars::{self, JsonSchema};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TaskUpdate {
    pub revision: u64,
    id: String,
    /// New task title, 1 to 500 characters.
    title: Option<String>,
    /// Backlog, Planned, In Progress, Completed or Canceled.
    status: Option<String>,
    /// Urgent, High, Medium or Low.
    priority: Option<String>,
    /// YYYY-MM-DD. Use an empty string only to remove the due date.
    due: Option<String>,
}

impl TaskUpdate {
    pub fn preview(self, space: &str, mut snapshot: Snapshot) -> Result<Value> {
        let row = record(&snapshot, &self.id)?;
        if row["kind"] != "issue" {
            return Err("Choose an existing task.");
        }
        let mut patch = json!({});
        for (key, value) in [
            ("title", self.title.map(|s| s.trim().to_owned())),
            ("status", self.status),
            ("priority", self.priority),
            ("target", self.due),
        ] {
            if let Some(value) = value.filter(|v| row[key] != *v) {
                patch[key] = json!(value);
            }
        }
        if patch == json!({}) {
            return Err("No changed task fields.");
        }
        // Run the same domain checks as a real PATCH against this disposable snapshot.
        domain::change(
            &mut snapshot.data,
            "issue",
            Some(&self.id),
            "PATCH",
            patch.clone(),
        )
        .map_err(|_| "Invalid task change. Check the title, status, priority and due date.")?;
        Ok(json!({"saved":false,"draft":{
            "workspace":space,"revision":snapshot.revision,"id":self.id,"patch":patch
        }}))
    }
}

// Separate from task drafts so the task-only capability never expands.
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RecordUpdate {
    pub revision: u64,
    id: String,
    /// Exact kind returned by span_get_record, excluding task.
    kind: String,
    /// Proposed title, up to 500 characters.
    title: Option<String>,
    /// Workflow records only. Backlog, Planned, In Progress, Completed or Canceled.
    status: Option<String>,
    /// Workflow records only. YYYY-MM-DD or an empty string to clear.
    due: Option<String>,
}

impl RecordUpdate {
    pub fn preview(self, space: &str, mut snapshot: Snapshot) -> Result<Value> {
        let row = record(&snapshot, &self.id)?;
        let kind = row["kind"].as_str().ok_or("Unknown kind.")?.to_owned();
        if kind == "issue" || super::entities::route(row).0 != self.kind {
            return Err("Look up this record and check the kind. Use the task tool for tasks.");
        }
        if (self.status.is_some() || self.due.is_some())
            && !matches!(
                kind.as_str(),
                "project"
                    | "decision"
                    | "commitment"
                    | "objective"
                    | "strategy"
                    | "meeting"
                    | "risk"
            )
        {
            return Err("Only the title can be changed for this record.");
        }
        let mut patch = json!({});
        for (key, value) in [
            ("title", self.title.map(|t| t.trim().to_owned())),
            ("status", self.status),
            ("target", self.due),
        ] {
            if let Some(v) = value.filter(|v| row[key] != *v) {
                patch[key] = json!(v)
            }
        }
        if patch == json!({}) {
            return Err("No changed record fields.");
        }
        domain::change(
            &mut snapshot.data,
            &kind,
            Some(&self.id),
            "PATCH",
            patch.clone(),
        )
        .map_err(|_| "Invalid record change. Check the requested fields.")?;
        Ok(
            json!({"saved":false,"draft":{"workspace":space,"revision":snapshot.revision,"kind":kind,"id":self.id,"patch":patch}}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn preview(fields: Value) -> Result<Value> {
        let mut snapshot = Snapshot {
            revision: 9,
            ..Default::default()
        };
        domain::change(
            &mut snapshot.data,
            "issue",
            None,
            "POST",
            json!({"id":"a","title":"Run checks","start":"2026-01-10","target":"2026-01-12"}),
        )
        .unwrap();
        snapshot.data.items.extend([
            json!({"id":"p","kind":"project"}),
            json!({"id":"secret","kind":"issue","sourceId":"private"}),
            json!({"id":"private","kind":"person"}),
        ]);
        let mut args = json!({"id":"a","revision":9});
        args.as_object_mut()
            .unwrap()
            .extend(fields.as_object().unwrap().clone());
        serde_json::from_value::<TaskUpdate>(args)
            .map_err(|_| "Invalid fields")?
            .preview("example", snapshot)
    }

    #[test]
    fn reviewed_non_task_edits_are_scoped_and_type_checked() {
        let mut snapshot = Snapshot::default();
        domain::change(
            &mut snapshot.data,
            "project",
            None,
            "POST",
            json!({"id":"p","title":"Project"}),
        )
        .unwrap();
        domain::change(
            &mut snapshot.data,
            "document",
            None,
            "POST",
            json!({"id":"d","title":"Plan"}),
        )
        .unwrap();
        let propose = |id: &str, kind: &str, status: Option<String>| RecordUpdate {
            revision: 0,
            id: id.into(),
            kind: kind.into(),
            title: Some("Revised".into()),
            status,
            due: None,
        };
        assert!(propose("d", "project", None)
            .preview("example", snapshot.clone())
            .is_err());
        assert!(propose("d", "document", Some("Completed".into()))
            .preview("example", snapshot.clone())
            .is_err());
        let result = propose("p", "project", Some("Planned".into()))
            .preview("example", snapshot.clone())
            .unwrap();
        assert_eq!(
            result["draft"]["patch"],
            json!({"title":"Revised","status":"Planned"})
        );
        assert_eq!(result["saved"], false);
        assert_eq!(record(&snapshot, "p").unwrap()["title"], "Project");
    }

    #[test]
    fn only_changed_fields_are_proposed() {
        let result = preview(
            json!({"title":" Run checks ","status":"In Progress","priority":"High","due":""}),
        )
        .unwrap();
        assert_eq!(
            result,
            json!({"saved":false,"draft":{"workspace":"example","id":"a","revision":9,
            "patch":{"priority":"High","status":"In Progress","target":""}}})
        );
    }

    #[test]
    fn rejects_private_missing_invalid_or_unchanged_updates() {
        for args in [
            json!({"id":"p","status":"Completed"}),
            json!({"id":"secret","priority":"High"}),
            json!({"id":"missing","priority":"High"}),
            json!({"title":" "}),
            json!({"priority":"Top"}),
            json!({"status":"Done"}),
            json!({"due":"2026-01-01"}),
            json!({"due":"2026-02-31"}),
            json!({"team":true,"title":"New"}),
            json!({"title":"Run checks"}),
            json!({}),
        ] {
            assert!(preview(args).is_err());
        }
    }
}
