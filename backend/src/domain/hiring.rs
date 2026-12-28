use super::{field, lifecycle, schema::valid, Outcome, Problem, Value};
use std::collections::{HashMap, HashSet};

fn require(ok: bool, message: &str) -> Outcome<()> {
    if ok {
        Ok(())
    } else {
        Err(Problem::invalid(message))
    }
}
fn day(v: &Value) -> bool {
    v != "" && valid("start", v)
}
fn note(v: &Value) -> bool {
    valid("role", v) && v.as_str().is_some_and(|s| !s.trim().is_empty())
}
fn keys(v: &Value, n: usize) -> bool {
    v.as_object().is_some_and(|m| m.len() == n)
}
fn cv_pdf(file: &Value) -> bool {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let name = field(file, "name");
    let encoded = field(file, "base64");
    keys(file, 2)
        && name.len() <= 1024
        && name.to_ascii_lowercase().ends_with(".pdf")
        && !name.contains(['/', '\\', '\0'])
        && encoded.len() <= 6_990_508
        && STANDARD.decode(encoded).is_ok_and(|bytes| {
            bytes.len() <= 5 * 1024 * 1024
                && bytes.starts_with(b"%PDF-")
                && bytes.windows(5).rev().take(1024).any(|s| s == b"%%EOF")
        })
}
fn interview_plan(plan: &Value) -> bool {
    let mut seen = HashSet::new();
    plan.as_array().is_some_and(|rows| {
        rows.len() == 4
            && rows.iter().any(|r| r["disabled"] != true)
            && rows.iter().all(|r| {
                let round = field(r, "round");
                keys(r, 4 + usize::from(r.get("disabled").is_some()))
                    && r.get("disabled").is_none_or(Value::is_boolean)
                    && matches!(
                        round,
                        "Screening" | "Technical" | "System design" | "Behavioral"
                    )
                    && seen.insert(round)
                    && matches!(r["minutes"].as_u64(), Some(1..=480))
                    && r["interviewer"]
                        .as_str()
                        .is_some_and(|v| v.encode_utf16().count() <= 200)
                    && r["focus"]
                        .as_str()
                        .is_some_and(|v| v.encode_utf16().count() <= 1000)
            })
    })
}
fn screening_plan(plan: &Value) -> bool {
    let mut labels = HashSet::new();
    keys(plan, 2)
        && matches!(
            field(plan, "method"),
            "manual" | "local" | "codex" | "claude" | "gemini" | "opencode"
        )
        && plan["rules"].as_array().is_some_and(|rules| {
            (1..=20).contains(&rules.len())
                && rules.iter().all(|rule| {
                    let label = field(rule, "label").trim();
                    keys(rule, 3)
                        && !label.is_empty()
                        && label.encode_utf16().count() <= 160
                        && labels.insert(label.to_lowercase())
                        && matches!(field(rule, "priority"), "Required" | "Preferred")
                        && rule["detail"]
                            .as_str()
                            .is_some_and(|v| v.encode_utf16().count() <= 300)
                })
        })
}
fn screening(report: &Value, candidate: &Value) -> bool {
    keys(report, 5)
        && valid("id", &report["positionId"])
        && report["positionId"] == candidate["positionId"]
        && report["version"].as_u64().is_some()
        && day(&report["day"])
        && matches!(
            field(report, "method"),
            "local" | "codex" | "claude" | "gemini" | "opencode"
        )
        && report["findings"].as_array().is_some_and(|rows| {
            (1..=20).contains(&rows.len())
                && rows.iter().all(|r| {
                    keys(r, 3 + usize::from(r.get("reviewer").is_some()))
                        && r.get("reviewer").is_none_or(|v| {
                            keys(v, 2)
                                && matches!(
                                    field(v, "decision"),
                                    "Pending" | "Confirmed" | "Follow up"
                                )
                                && v["note"]
                                    .as_str()
                                    .is_some_and(|s| s.encode_utf16().count() <= 1000)
                        })
                        && note(&r["requirement"])
                        && field(r, "requirement").encode_utf16().count() <= 160
                        && r["excerpt"]
                            .as_str()
                            .is_some_and(|q| q.encode_utf16().count() <= 420)
                        && note(&r["question"])
                        && field(r, "question").encode_utf16().count() <= 300
                })
        })
}

fn ratings(value: &Value) -> bool {
    let mut seen = HashSet::new();
    value.as_array().is_some_and(|rows| {
        rows.len() <= 12
            && rows.iter().all(|r| {
                let label = field(r, "criterion").trim();
                keys(r, 3)
                    && !label.is_empty()
                    && label.encode_utf16().count() <= 80
                    && seen.insert(label.to_lowercase())
                    && matches!(r["score"].as_u64(), Some(1..=5))
                    && r["note"]
                        .as_str()
                        .is_some_and(|text| text.encode_utf16().count() <= 4096)
            })
    })
}

fn interview(i: &Value) -> bool {
    keys(i, 6 + usize::from(i.get("review").is_some()))
        && day(&i["day"])
        && valid("time", &i["time"])
        && matches!(
            field(i, "round"),
            "Screening" | "Technical" | "System design" | "Behavioral"
        )
        && note(&i["interviewer"])
        && matches!(i["minutes"].as_u64(), Some(1..=480))
        && i["canceled"].is_boolean()
        && i.get("review").is_none_or(|r| {
            let fields = ["strengths", "concerns"];
            i["canceled"] == false
                && keys(
                    r,
                    4 + fields.iter().filter(|name| r.get(**name).is_some()).count()
                        + usize::from(r.get("ratings").is_some()),
                )
                && r.get("ratings").is_none_or(ratings)
                && fields.iter().all(|name| {
                    r.get(*name).is_none_or(|v| {
                        v.as_str()
                            .is_some_and(|text| text.encode_utf16().count() <= 4096)
                    })
                })
                && note(&r["feedback"])
                && matches!(r["at"].as_u64(), Some(1..=253402300799999))
                && matches!(r["score"].as_u64(), Some(1..=5))
                && matches!(
                    field(r, "recommendation"),
                    "Strong yes" | "Yes" | "No" | "Strong no"
                )
        })
}
fn stage(c: &Value) -> &str {
    c["trail"]
        .as_array()
        .and_then(|t| t.last())
        .map_or("", |s| field(s, "stage"))
}
fn final_stage(s: &str) -> bool {
    matches!(s, "Rejected" | "Withdrawn" | "Hired" | "Offer declined")
}
pub fn validate(row: &Value) -> Outcome<()> {
    for k in ["position", "candidate"] {
        require(
            (row["kind"] == k) == row.get(k).is_some(),
            "Supply matching hiring details.",
        )?;
    }
    if row["kind"] == "position" {
        let p = &row["position"];
        return require(
            keys(
                p,
                3 + usize::from(p.get("screening").is_some())
                    + usize::from(p.get("rounds").is_some()),
            ) && p.get("rounds").is_none_or(interview_plan)
                && p.get("screening").is_none_or(screening_plan)
                && matches!(p["seats"].as_u64(), Some(1..=10000))
                && valid("role", &p["skills"])
                && matches!(field(p, "state"), "Open" | "Paused" | "Closed"),
            "Choose a position status and positive headcount.",
        );
    }
    if row["kind"] != "candidate" {
        return Ok(());
    }
    let c = &row["candidate"];
    require(
        keys(
            c,
            13 + usize::from(c.get("offers").is_some())
                + usize::from(c.get("memberId").is_some())
                + usize::from(c.get("cvPdf").is_some())
                + usize::from(c.get("screening").is_some()),
        ) && c
            .get("cvPdf")
            .is_none_or(|file| c["cv"] == "" && cv_pdf(file))
            && c.get("screening").is_none_or(|report| screening(report, c))
            && valid("projectId", &c["positionId"])
            && c.get("memberId").is_none_or(|v| valid("id", v))
            && ["skills", "email", "next", "reason"]
                .iter()
                .all(|k| valid("role", &c[k]))
            && valid("target", &c["followUp"])
            && ["linkedin", "github", "cv"]
                .iter()
                .all(|k| c[k] == "" || valid("joinUrl", &c[k]))
            && matches!(
                field(c, "source"),
                "CV" | "LinkedIn"
                    | "GitHub"
                    | "Referral"
                    | "Inbound"
                    | "Direct outreach"
                    | "Recruiter"
                    | "Other"
            ),
        "Check candidate details and use HTTPS profile links.",
    )?;
    require(
        c["outreach"].as_array().is_some_and(|a| {
            a.len() <= 500
                && a.iter()
                    .all(|o| keys(o, 2) && day(&o["day"]) && note(&o["note"]))
        }),
        "Check outreach dates and notes.",
    )?;
    require(
        c["interviews"]
            .as_array()
            .is_some_and(|a| a.len() <= 200 && a.iter().all(interview)),
        "Check interview details and feedback.",
    )?;
    let trail = c["trail"]
        .as_array()
        .ok_or_else(|| Problem::invalid("Record a stage."))?;
    require(
        !trail.is_empty() && trail.len() <= 200 && trail[0]["stage"] == "Sourced",
        "Start with a sourcing date.",
    )?;
    let mut prior = "";
    let mut date = "";
    for t in trail {
        let s = field(t, "stage");
        require(
            keys(t, 2)
                && day(&t["day"])
                && field(t, "day") >= date
                && !final_stage(prior)
                && s != prior
                && match s {
                    "Hired" => prior == "Offer",
                    "Offer declined" => prior == "Offer" && note(&c["reason"]),
                    "Rejected" | "Withdrawn" => note(&c["reason"]),
                    "Sourced" | "CV screening" | "Screening" | "Technical" | "System design"
                    | "Behavioral" | "Offer" => true,
                    _ => false,
                },
            "Check the stage dates, offer and decision reason.",
        )?;
        prior = s;
        date = field(t, "day");
    }
    if let Some(history) = c.get("offers") {
        require(
            valid_offers(history, trail),
            "Check offer terms, dates and sent status.",
        )?;
    }
    Ok(())
}

// A visit is the index of the Offer stage in the immutable trail, even for same-day returns.
fn valid_offers(history: &Value, trail: &[Value]) -> bool {
    let Some(events) = history.as_array() else {
        return false;
    };
    if events.len() > 500 {
        return false;
    }
    let mut events = events.iter().peekable();
    for (visit, step) in trail
        .iter()
        .enumerate()
        .filter(|(_, s)| s["stage"] == "Offer")
    {
        let end = trail.get(visit + 1);
        let mut date = field(step, "day");
        let mut drafted = false;
        let mut sent = false;
        while let Some(event) = events.next_if(|e| e["visit"].as_u64() == Some(visit as u64)) {
            if !day(&event["day"]) || field(event, "day") < date {
                return false;
            }
            date = field(event, "day");
            match field(event, "kind") {
                "Draft"
                    if keys(event, 6)
                        && note(&event["compensation"])
                        && valid("start", &event["start"])
                        && valid("start", &event["deadline"])
                        && (event["deadline"] == ""
                            || event["start"] == ""
                            || field(event, "deadline") <= field(event, "start")) =>
                {
                    drafted = true;
                    sent = false;
                }
                "Sent" if keys(event, 3) && drafted && !sent => sent = true,
                "Response" if keys(event, 4) && sent && note(&event["note"]) => (),
                _ => return false,
            }
        }
        if let Some(exit) = end {
            if date > field(exit, "day")
                || (!sent && matches!(field(exit, "stage"), "Hired" | "Offer declined"))
            {
                return false;
            }
        }
    }
    events.next().is_none()
}

pub fn links(records: &HashMap<&str, &Value>) -> Outcome<()> {
    let mut filled = HashMap::new();
    let mut team = HashSet::new();
    for row in records.values().filter(|r| r["kind"] == "candidate") {
        let c = &row["candidate"];
        let role = field(c, "positionId");
        let position = records.get(role);
        require(
            (role.is_empty() && !matches!(stage(c), "Offer" | "Hired"))
                || position.is_some_and(|p| p["kind"] == "position"),
            "Choose a position before making an offer.",
        )?;
        if stage(c) == "Hired" {
            let count = filled.entry(role).or_insert(0u64);
            *count += 1;
            require(
                *count
                    <= position.unwrap()["position"]["seats"]
                        .as_u64()
                        .unwrap_or_default(),
                "All seats are filled. Increase headcount first.",
            )?;
            let id = field(c, "memberId");
            require(
                team.insert(id) && records.get(id).is_some_and(|p| p["kind"] == "person"),
                "Link each hire to a unique Team member.",
            )?;
        } else {
            require(c.get("memberId").is_none(), "Only hires can link to Team.")?;
        }
    }
    Ok(())
}

// Build the new member before validating the combined graph. The caller commits both rows together.
pub fn handoff(row: &mut Value, prior: Option<&Value>, items: &[Value]) -> Outcome<Option<Value>> {
    if row["kind"] != "candidate" {
        return Ok(None);
    }
    let c = &row["candidate"];
    let old = prior.map(|p| &p["candidate"]).unwrap_or(&Value::Null);
    // Older imported profiles can still be edited until a CV is attached.
    require(
        c.get("cvPdf").is_some()
            || c["cv"] != ""
            || (old["cv"] == "" && old.get("cvPdf").is_none()),
        "Attach a PDF or add an HTTPS link to the candidate’s CV.",
    )?;
    let previous = stage(old);
    let next = stage(c);
    if let Some(trail) = old["trail"].as_array() {
        let updated = c["trail"].as_array().unwrap();
        require(
            updated.starts_with(trail) && updated.len() <= trail.len() + 1,
            "Keep stage history and change one stage at a time.",
        )?;
    }
    require(
        old["memberId"] == c["memberId"]
            && (previous != "Hired" || old["positionId"] == c["positionId"]),
        "Keep the original hire and position linked.",
    )?;
    let saved = old["offers"].as_array();
    let history = c["offers"].as_array();
    if let Some(saved) = saved {
        require(
            history.is_some_and(|a| a.starts_with(saved)),
            "Keep the original offer history.",
        )?;
    }
    if let (Some(history), Some(trail)) = (history, old["trail"].as_array()) {
        let count = saved.map_or(0, Vec::len);
        require(
            history[count..].iter().all(|e| {
                previous == "Offer" && e["visit"].as_u64() == Some((trail.len() - 1) as u64)
            }),
            "Record changes in the current offer only.",
        )?;
    }
    let role = field(c, "positionId");
    let position = items
        .iter()
        .find(|p| p["kind"] == "position" && p["id"] == role);
    if !role.is_empty()
        && (old["positionId"] != role
            || previous != next && !matches!(next, "Withdrawn" | "Rejected" | "Offer declined"))
    {
        require(
            position.is_some_and(|p| p["position"]["state"] == "Open"),
            "Choose an open position.",
        )?;
    }
    if next != "Hired" || previous == "Hired" {
        return Ok(None);
    }
    require(previous == "Offer", "Save the offer before accepting it.")?;
    let job = position.ok_or_else(|| Problem::invalid("Select a position first."))?;
    let mut member = lifecycle::draft("person", None);
    member["title"] = row["title"].clone();
    member["role"] = job["title"].clone();
    member["onboarding"] = super::onboarding::for_hire(job);
    if let Some(terms) = history.and_then(|a| a.iter().rev().find(|e| e["kind"] == "Draft")) {
        member["onboarding"]["start"] = terms["start"].clone();
    }
    lifecycle::stamp(&mut member, None, chrono::Local::now());
    row["candidate"]["memberId"] = member["id"].clone();
    Ok(Some(member))
}
pub fn allow_delete(items: &[Value], row: &Value) -> Outcome<()> {
    if !matches!(field(row, "kind"), "person" | "position") {
        return Ok(());
    }
    let linked = items.iter().any(|r| {
        r["kind"] == "candidate"
            && (r["candidate"]["positionId"] == row["id"]
                || r["candidate"]["memberId"] == row["id"])
    });
    require(
        !linked,
        "This record is linked to hiring history. Close the position or remove the candidate link first.",
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{domain::change, model::Workspace};
    use serde_json::json;
    fn position() -> Value {
        json!({"title":"Engineer","id":"job","position":{"state":"Open","seats":1,"skills":"SQL"}})
    }
    fn offer(id: &str) -> Value {
        json!({"title":"Sample Applicant","id":id,"body":"Recruiting only",
            "candidate":{"positionId":"job","source":"Referral","skills":"SQL","next":"","followUp":"",
            "email":"one@example.org","cv":"https://example.org/cv","linkedin":"","github":"","outreach":[],"reason":"",
            "interviews":[],"trail":[{"day":"2026-01-01","stage":"Sourced"},{"day":"2026-01-02","stage":"Offer"}]}})
    }
    #[test]
    fn one_cv_pdf_can_replace_a_link() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let mut data = Workspace::default();
        change(&mut data, "position", None, "POST", position()).unwrap();
        let mut r = offer("pdf");
        let file = json!({"name":"cv.pdf","base64": STANDARD.encode(b"%PDF-1.7\n%%EOF\n")});
        r["candidate"]["cvPdf"] = file.clone();
        assert!(change(&mut data, "candidate", None, "POST", r.clone()).is_err());
        r["candidate"]["cv"] = json!("");
        change(&mut data, "candidate", None, "POST", r.clone()).unwrap();
        for bad in [json!("garbage"), json!(STANDARD.encode(b"not a pdf"))] {
            r["candidate"]["cvPdf"]["base64"] = bad;
            assert!(change(&mut data, "candidate", Some("pdf"), "PUT", r.clone()).is_err());
        }
        assert_eq!(data.items[0]["candidate"]["cvPdf"], file);
        r["candidate"].as_object_mut().unwrap().remove("cvPdf");
        assert!(change(&mut data, "candidate", Some("pdf"), "PUT", r).is_err());
    }
    #[test]
    fn require_cv_for_new_candidates_and_keep_existing_links() {
        let mut data = Workspace::default();
        change(&mut data, "position", None, "POST", position()).unwrap();
        let mut missing = offer("a");
        missing["candidate"]["source"] = json!("CV");
        missing["candidate"]["cv"] = json!("");
        assert!(change(&mut data, "candidate", None, "POST", missing.clone()).is_err());
        let mut sourced = missing.clone();
        sourced["candidate"]["cv"] = json!("https://example.org/resume");
        change(&mut data, "candidate", None, "POST", sourced).unwrap();
        assert!(change(&mut data, "candidate", Some("a"), "PUT", missing.clone()).is_err());
        data.items[0]["candidate"]["cv"] = json!("");
        change(&mut data, "candidate", Some("a"), "PUT", missing).unwrap();
        change(&mut data, "candidate", Some("a"), "PUT", offer("a")).unwrap();
    }
    #[test]
    fn offer_revisions_are_private_and_only_sent_terms_can_be_accepted() {
        let mut data = Workspace::default();
        change(&mut data, "position", None, "POST", position()).unwrap();
        let mut r = offer("a");
        let draft = json!({"visit":1,"day":"2026-01-02","kind":"Draft","compensation":"Private amount","start":"2026-02-01","deadline":"2026-01-12"});
        let sent = json!({"visit":1,"day":"2026-01-02","kind":"Sent"});
        let reply =
            json!({"visit":1,"day":"2026-01-02","kind":"Response","note":"Later start please"});
        r["candidate"]["offers"] = json!([draft, sent, reply]);
        change(&mut data, "candidate", None, "POST", r.clone()).unwrap();
        let mut revised = draft.clone();
        revised["start"] = json!("2026-03-01");
        let update = |data: &mut Workspace, r: &Value| {
            change(data, "candidate", Some("a"), "PUT", r.clone())
        };
        for bad in [
            json!([]),
            json!([revised, sent]),
            json!([draft, sent, reply, sent]),
            json!([draft,sent,reply,{"visit":0,"kind":"Sent","day":"2026-01-02"}]),
        ] {
            r["candidate"]["offers"] = bad;
            assert!(update(&mut data, &r).is_err());
        }
        r["candidate"]["trail"]
            .as_array_mut()
            .unwrap()
            .push(json!({"day":"2026-01-03","stage":"Hired"}));
        r["candidate"]["offers"] = json!([draft, sent, reply, revised]);
        assert!(update(&mut data, &r).is_err());
        r["candidate"]["offers"] = json!([draft, sent, reply, revised, sent]);
        update(&mut data, &r).unwrap();
        let member = data.items.iter().find(|r| r["kind"] == "person").unwrap();
        assert_eq!(member["onboarding"]["start"], "2026-03-01");
        assert!(!member.to_string().contains("Private amount"));
        assert!(!member.to_string().contains("Later start please"));
    }
    fn hire(data: &mut Workspace, id: &str) -> Outcome<()> {
        let mut r = offer(id);
        r["candidate"]["trail"]
            .as_array_mut()
            .unwrap()
            .push(json!({"stage":"Hired","day":"2026-01-03"}));
        change(data, "candidate", Some(id), "PUT", r)
    }
    #[test]
    fn hiring_preserves_history_and_only_copies_name_and_role_once() {
        let mut data = Workspace::default();
        change(&mut data, "position", None, "POST", position()).unwrap();
        for id in ["a", "b"] {
            change(&mut data, "candidate", None, "POST", offer(id)).unwrap();
        }
        hire(&mut data, "a").unwrap();
        let id = field(&data.items[0]["candidate"], "memberId").to_owned();
        change(
            &mut data,
            "candidate",
            Some("a"),
            "PATCH",
            json!({"body":"Second note"}),
        )
        .unwrap();
        assert_eq!(data.items.len(), 4);
        let member = data.items.iter().find(|r| r["id"] == id).unwrap();
        assert_eq!(member["title"], "Sample Applicant");
        assert_eq!(member["role"], "Engineer");
        assert_eq!(member["body"], "");
        assert!(member.get("candidate").is_none());
        assert_eq!(member["onboarding"]["stage"], 0);
        assert_eq!(member["onboarding"]["lists"].as_array().unwrap().len(), 6);
        let before = data.items.clone();
        assert!(hire(&mut data, "b").is_err());
        assert!(change(&mut data, "candidate", Some("a"), "PUT", offer("a")).is_err());
        assert!(change(&mut data, "position", Some("job"), "DELETE", Value::Null).is_err());
        assert!(change(&mut data, "person", Some(&id), "DELETE", Value::Null).is_err());
        assert_eq!(before, data.items);
    }
    #[test]
    fn cv_screening_is_a_stage_separate_from_the_screening_interview() {
        let mut data = Workspace::default();
        change(&mut data, "position", None, "POST", position()).unwrap();
        let mut r = offer("app");
        r["candidate"]["trail"][1]["stage"] = json!("CV screening");
        change(&mut data, "candidate", None, "POST", r.clone()).unwrap();
        r["candidate"]["trail"]
            .as_array_mut()
            .unwrap()
            .push(json!({"day":"2026-01-03","stage":"Screening"}));
        change(&mut data, "candidate", Some("app"), "PUT", r).unwrap();
    }
    #[test]
    fn round_templates_have_unique_names_and_valid_durations() {
        let mut data = Workspace::default();
        let mut job = position();
        job["position"]["rounds"] =
            json!(
                ["Technical", "Screening", "System design", "Behavioral"].map(
                    |round| json!({"round":round,"minutes":45,"focus":"API","interviewer":"Sam"})
                )
            );
        change(&mut data, "position", None, "POST", job.clone()).unwrap();
        let mut plan = job["position"]["rounds"].clone();
        plan[0]["disabled"] = json!(true);
        assert!(interview_plan(&plan));
        for row in plan.as_array_mut().unwrap() {
            row["disabled"] = json!(true);
        }
        assert!(!interview_plan(&plan));
        for (name, v) in [
            ("minutes", json!(0)),
            ("round", json!("Technical")),
            ("focus", json!(true)),
            ("disabled", json!("yes")),
        ] {
            let mut bad = job.clone();
            bad["position"]["rounds"][1][name] = v;
            assert!(change(&mut data, "position", Some("job"), "PUT", bad).is_err());
        }
    }
    #[test]
    fn positions_allow_only_supported_screening_rules() {
        let mut data = Workspace::default();
        let mut job = position();
        let rule = json!({"label":"Go","detail":"Production use","priority":"Required"});
        job["position"]["screening"] = json!({"method":"codex","rules":[rule]});
        change(&mut data, "position", None, "POST", job.clone()).unwrap();
        for invalid in [
            json!({"method":"unknown","rules":[rule]}),
            json!({"method":"local","rules":[]}),
            json!({"method":"manual","rules":[rule,rule]}),
        ] {
            job["position"]["screening"] = invalid;
            assert!(change(&mut data, "position", Some("job"), "PUT", job.clone()).is_err());
        }
    }
    #[test]
    fn screening_only_stores_bounded_evidence_for_the_assigned_position() {
        let mut data = Workspace::default();
        change(&mut data, "position", None, "POST", position()).unwrap();
        let mut r = offer("app");
        let review = json!({"positionId":"job","version":1,"day":"2026-01-01","method":"local",
            "findings":[{"requirement":"SQL","excerpt":"Wrote SQL.","question":"What changed?"}]});
        r["candidate"]["screening"] = review.clone();
        change(&mut data, "candidate", None, "POST", r.clone()).unwrap();
        for (key, bad) in [
            ("positionId", json!("elsewhere")),
            ("findings", json!([])),
            ("rawCV", json!("must not persist")),
            ("method", json!("fake")),
        ] {
            let mut invalid = r.clone();
            invalid["candidate"]["screening"][key] = bad;
            assert!(change(&mut data, "candidate", Some("app"), "PUT", invalid).is_err());
        }
        assert_eq!(data.items[0]["candidate"]["screening"], review);
        let reviewer = json!({"decision":"Follow up","note":"Check scale."});
        r["candidate"]["screening"]["findings"][0]["reviewer"] = reviewer.clone();
        change(&mut data, "candidate", Some("app"), "PUT", r.clone()).unwrap();
        for invalid in [
            json!({"decision":"Hire","note":""}),
            json!({"decision":"Confirmed","note":"x".repeat(1001)}),
            json!({"decision":"Pending","note":"","raw":"cv"}),
        ] {
            r["candidate"]["screening"]["findings"][0]["reviewer"] = invalid;
            assert!(change(&mut data, "candidate", Some("app"), "PUT", r.clone()).is_err());
        }
        assert_eq!(
            data.items[0]["candidate"]["screening"]["findings"][0]["reviewer"],
            reviewer
        );
    }
    #[test]
    fn scorecards_accept_optional_strengths_and_concerns() {
        let mut row = json!({"round":"Technical","interviewer":"Lee","day":"2026-02-20",
            "time":"12:00","minutes":45,"canceled":false,"review":{"at":1771600000000_i64,
            "score":4,"recommendation":"Yes","feedback":"Explained the trade-offs."}});
        assert!(super::interview(&row));
        row["review"]["strengths"] = json!("Good test coverage.");
        row["review"]["concerns"] = json!("Did not cover timeouts.");
        assert!(super::interview(&row));
        let rating = json!({"criterion":"Testing","score":4,"note":"Tested timeouts."});
        row["review"]["ratings"] = json!([rating]);
        assert!(super::interview(&row));
        for invalid in [
            json!(null),
            json!([{"criterion":" ","score":3,"note":""}]),
            json!([rating,{"criterion":" testing ", "score":3,"note":""}]),
            json!([{"criterion":"Testing","score":6,"note":""}]),
            json!([{"criterion":"Testing","score":4,"note":false}]),
        ] {
            row["review"]["ratings"] = invalid;
            assert!(!super::interview(&row));
        }
        row["review"]["ratings"] = json!([rating]);
        row["review"]["concerns"] = json!("x".repeat(4097));
        assert!(!super::interview(&row));
        row["review"]["concerns"] = json!(false);
        assert!(!super::interview(&row));
    }
    #[test]
    fn invalid_applications_and_interviews_leave_no_partial_records() {
        let mut data = Workspace::default();
        assert!(change(&mut data, "candidate", None, "POST", offer("a")).is_err());
        change(&mut data, "position", None, "POST", position()).unwrap();
        for (key, value) in [
            ("github", json!("javascript:bad")),
            ("memberId", json!("fake")),
            ("source", json!("unknown")),
            (
                "interviews",
                json!([{"round":"Technical","interviewer":"Lee","day":"2026-02-31","time":"12:00","minutes":45,"canceled":false}]),
            ),
            (
                "trail",
                json!([{"stage":"Sourced","day":"2026-01-01"},{"stage":"Hired","day":"2026-01-02"}]),
            ),
            (
                "trail",
                json!([{"stage":"Sourced","day":"2026-01-02"},{"stage":"Technical","day":"2026-01-01"}]),
            ),
        ] {
            let mut r = offer("app");
            r["candidate"][key] = value;
            assert!(
                change(&mut data, "candidate", None, "POST", r).is_err(),
                "{key}"
            );
        }
        assert_eq!(data.items.len(), 1);
    }
}
