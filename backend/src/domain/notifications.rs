use super::{field, BTreeMap, Outcome, Problem, Value, Workspace};
use crate::model::{NotificationRead, NotificationState};

pub fn update(data: &mut Workspace, input: Value) -> Outcome<()> {
    let reads: BTreeMap<String, NotificationRead> = serde_json::from_value(input)
        .map_err(|_| Problem::invalid("Expected notification read receipts."))?;
    // @ cannot occur in a record ID. Keep one rolling day receipt, even
    // when the briefing is entirely graph-backed and there are no records.
    let briefing = reads.get("@briefing");
    if reads.is_empty() || reads.len() > data.items.len() + usize::from(briefing.is_some()) {
        return Err(Problem::invalid("Select existing notifications."));
    }
    for read in reads.values() {
        if let Some(NotificationState::SnoozedUntil(until)) = read.state {
            if !(1..=253_402_300_799_999).contains(&until) {
                return Err(Problem::invalid("Invalid snooze time."));
            }
        }
    }
    if let Some(read) = briefing {
        // A local calendar key encoded at UTC midnight, independent of the browser offset.
        if read.reason != "briefing"
            || !(1..=253_402_300_799_999).contains(&read.updated)
            || read.updated % 86_400_000 != 0
        {
            return Err(Problem::invalid("Invalid daily briefing receipt."));
        }
        if data
            .notification_reads
            .get("@briefing")
            .is_some_and(|last| last.updated > read.updated)
        {
            return Err(Problem(
                409,
                "This briefing is out of date. Reload before marking it read.".into(),
            ));
        }
    }
    let mut matched = usize::from(briefing.is_some());
    for row in &data.items {
        let Some(read) = reads.get(field(row, "id")) else {
            continue;
        };
        if !matches!(
            read.reason.as_str(),
            "prep" | "risk" | "overdue" | "decision" | "today" | "soon"
        ) {
            return Err(Problem::invalid("Unknown notification reason."));
        }
        if row["updated"] != read.updated {
            return Err(Problem(
                409,
                "This notification changed. Reload before marking it read.".into(),
            ));
        }
        matched += 1;
    }
    if matched != reads.len() {
        return Err(Problem::invalid("Select existing notifications."));
    }
    data.notification_reads.extend(reads);
    Ok(())
}

#[test]
fn invalid_batches_never_partially_mark_records_read() {
    use serde_json::json;
    let mut data = Workspace {
        items: vec![json!({"id":"a","updated":2}), json!({"id":"b","updated":3})],
        ..Workspace::default()
    };
    let read = json!({"updated":2,"reason":"today"});
    for bad in [
        json!({}),
        json!({"a":read,"missing":read}),
        json!({"a":read,"b":read}),
        json!({"a":{"updated":2,"reason":"other"}}),
        json!({"a":{"updated":2,"reason":"today","state":"delete-record"}}),
        json!({"a":{"updated":2,"reason":"today","state":{"snoozedUntil":0}}}),
        json!({"a":{"updated":2,"reason":"soon","extra":true}}),
    ] {
        assert!(update(&mut data, bad).is_err());
        assert!(data.notification_reads.is_empty());
    }
    update(&mut data, json!({"a":read})).unwrap();
    update(&mut data, json!({"b":{"updated":3,"reason":"risk"}})).unwrap();
    assert_eq!(data.notification_reads.len(), 2);
}

#[test]
fn briefing_receipt_is_isolated_and_replaced_each_day() {
    use serde_json::json;
    let mut data = Workspace::default();
    let receipt =
        |at: u64| json!({"@briefing":{"reason":"briefing","updated":at,"state":"dismissed"}});
    let day = 86_400_000;
    assert!(update(&mut data, receipt(1)).is_err());
    assert!(update(
        &mut data,
        json!({"@briefing":{"reason":"risk","updated":day}})
    )
    .is_err());
    update(&mut data, receipt(day)).unwrap();
    update(&mut data, receipt(2 * day)).unwrap();
    assert_eq!(update(&mut data, receipt(day)).unwrap_err().0, 409);
    assert_eq!(data.notification_reads.len(), 1);
    assert!(data.items.is_empty());
    data.items.push(json!({"id":"a","updated":1}));
    assert!(update(&mut data, json!({"a":{"reason":"briefing","updated":1}})).is_err());
    update(&mut data,json!({"a":{"reason":"risk","updated":1},"@briefing":{"reason":"briefing","updated":2*day}})).unwrap();
    assert_eq!(data.notification_reads.len(), 2);
}
