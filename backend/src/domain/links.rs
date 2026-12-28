use super::{field, Outcome, Problem, Value};
use std::collections::HashMap;

#[derive(Default)]
pub struct Links<'a> {
    records: HashMap<&'a str, &'a Value>,
    focus: HashMap<&'a str, &'a str>,
    dependencies: HashMap<&'a str, Vec<&'a str>>,
}

impl<'a> Links<'a> {
    pub fn build(items: impl Iterator<Item = &'a Value>) -> Outcome<Self> {
        let mut index = Self::default();
        let mut accounts = std::collections::HashSet::new();
        for row in items {
            let account = field(row, "githubId");
            if !account.is_empty() && !accounts.insert(account) {
                return Err(Problem::invalid(
                    "This GitHub account is already linked to another team member.",
                ));
            }
            let id = field(row, "id");
            if index.records.insert(id, row).is_some() {
                return Err(Problem(409, "That record already exists.".into()));
            }
            let day = field(row, "focusDate");
            if row["kind"] == "issue" && !day.is_empty() && index.focus.insert(day, id).is_some() {
                return Err(Problem::invalid(
                    "A focus block is already reserved on this date.",
                ));
            }
            let project = field(row, "projectId");
            let upstream = field(row, "sourceId");
            if row["kind"] == "risk"
                && row["category"] == "Dependency"
                && !matches!(field(row, "status"), "Completed" | "Canceled")
                && !project.is_empty()
                && !upstream.is_empty()
            {
                index
                    .dependencies
                    .entry(project)
                    .or_default()
                    .push(upstream);
            }
        }
        super::hiring::links(&index.records)?;
        super::operations::links(&index.records)?;
        index.check_cycles()?;
        Ok(index)
    }

    // A topological pass also handles long chains and forward links in imports.
    fn check_cycles(&self) -> Outcome<()> {
        let mut incoming = HashMap::<&str, usize>::new();
        for (&from, edges) in &self.dependencies {
            incoming.entry(from).or_default();
            for to in edges {
                *incoming.entry(to).or_default() += 1
            }
        }
        let mut ready: Vec<_> = incoming
            .iter()
            .filter_map(|(&id, &n)| (n == 0).then_some(id))
            .collect();
        while let Some(id) = ready.pop() {
            for to in self.dependencies.get(id).into_iter().flatten() {
                let count = incoming.get_mut(to).unwrap();
                *count -= 1;
                if *count == 0 {
                    ready.push(*to)
                }
            }
        }
        if incoming.values().any(|&n| n > 0) {
            return Err(Problem::invalid(
                "This dependency would create a cycle. Choose another upstream project.",
            ));
        }
        Ok(())
    }

    fn kind(&self, id: &str) -> &str {
        self.records.get(id).map_or("", |row| field(row, "kind"))
    }

    pub fn check(&self, row: &Value) -> Outcome<Option<bool>> {
        if row.get("skillReviews").is_some() && !super::skills::linked(row, &self.records) {
            return Err(Problem::invalid(
                "Choose an available evidence record for this team member.",
            ));
        }
        let departure_owner = field(&row["offboarding"], "owner");
        if !departure_owner.is_empty() && self.kind(departure_owner) != "person" {
            return Err(Problem::invalid(
                "Choose a Team member as offboarding owner.",
            ));
        }
        if super::onboarding::owners(row).any(|id| self.kind(id) != "person") {
            return Err(Problem::invalid(
                "Choose a Team member for each onboarding task owner.",
            ));
        }
        let owner = field(row, "owner");
        if row["kind"] == "delegation" {
            let retained = owner.is_empty();
            if !row["execution"].is_string()
                || !row["autonomy"].is_string()
                || (row["autonomy"] == "Retained") != retained
                || (!retained && self.kind(owner) != "person")
                || (retained && row["nextStep"] == "Ready for more")
                || (!retained && row["nextStep"] == "Ready to delegate")
            {
                return Err(Problem::invalid(
                    "Choose a team member and matching autonomy, or retain ownership.",
                ));
            }
            let source = field(row, "sourceId");
            if !source.is_empty() && !matches!(self.kind(source), "issue" | "commitment") {
                return Err(Problem::invalid("Link a task or commitment."));
            }
        }
        let person = |id: &str| matches!(self.kind(id), "person" | "stakeholder");
        if !owner.is_empty() && !person(owner) {
            return Err(Problem::invalid("Select an existing owner."));
        }
        let people = row["people"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        if people
            .iter()
            .any(|p| !person(p.as_str().unwrap_or_default()))
        {
            return Err(Problem::invalid("A selected participant no longer exists."));
        }
        if row["kind"] == "growth"
            && (people.len() != 1 || self.kind(people[0].as_str().unwrap_or_default()) != "person")
        {
            return Err(Problem::invalid(
                "Link this growth note to one team member.",
            ));
        }
        if row["kind"] == "meeting" && row["category"] == "1:1" && people.len() != 1 {
            return Err(Problem::invalid("Select one person for this 1:1."));
        }
        let project = field(row, "projectId");
        if !project.is_empty() && (row["kind"] == "project" || self.kind(project) != "project") {
            return Err(Problem::invalid("Choose a valid project."));
        }
        let objective = field(row, "objectiveId");
        if !objective.is_empty()
            && (row["kind"] == "objective" || self.kind(objective) != "objective")
        {
            return Err(Problem::invalid("Choose a valid objective."));
        }
        let source = field(row, "sourceId");
        if !source.is_empty() {
            if source == field(row, "id") || !self.records.contains_key(source) {
                return Err(Problem::invalid("Choose a valid related record."));
            }
            if row["kind"] == "risk"
                && row["category"] == "Dependency"
                && self.kind(source) != "project"
            {
                return Err(Problem::invalid("Choose an existing upstream project."));
            }
        }
        if self
            .focus
            .get(field(row, "focusDate"))
            .is_some_and(|&id| row["id"] != id)
        {
            return Err(Problem::invalid(
                "A focus block is already reserved on this date.",
            ));
        }
        Ok(self.records.get(project).and_then(|p| p["team"].as_bool()))
    }
}

pub fn unlink(row: &mut Value, id: &str) {
    super::skills::unlink(row, id);
    super::onboarding::unlink(row, id);
    if row["projectId"] == id {
        row["projectId"] = "".into()
    }
    if let Some(people) = row.get_mut("people").and_then(Value::as_array_mut) {
        people.retain(|p| p != id)
    }
    if row["kind"] == "delegation" && row["owner"] == id {
        row["autonomy"] = "Retained".into();
        row.as_object_mut().unwrap().remove("nextStep");
    }
    for key in ["sourceId", "objectiveId", "owner"] {
        if row[key] == id {
            row.as_object_mut().unwrap().remove(key);
        }
    }
}
