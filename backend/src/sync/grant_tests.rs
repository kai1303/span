use super::*;
use crate::domain::provisioning::Binding;
use std::cell::RefCell;
use std::collections::VecDeque;
tokio::task_local! {pub(super) static MOCK:RefCell<VecDeque<(&'static str,Value)>>;}
pub(super) fn reply(req: RequestBuilder) -> Result<Value> {
    let req = req.build().unwrap();
    assert_eq!(req.url().scheme(), "https");
    MOCK.with(|queue| {
        let (method, response) = queue.borrow_mut().pop_front().unwrap();
        assert_eq!(req.method().as_str(), method);
        if method == "DELETE" {
            assert!(
                req.url().path().ends_with("/memberships/test")
                    || req.url().path().ends_with("/members/7")
            );
        } else if method != "GET" {
            let data: Value =
                serde_json::from_slice(req.body().unwrap().as_bytes().unwrap()).unwrap();
            assert!(matches!(
                req.url().host_str(),
                Some("api.github.com" | "gitlab.com" | "slack.com")
            ));
            assert!(
                data == json!({"role":"member"})
                    || data == json!({"user_id":7,"access_level":20})
                    || data == json!({"channel":"C12345678","users":"U12345678"})
                    || data == json!({"channel":"C12345678","user":"U12345678"})
            );
        }
        Ok(response)
    })
}
async fn attempt(
    provider: &str,
    check: bool,
    steps: Vec<(&'static str, Value)>,
) -> Result<&'static str> {
    try_action(provider, check, false, steps).await
}
async fn try_action(
    provider: &str,
    check: bool,
    removing: bool,
    steps: Vec<(&'static str, Value)>,
) -> Result<&'static str> {
    let (target, account, level) = match provider {
        "GitHub" => ("org/team", "test", "Member"),
        "GitLab" => ("10", "7", "Reporter"),
        _ => ("C12345678", "U12345678", "Member"),
    };
    let grant = Grant {
        system: "System".into(),
        owner: "owner".into(),
        level: level.into(),
        binding: Binding {
            provider: provider.into(),
            target: target.into(),
            account: account.into(),
        },
    };
    MOCK.scope(RefCell::new(steps.into()), async {
        let result = if removing {
            revoke(&grant, "fake").await
        } else {
            run(&grant, "fake", check).await
        };
        MOCK.with(|q| assert!(q.borrow().is_empty()));
        result
    })
    .await
}
#[tokio::test]
async fn github_keeps_pending_invites_and_preserves_maintainers() {
    let user = json!({"login":"test","type":"User"});
    assert_eq!(
        attempt(
            "GitHub",
            false,
            vec![
                ("GET", user.clone()),
                ("GET", Value::Null),
                ("GET", json!({"slug":"team","organization":{"login":"org"}})),
                ("PUT", json!({"state":"pending","role":"member"}))
            ]
        )
        .await,
        Ok("Invited")
    );
    assert_eq!(
        attempt(
            "GitHub",
            false,
            vec![
                ("GET", user),
                ("GET", json!({"state":"active","role":"maintainer"}))
            ]
        )
        .await,
        Err(DIFFERENT)
    );
}
#[tokio::test]
async fn gitlab_preserves_inherited_access() {
    let user = json!({"id":7,"state":"active","access_level":20});
    assert_eq!(
        attempt(
            "GitLab",
            false,
            vec![
                ("GET", Value::Null),
                ("GET", json!({"id":10})),
                ("POST", user.clone())
            ]
        )
        .await,
        Ok("Granted")
    );
    assert_eq!(
        attempt("GitLab", false, vec![("GET", user)]).await,
        Ok("Granted")
    );
    assert_eq!(
        attempt(
            "GitLab",
            false,
            vec![("GET", json!({"id":7,"state":"active","access_level":40}))]
        )
        .await,
        Err(DIFFERENT)
    );
}
#[tokio::test]
async fn slack_checks_members_before_inviting() {
    let page = json!({"ok":true,"members":[]});
    assert_eq!(
        attempt("Slack", true, vec![("GET", page.clone())]).await,
        Ok("Absent")
    );
    assert_eq!(
        attempt(
            "Slack",
            false,
            vec![
                (
                    "GET",
                    json!({"ok":true,"members":[],"response_metadata":{"next_cursor":"next"}})
                ),
                ("GET", json!({"ok":true,"members":["U12345678"]}))
            ]
        )
        .await,
        Ok("Granted")
    );
    assert_eq!(
        attempt(
            "Slack",
            false,
            vec![
                ("GET", page),
                ("POST", json!({"ok":true,"channel":{"id":"C12345678"}}))
            ]
        )
        .await,
        Ok("Granted")
    );
}

#[tokio::test]
async fn removal_scoped_to_membership_and_verified() {
    let user = json!({"login":"test","type":"User"});
    let github = vec![
        ("GET", user.clone()),
        ("GET", json!({"role":"member","state":"active"})),
        ("DELETE", Value::Null),
        ("GET", user),
        ("GET", Value::Null),
        ("GET", json!({"slug":"team","organization":{"login":"org"}})),
    ];
    assert_eq!(
        try_action("GitHub", true, true, github).await,
        Ok("Removed")
    );
    let member = json!({"id":7,"state":"active","access_level":20});
    assert!(try_action(
        "GitLab",
        true,
        true,
        vec![("GET", member.clone()), ("GET", Value::Null)]
    )
    .await
    .is_err());
    assert_eq!(
        try_action(
            "GitLab",
            true,
            true,
            vec![
                ("GET", member.clone()),
                ("GET", member),
                ("DELETE", Value::Null),
                ("GET", Value::Null),
                ("GET", json!({"id":10}))
            ]
        )
        .await,
        Ok("Removed")
    );
    let page = json!({"ok":true,"members":["U12345678"]});
    assert!(try_action(
        "Slack",
        true,
        true,
        vec![
            ("GET", page.clone()),
            ("POST", json!({"ok":true})),
            ("GET", page.clone())
        ]
    )
    .await
    .is_err());
    assert_eq!(
        try_action(
            "Slack",
            true,
            true,
            vec![
                ("GET", page),
                ("POST", json!({"ok":true})),
                ("GET", json!({"ok":true,"members":[]}))
            ]
        )
        .await,
        Ok("Removed")
    );
}
