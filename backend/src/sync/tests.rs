use super::*;
use engine::{Checkpoint, Connector, Page};
use std::collections::VecDeque;
use std::sync::Mutex as Queue;
fn fixture() -> google::Feed<'static> {
    google::Feed {
        client: Box::leak(Box::new(google::http().unwrap())),
        access: "fixture",
        id: "alias/with#hash",
        now: "2026-04-02T10:00:00Z".parse().unwrap(),
    }
}
#[test]
fn request_filters_and_sync_tokens_are_mutually_exclusive() {
    let feed = fixture();
    for token in [None, Some("delta")] {
        let request = feed.request(token, Some("page")).build().unwrap();
        let url = request.url();
        assert!(url.path().contains("alias%2Fwith%23hash"));
        let params = url
            .query_pairs()
            .collect::<std::collections::HashMap<_, _>>();
        assert_eq!(params.contains_key("timeMin"), token.is_none());
        assert_eq!(params.contains_key("timeMax"), token.is_none());
        assert_eq!(params.contains_key("syncToken"), token.is_some());
        assert_eq!(params["pageToken"], "page");
        assert!(!url.as_str().contains("fixture"));
    }
}
#[test]
fn events_preserve_dates_and_drop_unneeded_private_fields() {
    let feed = fixture();
    let all=feed.change(json!({"id":"abc","start":{"date":"2026-04-02"},"end":{"date":"2026-04-03"},"description":"Discuss","attendees":[{"displayName":"Alex","responseStatus":"accepted","comment":"private"}],"extendedProperties":{"private":{"key":"private"}}})).unwrap().1.unwrap();
    assert!(!all.contains("private"));
    assert!(all.contains("Discuss") && all.contains("Alex") && all.contains("accepted"));
    let event: google::Event = serde_json::from_str(&all).unwrap();
    assert!(event.all_day);
    assert_eq!(event.title, "Busy");
    assert_eq!(
        feed.change(json!({"id":"abc","status":"cancelled"}))
            .unwrap()
            .1,
        None
    );
    assert!(feed
        .change(json!({"id":"bad","start":{"dateTime":"oops"}}))
        .is_err());
    let far = json!({"id":"a","start":{"date":"2027-01-01"},"end":{"date":"2027-01-02"}});
    assert!(feed.change(far).unwrap().1.is_none());
}
type Step = (
    Option<&'static str>,
    Option<&'static str>,
    engine::Result<Page>,
);
struct Fake(Queue<VecDeque<Step>>);
impl Connector for Fake {
    async fn page(&self, cursor: Option<&str>, next: Option<&str>) -> engine::Result<Page> {
        let (c, p, result) = self.0.lock().unwrap().pop_front().unwrap();
        assert_eq!((cursor, next), (c, p));
        result
    }
}
fn page(id: &str, value: Option<&str>, next: Option<&str>, cursor: Option<&str>) -> Page {
    Page {
        changes: vec![(id.into(), value.map(String::from))],
        next: next.map(String::from),
        cursor: cursor.map(String::from),
    }
}
#[tokio::test]
#[ignore = "uses a temporary ClickHouse database"]
async fn atomic_sync_retry_replay_delete_and_expired_cursor() {
    let store = Store::new_calendar_fixture().await;
    let fake = Fake(Queue::new(VecDeque::from([
        (None, None, Ok(page("a", Some("first"), Some("page"), None))),
        (
            None,
            Some("page"),
            Ok(page("b", Some("second"), None, Some("v1"))),
        ),
        (
            Some("v1"),
            None,
            Ok(page("a", Some("partial"), Some("page"), None)),
        ),
        (Some("v1"), Some("page"), Err(Failure::Invalid)),
        (
            Some("v1"),
            None,
            Ok(page("a", Some("first"), None, Some("v2"))),
        ),
        (Some("v2"), None, Ok(page("b", None, None, Some("v3")))),
        (Some("v3"), None, Err(Failure::Expired)),
        (None, None, Ok(page("c", Some("new"), None, Some("v4")))),
    ])));
    let name = "fixture/external";
    let run = || engine::sync(&store, name, &fake, 1777777777);
    assert_eq!(run().await.unwrap().total, 2);
    assert_eq!(run().await.unwrap_err(), Failure::Invalid);
    let (v, head, items) = store.stream::<Checkpoint>(name).await.unwrap();
    assert_eq!(v, 1);
    assert_eq!(head.cursor, "v1");
    assert_eq!(items["a"], "first");
    assert_eq!(run().await.unwrap().changed, 0);
    assert_eq!(run().await.unwrap().total, 1);
    assert!(run().await.unwrap().full);
    let (v, head, items) = store.stream::<Checkpoint>(name).await.unwrap();
    assert_eq!(v, 4);
    assert_eq!(head.cursor, "v4");
    assert_eq!(items.len(), 1);
    assert_eq!(items["c"], "new");
    assert_eq!(
        store
            .read(crate::model::Space::Personal)
            .await
            .unwrap()
            .revision,
        0
    );
    let service = Service::start(store.clone());
    assert_eq!(
        service.command(1, Action::Connect).await.unwrap_err().0,
        412
    );
    assert_eq!(
        service.command(0, Action::Connect).await.unwrap_err().0,
        403
    );
    store.drop_calendar_fixture().await;
}

#[test]
fn conference_links_are_video_only_and_https() {
    let details = event_detail::Details::from_google(&json!({
        "htmlLink":"javascript:alert(1)",
        "hangoutLink":"https://login:secret@example.org/",
        "conferenceData":{"entryPoints":[
          {"entryPointType":"phone","uri":"https://phone.example.org"},
          {"entryPointType":"video","uri":"http://insecure.example.org"},
          {"entryPointType":"video","uri":"https://video.example.org/call"}]},
        "recurrence":["RRULE:FREQ=WEEKLY","EXDATE:20251201"],
        "organizer":{"email":"organizer@example.org"}
    }));
    let value = serde_json::to_value(details).unwrap();
    assert_eq!(value["original"], "");
    assert_eq!(value["conference"], "https://video.example.org/call");
    assert_eq!(value["recurrence"], json!(["RRULE:FREQ=WEEKLY"]));
    assert_eq!(value["organizer"], "organizer@example.org");
    assert_ne!(
        event_detail::context_id("a", "x"),
        event_detail::context_id("b", "x")
    );
    assert_ne!(
        event_detail::context_id("a", "x"),
        event_detail::context_id("a", "y")
    );
}

#[tokio::test]
#[ignore = "uses a temporary ClickHouse database"]
async fn calendar_context_survives_incremental_moves_and_cancellation() {
    let store = Store::new_calendar_fixture().await;
    let service = Service::start(store.clone());
    let connection = Connection {
        account: "fixture".into(),
        selected: vec!["test".into()],
        ..Default::default()
    };
    service.persist(0, &connection).await.unwrap();
    let name = stream("fixture", "test");
    let old = json!({"title":"Before","start":"2026-04-02","end":"2026-04-03","busy":true,"all_day":true});
    let moved = fixture().change(json!({
        "id":"event","summary":"Moved","start":{"date":"2026-04-04"},"end":{"date":"2026-04-05"},
        "location":"Room 1","hangoutLink":"https://meet.google.com/example"
    })).unwrap().1.unwrap();
    let fake = Fake(Queue::new(VecDeque::from([
        (
            None,
            None,
            Ok(page("event", Some(&old.to_string()), None, Some("v1"))),
        ),
        (
            Some("v1"),
            None,
            Ok(page("event", Some(&moved), None, Some("v2"))),
        ),
        (Some("v2"), None, Ok(page("event", None, None, Some("v3")))),
    ])));
    let run = || engine::sync(&store, &name, &fake, 1777777777);
    assert!(run().await.unwrap().full);
    let before = service.events().await.unwrap();
    assert_eq!(before[0]["event"]["details"]["conference"], "");
    assert_eq!(
        before[0]["contextId"],
        event_detail::context_id("test", "event")
    );
    assert!(!run().await.unwrap().full);
    let after = service.events().await.unwrap();
    assert_eq!(after[0]["contextId"], before[0]["contextId"]);
    assert_eq!(after[0]["event"]["start"], "2026-04-04");
    assert_eq!(after[0]["event"]["details"]["location"], "Room 1");
    assert_eq!(
        after[0]["event"]["details"]["conference"],
        "https://meet.google.com/example"
    );
    assert_eq!(run().await.unwrap().total, 0);
    assert_eq!(service.events().await.unwrap(), json!([]));
    store.drop_calendar_fixture().await;
}
