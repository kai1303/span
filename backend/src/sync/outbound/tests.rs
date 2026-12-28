use super::*;
pub(super) fn deliver(job: &Job, preview: &Preview) -> Result<Link, Failure> {
    assert_eq!(job.fingerprint, preview.fingerprint());
    let id = job.link.as_ref().map_or(&job.id, |l| &l.id).clone();
    Ok(Link {
        url: format!("https://example.org/{id}"),
        id,
        stamp: job.id.clone(),
        destination: job.target.clone(),
    })
}
fn post(title: &str, overwrite: bool) -> Publish {
    Publish {
        provider: Provider::Github,
        confirm_send: None,
        departure: None,
        target: "demo/tools".into(),
        version: 0,
        overwrite,
        preview: Preview::build(
            &json!({"kind":"issue","title":title,"body":"private"}),
            false,
        )
        .unwrap(),
    }
}
#[test]
fn gate_duplicates_and_conflicts() {
    let mut ledger = Ledger::default();
    let enqueue = |ledger: &mut Ledger, title: &str, overwrite: bool| {
        ledger.enqueue("task", post(title, overwrite), "viewer".into())
    };
    let first = enqueue(&mut ledger, "One", false).unwrap();
    assert!(enqueue(&mut ledger, "Two", false).is_err());
    ledger.jobs[0].link = Some(deliver(&first, &post("One", false).preview).unwrap());
    ledger.jobs[0].phase = Phase::Sent;
    assert!(enqueue(&mut ledger, "One", false).is_err());
    ledger.jobs[0].phase = Phase::Conflict;
    ledger.jobs[0].conflict = Some("remote".into());
    assert!(enqueue(&mut ledger, "Two", false).is_err());
    let accepted = enqueue(&mut ledger, "Two", true).unwrap();
    assert_eq!(accepted.expected(), Some("remote"));
    assert_eq!(accepted.link.unwrap().id, first.id);
    assert_eq!(ledger.jobs.len(), 1);
}
#[test]
fn private_records_are_excluded() {
    for kind in ["growth", "budget", "person", "commitment", "project"] {
        assert!(Preview::build(&json!({"kind":kind,"title":"private"}), false).is_err());
    }
    assert!(Preview::build(
        &json!({"kind":"issue","title":"private","labels":["Milestone"]}),
        false
    )
    .is_err());
    assert!(Preview::build(
        &json!({"kind":"document","category":"Meeting notes","title":"1:1","body":"private"}),
        true
    )
    .is_err());
    let choices = Choices {
        repos: vec!["demo/tools".into()],
        github_user: "viewer".into(),
        linear: true,
        linear_key: "key".into(),
        ..Default::default()
    };
    assert!(choices.binding(Provider::Github, "other/tools").is_err());
    assert!(choices.binding(Provider::Linear, "ENG-1").is_err());
    assert!(choices.binding(Provider::GoogleCalendar, "me").is_err());
}
#[tokio::test]
#[ignore = "uses isolated ClickHouse"]
async fn interrupted_deliveries() {
    let store = Store::new_calendar_fixture().await;
    let service = Service::start(store.clone());
    let mut ledger = Ledger::default();
    ledger
        .enqueue("one", post("One", false), "viewer".into())
        .unwrap();
    ledger
        .enqueue("two", post("Two", false), "viewer".into())
        .unwrap();
    ledger.jobs[0].phase = Phase::Sending;
    service.save(0, &ledger).await.unwrap();
    service.recover().await.unwrap();
    let (_, mut saved) = service.load().await.unwrap();
    assert_eq!(saved.jobs[0].phase, Phase::Uncertain);
    assert_eq!(saved.jobs[1].phase, Phase::Failed);
    assert!(saved
        .enqueue("one", post("One", false), "viewer".into())
        .is_ok());
    assert!(saved
        .enqueue("two", post("Two", false), "viewer".into())
        .is_err());
    store.drop_calendar_fixture().await;
}

#[test]
fn restrict_channel_site_and_space() {
    let choices = Choices {
        slack: true,
        slack_key: "slack".into(),
        jira: Some("https://demo.atlassian.net/ENG".into()),
        jira_key: "jira".into(),
        googlemeet: true,
        meet_key: "meet".into(),
        ..Default::default()
    };
    for target in ["U12345678", "D12345678", "#general", "C12345678/other"] {
        assert!(choices.binding(Provider::Slack, target).is_err());
    }
    for target in [
        "https://demo.atlassian.net/DEV",
        "https://evil.example/ENG",
        "https://evil@demo.atlassian.net/ENG",
    ] {
        assert!(choices.binding(Provider::Jira, target).is_err());
        assert!(super::model::jira_parts(target).is_none() || target.ends_with("/DEV"));
    }
    assert!(choices.binding(Provider::GoogleMeet, "other").is_err());
    let mut ledger = Ledger::default();
    let mut input = post("First", false);
    input.provider = Provider::GoogleMeet;
    input.target = "Google Meet".into();
    ledger.enqueue("meeting", input, "user".into()).unwrap();
    ledger.jobs[0].phase = Phase::Sent;
    let mut next = post("Rescheduled", false);
    next.provider = Provider::GoogleMeet;
    next.target = "Google Meet".into();
    assert!(ledger.enqueue("meeting", next, "user".into()).is_err());
}

#[test]
fn gmail_requires_account_and_exact_confirmation() {
    let choices = Choices {
        gmail: Some("owner@example.org".into()),
        gmail_key: "key".into(),
        ..Default::default()
    };
    for target in [
        "send:wrong@example.org:a@example.org",
        "draft:owner@example.org:foo",
        "send:owner@example.org:a@b.com\r\nBcc: b@c.com",
        "send:owner@example.org:a@b.com,b@c.com",
        "draft:owner@example.org:a@..com",
        "send:owner@example.org:a@-host.com",
    ] {
        assert!(choices.binding(Provider::Gmail, target).is_err());
    }
    let attempt = |confirmation: Option<&str>, body: bool| {
        let mut p = post("Review", false);
        p.provider = Provider::Gmail;
        p.target = "send:owner@example.org:team+dev@example.org".into();
        p.confirm_send = confirmation.map(str::to_owned);
        p.preview.description = body.then(|| "Update".into());
        let binding = choices.binding(p.provider, &p.target).unwrap();
        Ledger::default().enqueue("r", p, binding)
    };
    assert!(attempt(None, true).is_err());
    assert!(attempt(Some("wrong@example.org"), true).is_err());
    assert!(attempt(Some("team+dev@example.org"), false).is_err());
    assert_eq!(
        attempt(Some("team+dev@example.org"), true).unwrap().phase,
        Phase::Authorizing
    );
}
