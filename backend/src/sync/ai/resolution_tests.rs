use super::{
    claims::{Batch, Claim},
    knowledge_input::Cursor,
    ontology::Ontology,
    resolution,
    temporal::Period,
    Agent,
};
use crate::sync::apps::model::Row;
use chrono::NaiveDate;
use serde_json::json;

fn sample(app: &str, body: &str) -> (String, Row) {
    (
        app.into(),
        Row {
            title: "Fixture".into(),
            detail: format!("{app}/{body}"),
            body: body.into(),
            url: String::new(),
        },
    )
}
fn claim(
    app: &str,
    from: &str,
    subject: &str,
    verb: &str,
    to: &str,
    object: &str,
    range: &str,
) -> Claim {
    let quote = format!("{subject} {verb} {object}");
    let body = format!("{quote}{range}.");
    let batch = Batch::new(vec![sample(app, &body)], Cursor::new());
    let finding = json!({"source":1,"subject":subject,"relation":"custom","pattern":{"from":from,"verb":verb,"to":to},"object":object,"quote":quote});
    batch
        .decode(&json!([finding]).to_string())
        .unwrap()
        .remove(0)
}
fn day(d: &str) -> NaiveDate {
    d.parse().unwrap()
}
#[test]
fn identity_needs_independent_support_and_reverses_without_it() {
    let o = Ontology::default();
    let alias = |app, name| claim(app, "api", name, "is also known as", "api", "PayEdge", "");
    let fact = |app, name| claim(app, "api", name, "runs on", "environment", "Staging", "");
    let mut claims = vec![
        alias("slack", "Billing API"),
        fact("slack", "PayEdge"),
        fact("documents", "Billing-API"),
    ];
    resolution::reconcile(&o, &mut claims, Some(&[]), day("2026-04-01"));
    assert!(claims.iter().all(|c| !c.approved));
    claims.push(alias("googlemeet", "Billing API"));
    resolution::reconcile(&o, &mut claims, Some(&[]), day("2026-04-01"));
    assert!(claims.iter().all(|c| c.approved));
    let view = o.links(&claims);
    assert_eq!(view[1]["canonicalSubject"], "Billing API");
    assert_eq!(view[1]["subject"], "PayEdge");
    assert_eq!(view[1]["quote"], "PayEdge runs on Staging");
    assert_eq!(view[2]["canonicalSubject"], "Billing API");
    claims.push(alias("documents", "Different API"));
    resolution::reconcile(&o, &mut claims, None, day("2026-04-01"));
    assert!(claims.iter().all(|c| !c.approved));
    assert_eq!(o.links(&claims)[0]["conflict"], true);
    claims.pop();
    resolution::reconcile(&o, &mut claims, Some(&[]), day("2026-04-01"));
    claims.pop();
    resolution::reconcile(&o, &mut claims, None, day("2026-04-01"));
    assert!(claims.iter().all(|c| !c.approved));
    assert!(o.links(&claims)[1].get("canonicalSubject").is_none());
}

#[test]
fn date_boundaries_recompute_and_withdrawal_reopens_the_previous_interval() {
    let o = Ontology::default();
    let mut claims = vec![];
    for (department, range) in [
        ("Operations", " from 2025-01-01"),
        ("Engineering", " from 2026-05-01"),
    ] {
        for app in ["slack", "documents"] {
            claims.push(claim(
                app,
                "team",
                "Platform Team",
                "is part of",
                "department",
                department,
                range,
            ));
        }
    }
    resolution::reconcile(&o, &mut claims, Some(&[]), day("2026-04-30"));
    let view = o.links(&claims);
    assert_eq!(view[0]["validUntil"], "2026-05-01");
    assert_eq!(view[0]["temporalStatus"], "current");
    assert_eq!(view[2]["temporalStatus"], "scheduled");
    let mut claims: Vec<Claim> = serde_json::from_value(json!(claims)).unwrap();
    resolution::reconcile(&o, &mut claims, None, day("2026-05-01"));
    let view = o.links(&claims);
    assert_eq!(view[0]["temporalStatus"], "past");
    assert_eq!(view[0]["superseded"], true);
    assert_eq!(view[2]["temporalStatus"], "current");
    claims.pop();
    resolution::reconcile(&o, &mut claims, None, day("2026-05-01"));
    assert!(claims[0].approved && claims[0].resolved.current());
    assert!(o.links(&claims)[0].get("validUntil").is_none());
    assert!(!claims[2].approved);
}

#[test]
fn no_guessed_dates_or_inverted_intervals() {
    assert!(Period::read("from 2025-02-29").is_none());
    assert!(Period::read("from 2025-03-10 until 2025-03-01").is_none());
    assert!(Period::read("from 2025-01-01 from 2026-01-01").is_none());
    let p = Period::read("Effective 2024-02-29, A runs on B through 2024-03-01.").unwrap();
    assert_eq!(p.status(day("2024-03-01")), "current");
    assert_eq!(p.status(day("2024-03-02")), "past");
    assert_eq!(Period::read("A runs on B.").unwrap().start, None);
}

#[tokio::test]
#[ignore = "runs configured Codex only on synthetic alias and dated statements"]
async fn live_codex_resolution() {
    let shared="Billing API is also known as PayEdge. From 2025-01-01, Platform Team is part of Operations Department. From 2026-05-01, Platform Team is part of Engineering Department.";
    let batch = Batch::new(
        vec![
            sample("slack", &format!("{shared} PayEdge runs in Staging.")),
            sample("googlemeet", shared),
            sample("documents", "Billing API runs on Staging."),
        ],
        Cursor::new(),
    );
    let o = Ontology::default();
    let mut claims = batch.extract(Agent::Codex, false, &o, &[]).await.unwrap();
    resolution::reconcile(&o, &mut claims, Some(&[]), day("2026-05-01"));
    let view = o.links(&claims);
    let count = |k: &str, v: &str| {
        view.iter()
            .filter(|c| c[k] == v && c["automatic"] == true)
            .count()
    };
    let stats = (
        count("temporalStatus", "past"),
        count("temporalStatus", "current"),
        count("canonicalSubject", "Billing API"),
    );
    eprintln!("Synthetic dated/alias extraction, past, current dated, resolved: {stats:?}");
    assert!(stats.0 >= 2 && stats.1 >= 2 && stats.2 >= 1);
}

#[test]
fn dated_ownership_respects_saved_owner_and_keeps_verified_history() {
    let records = [
        json!({"kind":"project","id":"m","title":"Migration","owner":"lee"}),
        json!({"kind":"person","id":"sam","title":"Sam"}),
        json!({"kind":"person","id":"lee","title":"Lee"}),
    ];
    let mut claims = vec![];
    for (owner, date) in [("Sam", "2025-01-01"), ("Lee", "2026-02-01")] {
        let quote = format!("From {date}, Migration is owned by {owner}.");
        for app in ["documents", "slack"] {
            let batch = Batch::new(vec![sample(app, &quote)], Cursor::new());
            let finding = json!({"source":1,"subject":"Migration","relation":"ownedBy","object":owner,"quote":quote});
            claims.extend(batch.decode(&json!([finding]).to_string()).unwrap());
        }
    }
    let o = Ontology::default();
    resolution::reconcile(&o, &mut claims, Some(&records), day("2026-03-01"));
    assert!(claims.iter().all(|c| c.approved));
    let view = o.links(&claims);
    assert_eq!(view[0]["objectId"], "sam");
    assert_eq!(view[0]["temporalStatus"], "past");
    assert_eq!(view[2]["objectId"], "lee");
    assert_eq!(view[2]["temporalStatus"], "current");
}

#[test]
fn clipped_quotes_preserve_dates_without_borrowing_the_next_sentence() {
    use super::temporal::evidence;
    let body = "A runs on B. From 2025-01-01, C runs on D until 2026-01-01.";
    assert_eq!(evidence(body, "A runs on B.").unwrap(), "A runs on B.");
    assert_eq!(
        evidence(body, "C runs on D").unwrap(),
        "From 2025-01-01, C runs on D until 2026-01-01"
    );
    assert!(evidence(
        "From 2025-01-01, A runs on B. From 2025-02-01, A runs on B.",
        "A runs on B."
    )
    .is_none());
}

#[test]
fn canonical_predicate_requires_same_verified_signature_and_direction() {
    let mut p = super::ontology::Pattern {
        from: "api".into(),
        verb: "runs on".into(),
        to: "environment".into(),
    };
    let verify =
        |p: &super::ontology::Pattern| p.verified("PayEdge runs in Staging.", "PayEdge", "Staging");
    assert_eq!(verify(&p).unwrap().verb, "runs on");
    p.verb = "calls".into();
    assert!(verify(&p).is_none());
    p.verb = "runs on".into();
    assert!(p
        .verified("PayEdge never runs in Staging.", "PayEdge", "Staging")
        .is_none());
    p.to = "team".into();
    assert!(verify(&p).is_none());
}

#[test]
fn confidence_counts_providers_per_fact_and_interval_and_never_approves() {
    let o = Ontology::default();
    let fact = |app, range| {
        claim(
            app,
            "api",
            "Billing API",
            "runs on",
            "environment",
            "Staging",
            range,
        )
    };
    let mut claims = vec![
        fact("slack", ""),
        fact("slack", ""),
        fact("documents", " until 2023-01-01"),
    ];
    let reconcile =
        |claims: &mut [Claim]| resolution::reconcile(&o, claims, None, day("2026-04-01"));
    reconcile(&mut claims);
    let at = o.links(&claims)[0]["observedAt"].as_i64().unwrap();
    assert_eq!(claims[0].confidence(at)["providers"], 1);
    assert_eq!(claims[0].confidence(at)["score"], 45);
    assert_eq!(claims[0].confidence(at + 90 * 86400)["score"], 35);
    claims.push(fact("googlemeet", ""));
    reconcile(&mut claims);
    assert_eq!(claims[0].confidence(at)["score"], 75);
    assert!(!claims[0].approved);
    claims[0].approve(&[]).unwrap();
    assert_eq!(claims[0].confidence(at)["score"], 80);
    claims.pop();
    reconcile(&mut claims);
    assert_eq!(claims[0].confidence(at)["providers"], 1);
    assert_eq!(claims[0].confidence(at)["score"], 50);
    claims[0].resolved.conflict = true;
    assert_eq!(claims[0].confidence(at)["score"], 0);
}
