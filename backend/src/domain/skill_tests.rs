use super::super::{change, Workspace};
use serde_json::json;

#[test]
fn reviews_require_distinct_quarters_known_skills_scores_and_evidence() {
    let mut data = Workspace::default();
    let good = json!({"quarter":"2026-Q1","target":4,"ratings":{"impact":{"self":3,"note":"Simplified checkout"}}});
    for invalid in [
        json!([good, good]),
        json!([{"quarter":"2026-Q0","target":4,"ratings":good["ratings"]}]),
        json!([{"quarter":"2026-Q2","target":6,"ratings":good["ratings"]}]),
        json!([{"quarter":"2026-Q1","target":2,"ratings":{}}]),
    ] {
        assert!(!super::valid(&invalid));
    }
    for ratings in [
        json!({"commits":{"manager":1,"note":"100"}}),
        json!({"ownership":{"manager":0,"note":"A"}}),
        json!({"ownership":{"self":3.5,"note":"A"}}),
        json!({"ownership":{"manager":4,"note":" "}}),
        json!({"ownership":{"note":"No ratings"}}),
    ] {
        let mut row = good.clone();
        row["ratings"] = ratings;
        assert!(!super::valid(&json!([row])));
    }
    let input = json!({"title":"Example","skillReviews":[good]});
    assert!(change(&mut data, "project", None, "POST", input.clone()).is_err());
    change(&mut data, "person", None, "POST", input).unwrap();
}

#[test]
fn deleted_evidence_leaves_the_written_assessment_intact() {
    let mut data = Workspace::default();
    let input = json!({"id":"person","title":"Member","skillReviews":[{"quarter":"2026-Q4","target":4,
            "ratings":{"operations":{"self":3,"manager":4,"note":"Led recovery","record":"runbook"}}}]});
    assert!(change(&mut data, "person", None, "POST", input.clone()).is_err());
    change(
        &mut data,
        "document",
        None,
        "POST",
        json!({"id":"runbook","title":"Runbook"}),
    )
    .unwrap();
    change(&mut data, "person", None, "POST", input).unwrap();
    change(&mut data, "document", Some("runbook"), "DELETE", json!({})).unwrap();
    assert_eq!(
        data.items[0]["skillReviews"][0]["ratings"]["operations"],
        json!({"self":3,"manager":4,"note":"Led recovery"})
    );
}

#[test]
fn reassigned_notes_do_not_follow_a_former_participant() {
    let mut data = Workspace::default();
    for id in ["a", "b"] {
        change(
            &mut data,
            "person",
            None,
            "POST",
            json!({"id":id,"title":id}),
        )
        .unwrap();
    }
    change(
        &mut data,
        "growth",
        None,
        "POST",
        json!({"id":"note","title":"Example","people":["a"]}),
    )
    .unwrap();
    let patch = json!({"skillReviews":[{"quarter":"2026-Q1","target":2,"ratings":{"delivery":{"manager":2,"note":"Owned a feature","record":"note"}}}]});
    assert!(change(&mut data, "person", Some("b"), "PATCH", patch.clone()).is_err());
    change(&mut data, "person", Some("a"), "PATCH", patch).unwrap();
    change(
        &mut data,
        "growth",
        Some("note"),
        "PATCH",
        json!({"people":["b"]}),
    )
    .unwrap();
    assert_eq!(
        data.items[1]["skillReviews"][0]["ratings"]["delivery"],
        json!({"manager":2,"note":"Owned a feature"})
    );
}
