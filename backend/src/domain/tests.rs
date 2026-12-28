use super::*;
use serde_json::json;

fn add(data: &mut Workspace, kind: &str, mut fields: Value) -> Outcome<()> {
    fields["title"] = "  Check  ".into();
    change(data, kind, None, "POST", fields)
}

#[test]
fn issue_discussion_validates_replies_and_attachments() {
    let mut data = Workspace::default();
    let root = json!({"id":"root","at":1,"body":"Hello","reactions":["👍"]});
    let reply = json!({"id":"reply","at":2,"body":"Thanks","replyTo":"root","attachments":[{"name":"test","base64":"YQ==","size":1}]});
    add(
        &mut data,
        "issue",
        json!({"watching":false, "reactions":["👍"],"comments":[root,reply]}),
    )
    .unwrap();
    for invalid in [
        json!({"comments":[reply]}),
        json!({"comments":[root,reply,{"id":"other","at":3,"body":"No","replyTo":"reply"}]}),
        json!({"reactions":[1]}),
        json!({"watching":"no"}),
    ] {
        assert!(add(&mut data, "issue", invalid).is_err());
    }
    assert!(add(&mut data, "project", json!({"comments":[root]})).is_err());
}
#[test]
fn task_files_are_bounded_and_match_the_declared_length() {
    let mut data = Workspace::default();
    let file = json!({"name":"a.txt","size":1,"base64":"YQ=="});
    add(&mut data, "issue", json!({"attachments":[file]})).unwrap();
    assert!(add(&mut data, "project", json!({"attachments":[file]})).is_err());
    assert!(add(&mut data, "issue", json!({"attachments":vec![file;11]})).is_err());
    for bad in [
        json!({"name":"a","size":2,"base64":"YQ=="}),
        json!({"name":"../bad","size":1,"base64":"YQ=="}),
        json!({"name":"a","size":1,"base64":"////"}),
        json!({"name":"a","size":1048577,"base64":""}),
    ] {
        assert!(add(&mut data, "issue", json!({"attachments":[bad]})).is_err());
    }
}

#[test]
fn completed_task_clears_focus_and_owns_timestamp() {
    let mut data = Workspace::default();
    add(
        &mut data,
        "issue",
        json!({"id":"a","focusDate":"2026-04-21","focusTime":"09:00"}),
    )
    .unwrap();
    assert!(add(
        &mut data,
        "issue",
        json!({"focusDate":"2026-04-21","focusTime":"13:00"})
    )
    .is_err());
    change(
        &mut data,
        "issue",
        Some("a"),
        "PATCH",
        json!({"status":"Completed","completedAt":1}),
    )
    .unwrap();
    let task = &data.items[0];
    assert_eq!(task["title"], "Check");
    assert_eq!(task["completedAt"], task["updated"]);
    assert!(task.get("focusTime").is_none());
    change(
        &mut data,
        "issue",
        Some("a"),
        "PUT",
        json!({"title":"Reopened"}),
    )
    .unwrap();
    assert!(data.items[0].get("completedAt").is_none());
}

#[test]
fn project_composer_fields_are_scoped_and_validated() {
    let mut data = Workspace::default();
    add(
        &mut data,
        "project",
        json!({"id":"p","projectIcon":"Rocket","projectColor":"#8190fa","summary":"Pilot"}),
    )
    .unwrap();
    assert_eq!(data.items[0]["summary"], "Pilot");
    for invalid in [
        json!({"projectIcon":""}),
        json!({"projectColor":"#0abczz"}),
        json!({"summary":false}),
    ] {
        assert!(add(&mut data, "project", invalid).is_err());
    }
    assert!(add(&mut data, "issue", json!({"projectColor":"#8190fa"})).is_err());
}
#[test]
fn rejects_bad_fields_and_domain_values() {
    for (kind, entry) in [
        ("issue", json!({"start":"2025-02-29"})),
        ("issue", json!({"extra":true})),
        (
            "meeting",
            json!({"time":"24:00","start":"2026-02-01","minutes":5}),
        ),
        ("link", json!({"body":"javascript:void(0)"})),
        ("growth", json!({"people":[]})),
        ("decision", json!({"status":"Completed"})),
        ("risk", json!({"health":"Urgent"})),
        ("objective", json!({"baseline":1,"value":3,"goal":1})),
        (
            "budget",
            json!({"category":"Headcount","value":1.5,"goal":3}),
        ),
        ("pulse", json!({"start":"2026-01-01","value":6})),
    ] {
        assert_eq!(
            add(&mut Workspace::default(), kind, entry).unwrap_err().0,
            422
        );
    }
}

#[test]
fn relinking_and_delete_clean_up_references() {
    let mut data = Workspace::default();
    add(&mut data, "project", json!({"id":"p","team":true})).unwrap();
    add(&mut data, "issue", json!({"projectId":"p","sourceId":"p"})).unwrap();
    assert_eq!(data.items[0]["team"], true);
    change(
        &mut data,
        "project",
        Some("p"),
        "PATCH",
        json!({"team":false}),
    )
    .unwrap();
    assert_eq!(data.items[1]["team"], false);
    change(&mut data, "project", Some("p"), "DELETE", Value::Null).unwrap();
    assert_eq!(data.items[0]["projectId"], "");
    assert!(data.items[0].get("sourceId").is_none());
    assert!(data.items[0].get("people").is_none());
}

#[test]
fn inactive_dependency_cannot_reopen_into_cycle() {
    let mut data = Workspace::default();
    for id in ["a", "b", "c"] {
        add(&mut data, "project", json!({"id":id})).unwrap();
    }
    for (from, to, status) in [
        ("a", "b", "Planned"),
        ("b", "c", "Planned"),
        ("c", "a", "Completed"),
    ] {
        let dependency = json!({
            "id":format!("risk-{from}"), "category":"Dependency",
            "projectId":from, "sourceId":to, "status":status
        });
        add(&mut data, "risk", dependency).unwrap();
    }
    assert!(change(
        &mut data,
        "risk",
        Some("risk-c"),
        "PATCH",
        json!({"status":"Planned"})
    )
    .is_err());
    assert_eq!(data.items[0]["status"], "Completed");
}

#[test]
fn imports_preserve_history_and_allow_forward_links_atomically() {
    let mut data = Workspace::default();
    let mut imported = Workspace::default();
    add(&mut imported, "person", json!({"id":"p"})).unwrap();
    add(
        &mut imported,
        "metric",
        json!({"owner":"p","value":3,"id":"m"}),
    )
    .unwrap();
    imported.items[0]["history"] = json!([{"date":"2001-02-03","value":3}]);
    let mut invalid = json!(imported);
    invalid["items"][0]["owner"] = "missing".into();
    assert!(import_all(&mut data, invalid).is_err());
    assert!(data.items.is_empty());
    assert_eq!(import_all(&mut data, json!(imported)).unwrap(), 2);
    assert_eq!(import_all(&mut data, json!(imported)).unwrap_err().0, 409);
    change(
        &mut data,
        "metric",
        Some("m"),
        "PATCH",
        json!({"value":4,"history":[{"date":"2000-01-01","value":1}]}),
    )
    .unwrap();
    let history = data.items[0]["history"].as_array().unwrap();
    assert_eq!(history.len(), 2);
    assert_eq!(history[0]["date"], "2001-02-03");
    assert_eq!(history[1]["value"], 4);
}

#[test]
fn measurement_replaces_only_the_same_local_day() {
    let now = chrono::DateTime::parse_from_rfc3339("2026-01-12T12:00:00Z")
        .unwrap()
        .with_timezone(&Local);
    let mut row = lifecycle::draft("metric", Some("test"));
    row["value"] = 1.into();
    lifecycle::stamp(&mut row, None, now);
    let prior = row.clone();
    row["value"] = 3.into();
    lifecycle::stamp(&mut row, Some(&prior), now);
    assert_eq!(
        row["history"],
        json!([{"date":now.date_naive().to_string(),"value":3}])
    );
}

#[test]
fn objective_results_are_validated_and_history_follows_ids() {
    let mut data = Workspace::default();
    let result = json!({"id":"p95","title":"Latency","baseline":300,"value":210,"goal":100,"unit":"ms","history":[{"date":"2000-01-01","value":1}]});
    let mut objective = json!({"id":"o","baseline":3,"value":2.1,"goal":1,"resultTitle":"Failures","keyResults":[result,result]});
    assert!(add(&mut data, "objective", objective.clone()).is_err());
    objective["keyResults"] = json!([result]);
    assert!(add(&mut data, "issue", objective.clone()).is_err());
    add(&mut data, "objective", objective).unwrap();
    let recorded = &data.items[0]["keyResults"][0]["history"];
    assert_eq!(recorded.as_array().unwrap().len(), 1);
    assert_eq!(recorded[0]["value"], 210);
    let mut next = result.clone();
    next["value"] = json!(180);
    change(
        &mut data,
        "objective",
        Some("o"),
        "PATCH",
        json!({"keyResults":[next]}),
    )
    .unwrap();
    let row = &data.items[0]["keyResults"][0];
    assert_eq!(row["history"].as_array().unwrap().len(), 1);
    assert_eq!(row["history"][0]["value"], 180);
    next["goal"] = json!(300);
    assert!(change(
        &mut data,
        "objective",
        Some("o"),
        "PATCH",
        json!({"keyResults":[next]})
    )
    .is_err());
    assert_eq!(data.items[0]["keyResults"][0]["goal"], 100);
}

#[test]
fn initiative_outcomes_are_optional_paired_and_scoped() {
    let mut data = Workspace::default();
    let fields = json!({"id":"plan","baseline":100,"value":140,"effortDays":2.5,"actualCost":90,"actualBenefit":0});
    assert!(add(&mut data, "issue", fields.clone()).is_err());
    add(&mut data, "strategy", fields).unwrap();
    for invalid in [
        json!({"effortDays":0}),
        json!({"actualBenefit":-1}),
        json!({"actualCost":0}),
    ] {
        assert!(change(&mut data, "strategy", Some("plan"), "PATCH", invalid).is_err());
    }
    assert!(add(
        &mut data,
        "strategy",
        json!({"baseline":10,"value":0,"actualCost":5})
    )
    .is_err());
    assert_eq!(data.items[0]["actualCost"], 90);
}

#[test]
fn venue_and_video_link_belong_to_meetings_only() {
    let mut data = Workspace::default();
    let mut fields = json!({"start":"2026-12-29","time":"11:15","minutes":45,"location":"Studio","joinUrl":"https://meet.example.org/a"});
    add(&mut data, "meeting", fields.clone()).unwrap();
    assert!(add(&mut data, "issue", json!({"location":"Studio"})).is_err());
    for url in [
        "javascript:alert(1)",
        "file:///a",
        "http://example.org",
        "https://someone:pass@example.org",
    ] {
        fields["joinUrl"] = json!(url);
        assert!(add(&mut data, "meeting", fields.clone()).is_err());
    }
}

#[test]
fn operations_require_valid_scopes_and_ordered_times() {
    let mut data = Workspace::default();
    let service = json!({"teamName":"Core","tier":"Critical"});
    add(&mut data, "service", json!({"id":"core","service":service})).unwrap();
    assert!(add(&mut data, "issue", json!({"service":service})).is_err());
    assert!(add(
        &mut data,
        "service",
        json!({"service":{"teamName":"Core","tier":"Critical","runbook":"javascript:alert(1)"}})
    )
    .is_err());
    assert!(add(
        &mut data,
        "service",
        json!({"id":"app","service":{"teamName":"Core","tier":"Critical","dependencies":["app"]}})
    )
    .is_err());
    let d = json!({"serviceId":"core","environment":"Production","outcome":"Deployed","at":20});
    for (key, value) in [
        ("committedAt", json!(21)),
        ("recoveredAt", json!(30)),
        ("at", json!(-1)),
        ("environment", json!("Other")),
        ("serviceId", json!("missing")),
        ("secret", json!("invalid")),
    ] {
        let mut invalid = d.clone();
        invalid[key] = value;
        assert!(add(&mut data, "deployment", json!({"deployment":invalid})).is_err());
    }
    add(&mut data, "deployment", json!({"id":"ship","deployment":d})).unwrap();
    let i = json!({"serviceId":"core","environment":"Production","severity":"SEV2","at":25,"causedBy":"ship"});
    for (key, value) in [
        ("at", json!(19)),
        ("resolvedAt", json!(24)),
        ("environment", json!("Staging")),
        ("severity", json!("urgent")),
    ] {
        let mut invalid = i.clone();
        invalid[key] = value;
        assert!(add(&mut data, "incident", json!({"incident":invalid})).is_err());
    }
    add(&mut data, "incident", json!({"id":"outage","incident":i})).unwrap();
    let failed = json!({
        "serviceId":"core","environment":"Production","at":30,
        "outcome":"Pipeline failed","fixes":"outage"
    });
    assert!(add(&mut data, "deployment", json!({"deployment":failed})).is_err());
    assert_eq!(data.items[0]["status"], "In Progress");
    assert!(change(&mut data, "deployment", Some("ship"), "DELETE", Value::Null).is_err());
    let mut resolved = i;
    resolved["resolvedAt"] = json!(35);
    change(
        &mut data,
        "incident",
        Some("outage"),
        "PATCH",
        json!({"incident":resolved}),
    )
    .unwrap();
    assert_eq!(data.items[0]["status"], "Completed");
}

#[test]
fn only_people_can_have_valid_nonoverlapping_days_off() {
    let mut data = Workspace::default();
    let day = json!({"start":"2028-02-29","end":"2028-02-29"});
    let span = json!({"start":"2028-03-01","end":"2028-03-04"});
    let valid = json!({"daysOff":[day,span]});
    assert!(add(&mut data, "project", valid.clone()).is_err());
    add(&mut data, "person", valid).unwrap();
    for bad in [
        json!([{"start":"2027-02-29","end":"2027-03-01"}]),
        json!([{"start":"2028-02-29","end":"2028-02-28"}]),
        json!([{"start":"2028-02-29"}]),
        json!([{"start":"2028-02-29","end":"2028-02-29","note":"extra"}]),
        json!([day, day]),
        json!([span, day]),
    ] {
        assert!(add(&mut data, "person", json!({"daysOff":bad})).is_err());
    }
    let id = field(&data.items[0], "id").to_owned();
    change(
        &mut data,
        "person",
        Some(&id),
        "PATCH",
        json!({"daysOff":[]}),
    )
    .unwrap();
    assert_eq!(data.items[0]["daysOff"], json!([]));
}

#[test]
fn capacity_scenarios_are_bounded_report_snapshots() {
    let mut data = Workspace::default();
    let plan = json!({"start":"2026-12-21","weeks":2,"buffer":15,
        "team":[{"id":"pat","support":4}],
        "work":[{"id":"ship","mode":"delegated","owner":"pat","reviewer":"","runtime":3.5,"prep":1,"verify":2}]});
    add(&mut data, "report", json!({"capacityPlan":plan})).unwrap();
    assert!(add(&mut data, "issue", json!({"capacityPlan":plan})).is_err());
    for (pointer, invalid) in [
        ("/start", json!("2026-02-31")),
        ("/weeks", json!(0)),
        ("/buffer", json!(101)),
        ("/team/0/support", json!(-1)),
        ("/work/0/runtime", json!(-2)),
        ("/work/0/mode", json!("auto")),
        ("/work/0/owner", json!(7)),
        ("/work", json!([plan["work"][0], plan["work"][0]])),
    ] {
        let mut bad = plan.clone();
        *bad.pointer_mut(pointer).unwrap() = invalid;
        assert!(add(&mut data, "report", json!({"capacityPlan":bad})).is_err());
    }
}

#[test]
fn delegation_has_a_human_owner_or_is_retained_and_survives_unlink() {
    let mut data = Workspace::default();
    add(&mut data, "person", json!({"id":"maya"})).unwrap();
    add(&mut data, "stakeholder", json!({"id":"external"})).unwrap();
    add(&mut data, "issue", json!({"id":"work"})).unwrap();
    let row = json!({"id":"release","execution":"Agent-led","owner":"maya","autonomy":"Approval required","nextStep":"Needs my input","sourceId":"work"});
    add(&mut data, "delegation", row.clone()).unwrap();
    for bad in [
        json!({"owner":"external"}),
        json!({"owner":""}),
        json!({"autonomy":"Retained"}),
        json!({"execution":"Bot"}),
        json!({"sourceId":"maya"}),
        json!({"nextStep":"unknown"}),
    ] {
        assert!(change(&mut data, "delegation", Some("release"), "PATCH", bad).is_err());
    }
    assert!(add(&mut data, "issue", json!({"execution":"Human-led"})).is_err());
    change(&mut data, "person", Some("maya"), "DELETE", json!({})).unwrap();
    assert_eq!(data.items[0]["autonomy"], "Retained");
    assert!(data.items[0]["owner"].is_null() && data.items[0]["nextStep"].is_null());
    change(
        &mut data,
        "delegation",
        Some("release"),
        "PATCH",
        json!({"status":"Completed"}),
    )
    .unwrap();
}

#[test]
fn github_accounts_belong_to_one_person() {
    let mut data = Workspace::default();
    let id = json!({"githubId":"U_123"});
    assert!(add(&mut data, "issue", id.clone()).is_err());
    assert!(add(&mut data, "person", json!({"githubId":"invalid id"})).is_err());
    add(&mut data, "person", id.clone()).unwrap();
    assert!(add(&mut data, "person", id.clone()).is_err());
    let person = field(&data.items[0], "id").to_owned();
    change(
        &mut data,
        "person",
        Some(&person),
        "PATCH",
        json!({"githubId":""}),
    )
    .unwrap();
    add(&mut data, "person", id).unwrap();
}
