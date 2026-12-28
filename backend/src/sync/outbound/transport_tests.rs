// Exercise the actual provider request builders without network or Keychain access.
use super::super::model::{Ledger, Publish};
use super::*;
use std::cell::RefCell;
use std::collections::VecDeque;
type Fixture = (&'static str, bool, Value);
tokio::task_local! {static RESPONSES:RefCell<VecDeque<Fixture>>;}
pub(super) fn mocked() -> bool {
    RESPONSES.try_with(|_| ()).is_ok()
}
pub(super) fn reply(req: RequestBuilder, write: bool) -> Result<Value> {
    let req = req.build().unwrap();
    let (endpoint, mutation, value) =
        RESPONSES.with(|queue| queue.borrow_mut().pop_front().expect("unexpected request"));
    assert_eq!(write, mutation);
    assert_eq!(req.url().path(), endpoint);
    assert!(req.headers().contains_key("authorization"));
    let data = req.body().and_then(|b| b.as_bytes()).unwrap_or_default();
    assert!(!String::from_utf8_lossy(data).contains("private"));
    if write {
        let body: Value = serde_json::from_slice(data).unwrap();
        match endpoint {
            "/api/chat.postMessage" | "/api/chat.update" => {
                assert_eq!(body["channel"], "C01234567");
                assert_eq!(body["blocks"][0]["text"]["text"], "Review");
                assert_eq!(body.get("ts").is_some(), endpoint.ends_with("update"));
            }
            "/rest/api/3/issue" | "/rest/api/3/issue/5" => {
                assert_eq!(body["fields"]["summary"], "Review");
                assert_eq!(body["fields"]["description"], Value::Null);
                assert_eq!(
                    req.method().as_str(),
                    if endpoint.ends_with("/5") {
                        "PUT"
                    } else {
                        "POST"
                    }
                );
            }
            "/gmail/v1/users/me/drafts" | "/gmail/v1/users/me/messages/send" => {
                use base64::{
                    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
                    Engine,
                };
                let send = endpoint.ends_with("send");
                assert_eq!(req.method().as_str(), "POST");
                let raw = if send {
                    &body["raw"]
                } else {
                    &body["message"]["raw"]
                };
                let mail =
                    String::from_utf8(URL_SAFE_NO_PAD.decode(raw.as_str().unwrap()).unwrap())
                        .unwrap();
                assert!(mail.starts_with("From: demo@example.org\r\nTo: team@example.org\r\n"));
                let data = mail.split_once("\r\n\r\n").unwrap().1.trim();
                assert_eq!(
                    STANDARD.decode(data).unwrap(),
                    if send { "Approved" } else { "" }.as_bytes()
                );
            }
            "/graphql" => assert!(body["query"].as_str().unwrap().contains("issueCreate")),
            "/v2/spaces" => assert_eq!(body, json!({"config":{"accessType":"RESTRICTED"}})),
            "/drive/v3/files" | "/drive/v3/files/file1" => {
                assert_eq!(body, json!({"name":"Review.md","mimeType":"text/markdown"}))
            }
            "/v1/pages" => {
                assert_eq!(body["parent"]["page_id"], PARENT);
                assert_eq!(body["children"][0]["paragraph"]["rich_text"], json!([]));
            }
            "/v1/pages/66666666-7777-4888-8999-000000000000" => assert!(body["children"].is_null()),
            "/api/annotations" => assert_eq!(body["dashboardUID"], "release"),
            "/api/annotations/7" => assert_eq!(req.method().as_str(), "PATCH"),
            "/incidents/Q123ABC/notes" | "/incidents/Q123ABC/notes/P456XYZ" => {
                assert_eq!(req.headers()["From"], "demo@example.org");
                assert!(body["note"]["content"]
                    .as_str()
                    .unwrap()
                    .starts_with("Review · "));
                assert!(body["incident"].is_null());
            }
            _ => panic!("unexpected mutation"),
        }
    }
    graphql_errors(&value, write)?;
    Ok(value)
}
async fn run(
    provider: Provider,
    target: &str,
    old: Option<Link>,
    fixtures: Vec<Fixture>,
) -> Result<Link> {
    RESPONSES.scope(RefCell::new(fixtures.into()),async{
 let http=google::http().unwrap();
 let mut preview=Preview::build(&json!({"title":"Review","kind":"issue","body":"private"}),false).unwrap();
 if provider==Provider::GoogleMeet{preview=Preview::build(&json!({"title":"Review","kind":"meeting","body":"private","start":"2027-01-05","time":"10:30","minutes":30}),false).unwrap()}
 if matches!(provider,Provider::Grafana|Provider::PagerDuty){
   preview=Preview::build(&json!({"title":"Review","kind":"incident","incident":{"at":1780000000000i64},"body":"private"}),false).unwrap();
 }
 if matches!(provider,Provider::Notion|Provider::GoogleDrive){
   preview=Preview::build(&json!({"title":"Review","kind":"document","body":"private"}),false).unwrap();
 }
 let confirm_send=if provider==Provider::Gmail && target.starts_with("send:"){
    preview.description=Some("Approved".into());Some("team@example.org".into())
 }else{None};
 let mut job=Ledger::default().enqueue("r",Publish{departure:None,confirm_send,provider,target:target.into(),preview:preview.clone(),version:0,overwrite:false},"binding".into()).unwrap();
 job.link=old;
 let ready=prepare(Role::Manager,&http,&job,Choices{jira_email:"demo@example.org".into(),..Default::default()},Some("synthetic".into())).await?;
 let result=deliver(Role::Manager,&http,&job,preview,ready).await;
 RESPONSES.with(|q|assert!(q.borrow().is_empty()));
 result
 }).await
}
#[tokio::test]
async fn slack_post_update_and_conflict() {
    let read = vec![
        (
            "/api/auth.test",
            false,
            json!({"ok":true,"team_id":"T1","user_id":"U1","url":"https://demo.slack.com/"}),
        ),
        (
            "/api/conversations.info",
            false,
            json!({"ok":true,"channel":{"id":"C01234567","is_channel":true,"is_member":true}}),
        ),
    ];
    let response = json!({"ok":true,"ts":"123.456","channel":"C01234567"});
    let mut create = read.clone();
    create.push(("/api/chat.postMessage", true, response.clone()));
    let link = run(Provider::Slack, "C01234567", None, create)
        .await
        .unwrap();
    assert_eq!(
        link.url,
        "https://demo.slack.com/archives/C01234567/p123456"
    );
    let history = |text: &str| {
        (
            "/api/conversations.history",
            false,
            json!({"ok":true,"messages":[{"user":"U1","ts":"123.456","text":text}]}),
        )
    };
    let mut update = read.clone();
    update.extend([history("Review"), ("/api/chat.update", true, response)]);
    run(Provider::Slack, "C01234567", Some(link.clone()), update)
        .await
        .unwrap();
    let mut conflict = read;
    conflict.push(history("Changed"));
    assert!(matches!(
        run(Provider::Slack, "C01234567", Some(link), conflict).await,
        Err(Failure::Changed(_))
    ));
}
#[tokio::test]
async fn jira_task_create_update_and_conflict() {
    let target = "https://demo.atlassian.net/ENG";
    let project = (
        "/rest/api/3/project/ENG",
        false,
        json!({"key":"ENG","id":"4"}),
    );
    let types = (
        "/rest/api/3/issue/createmeta/ENG/issuetypes",
        false,
        json!({"issueTypes":[{"name":"Task","id":"2"}]}),
    );
    let read = |stamp: &str| {
        (
            "/rest/api/3/issue/5",
            false,
            json!({"id":"5","key":"ENG-5","fields":{"summary":"Review","updated":stamp,"project":{"id":"4"}}}),
        )
    };
    let create = vec![
        project.clone(),
        types,
        ("/rest/api/3/issue", true, json!({"id":"5"})),
        read("a"),
    ];
    let link = run(Provider::Jira, target, None, create).await.unwrap();
    assert_eq!(link.url, "https://demo.atlassian.net/browse/ENG-5");
    let update = vec![
        project.clone(),
        read("a"),
        ("/rest/api/3/issue/5", true, json!({"id":"5"})),
        read("b"),
    ];
    assert_eq!(
        run(Provider::Jira, target, Some(link.clone()), update)
            .await
            .unwrap()
            .stamp,
        "b"
    );
    assert!(matches!(
        run(
            Provider::Jira,
            target,
            Some(link),
            vec![project, read("remote")]
        )
        .await,
        Err(Failure::Changed(_))
    ));
}
#[tokio::test]
async fn meet_and_linear() {
    let meet=run(Provider::GoogleMeet,"Google Meet",None,vec![("/v2/spaces",true,json!({"name":"spaces/123","meetingCode":"abc-defg-hij","meetingUri":"https://meet.google.com/abc-defg-hij"}))]).await.unwrap();
    assert_eq!(meet.url, "https://meet.google.com/abc-defg-hij");
    let issue=run(Provider::Linear,"ENG",None,vec![
 ("/graphql",false,json!({"data":{"teams":{"nodes":[{"key":"ENG","id":"team"}]}}})),
 ("/graphql",true,json!({"data":{"result":{"success":true,"issue":{"url":"https://linear.app/demo/issue/ENG-1","id":"issue","updatedAt":"now"}}}}))
 ]).await.unwrap();
    assert_eq!(issue.destination, "team");
}

const PARENT: &str = "11111111-2222-4333-8444-555555555555";
const CHILD: &str = "66666666-7777-4888-8999-000000000000";
const CHILD_PATH: &str = "/v1/pages/66666666-7777-4888-8999-000000000000";
#[tokio::test]
async fn drive_owner_and_version_checks() {
    let about = (
        "/drive/v3/about",
        false,
        json!({"user":{"permissionId":"drive-user"}}),
    );
    let file = |version: &str| json!({"id":"file1","version":version,"ownedByMe":true,"trashed":false,"mimeType":"text/markdown"});
    let path = "/drive/v3/files/file1";
    let create = vec![about.clone(), ("/drive/v3/files", true, file("1"))];
    let link = run(Provider::GoogleDrive, "My Drive", None, create)
        .await
        .unwrap();
    let update = vec![
        about.clone(),
        (path, false, file("1")),
        (path, true, file("2")),
    ];
    assert_eq!(
        run(
            Provider::GoogleDrive,
            "My Drive",
            Some(link.clone()),
            update
        )
        .await
        .unwrap()
        .stamp,
        "2"
    );
    assert!(matches!(
        run(
            Provider::GoogleDrive,
            "My Drive",
            Some(link.clone()),
            vec![about, (path, false, file("3"))]
        )
        .await,
        Err(Failure::Changed(_))
    ));
    assert!(matches!(
        run(
            Provider::GoogleDrive,
            "My Drive",
            Some(link),
            vec![(
                "/drive/v3/about",
                false,
                json!({"user":{"permissionId":"other"}})
            )]
        )
        .await,
        Err(Rejected(_))
    ));
}
#[tokio::test]
async fn notion_page_preserves_other_blocks() {
    let page = |stamp: &str| {
        (
            CHILD_PATH,
            false,
            json!({"id":CHILD,"parent":{"page_id":PARENT},"last_edited_time":stamp}),
        )
    };
    let create = vec![
        (
            "/v1/pages/11111111-2222-4333-8444-555555555555",
            false,
            json!({"id":PARENT}),
        ),
        ("/v1/pages", true, json!({"id":CHILD})),
        (
            "/v1/blocks/66666666-7777-4888-8999-000000000000/children",
            false,
            json!({"results":[{"type":"paragraph","id":"bbbbbbbb-2222-4333-8444-555555555555"}]}),
        ),
        page("a"),
    ];
    let link = run(Provider::Notion, PARENT, None, create).await.unwrap();
    let update = vec![
        page("a"),
        (CHILD_PATH, true, json!({"id":CHILD})),
        page("b"),
    ];
    assert_eq!(
        run(Provider::Notion, PARENT, Some(link.clone()), update)
            .await
            .unwrap()
            .stamp,
        "b"
    );
    assert!(matches!(
        run(Provider::Notion, PARENT, Some(link), vec![page("edited")]).await,
        Err(Failure::Changed(_))
    ));
}
#[tokio::test]
async fn annotation_locked_to_dashboard() {
    let target = "https://demo.grafana.net/d/release";
    let dashboard = (
        "/api/dashboards/uid/release",
        false,
        json!({"dashboard":{"uid":"release","id":5}}),
    );
    let annotation = |text: &str| {
        (
            "/api/annotations",
            false,
            json!([{"id":7,"time":1780000000000i64,"text":text,"dashboardUID":"release"}]),
        )
    };
    let link = run(
        Provider::Grafana,
        target,
        None,
        vec![
            dashboard.clone(),
            ("/api/annotations", true, json!({"id":7})),
        ],
    )
    .await
    .unwrap();
    let update = vec![
        dashboard.clone(),
        annotation("Review"),
        (
            "/api/annotations/7",
            true,
            json!({"message":"Annotation updated"}),
        ),
    ];
    run(Provider::Grafana, target, Some(link.clone()), update)
        .await
        .unwrap();
    assert!(matches!(
        run(
            Provider::Grafana,
            target,
            Some(link),
            vec![dashboard, annotation("Changed")]
        )
        .await,
        Err(Failure::Changed(_))
    ));
}
#[tokio::test]
async fn incident_note_is_authored_and_never_changes_status() {
    let read = vec![
        (
            "/users/me",
            false,
            json!({"user":{"id":"PUSER","email":"demo@example.org"}}),
        ),
        (
            "/incidents/Q123ABC",
            false,
            json!({"incident":{"id":"Q123ABC","html_url":"https://demo.pagerduty.com/incidents/Q123ABC"}}),
        ),
    ];
    let note = |text: &str| json!({"id":"P456XYZ","user":{"id":"PUSER"},"content":text});
    let mut create = read.clone();
    create.push((
        "/incidents/Q123ABC/notes",
        true,
        json!({"note":note("first")}),
    ));
    let link = run(Provider::PagerDuty, "Q123ABC", None, create)
        .await
        .unwrap();
    let mut update = read.clone();
    update.push((
        "/incidents/Q123ABC/notes",
        false,
        json!({"notes":[note("first")]}),
    ));
    update.push((
        "/incidents/Q123ABC/notes/P456XYZ",
        true,
        json!({"note":note("second")}),
    ));
    run(Provider::PagerDuty, "Q123ABC", Some(link.clone()), update)
        .await
        .unwrap();
    let mut conflict = read;
    conflict.push((
        "/incidents/Q123ABC/notes",
        false,
        json!({"notes":[note("changed")]}),
    ));
    assert!(matches!(
        run(Provider::PagerDuty, "Q123ABC", Some(link), conflict).await,
        Err(Failure::Changed(_))
    ));
}
#[tokio::test]
async fn gmail_draft_and_send_are_separate_and_check_account() {
    let profile = (
        "/gmail/v1/users/me/profile",
        false,
        json!({"emailAddress":"demo@example.org"}),
    );
    let draft = "draft:demo@example.org:team@example.org";
    let send = "send:demo@example.org:team@example.org";
    let saved = run(
        Provider::Gmail,
        draft,
        None,
        vec![
            profile.clone(),
            ("/gmail/v1/users/me/drafts", true, json!({"id":"draft123"})),
        ],
    )
    .await
    .unwrap();
    assert!(saved.url.ends_with("#drafts"));
    let delivered = run(
        Provider::Gmail,
        send,
        None,
        vec![
            profile.clone(),
            (
                "/gmail/v1/users/me/messages/send",
                true,
                json!({"id":"abc","threadId":"abcd"}),
            ),
        ],
    )
    .await
    .unwrap();
    assert!(delivered.url.ends_with("#sent/abcd"));
    assert!(matches!(
        run(
            Provider::Gmail,
            send,
            None,
            vec![(
                "/gmail/v1/users/me/profile",
                false,
                json!({"emailAddress":"other@example.org"})
            )]
        )
        .await,
        Err(Rejected(_))
    ));
    assert!(matches!(
        run(
            Provider::Gmail,
            send,
            None,
            vec![
                profile,
                ("/gmail/v1/users/me/messages/send", true, json!({}))
            ]
        )
        .await,
        Err(Uncertain)
    ));
}
