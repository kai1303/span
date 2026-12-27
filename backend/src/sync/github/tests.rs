use super::*;
fn settings() -> Selection {
    Selection {
        repos: vec!["cli/cli".into()],
        requests: true,
        first_review: true,
        merge_time: true,
        delivery: true,
        insights: true,
    }
}
#[test]
fn only_specific_repositories_and_chosen_data_are_valid() {
    let mut s = settings();
    assert!(s.validate().is_ok());
    for name in [
        "",
        "owner",
        "../org",
        "a/..",
        "a/b/c",
        "a/b?token=x",
        "/abc",
        "-flag/x",
        "a/b\n",
    ] {
        s.repos = vec![name.into()];
        assert!(s.validate().is_err());
    }
    s.repos = vec!["A/b".into(), "a/B".into()];
    assert!(s.validate().is_err());
    s = settings();
    s.delivery = false;
    s.insights = false;
    assert!(s.validate().is_err());
    s = settings();
    s.requests = false;
    s.first_review = false;
    s.merge_time = false;
    assert!(s.validate().is_err());
}
#[test]
fn queue_ignores_drafts_and_review_latency_excludes_bots_and_self() {
    let mut s = settings();
    let review = |kind: &str, who: &str, stamp: &str| json!({"author":{"__typename":kind,"login":who},"submittedAt":stamp});
    let data = json!({"repository":{"nameWithOwner":"cli/cli",
       "open":{"nodes":[{"number":12,"title":"Test","createdAt":"2026-10-03T08:00:00Z","isDraft":false,"reviewRequests":{"totalCount":1}},
           {"isDraft":true},{"isDraft":false,"reviewRequests":{"totalCount":0}}]},
       "merged":{"nodes":[{"author":{"login":"me"},"createdAt":"2026-10-03T08:00:00Z","mergedAt":"2026-10-03T10:00:00Z",
          "reviews":{"nodes":[review("Bot","automation","2026-10-03T08:02:00Z"),review("User","me","2026-10-03T08:04:00Z"),review("User","other","2026-10-03T08:15:00Z")]}}]}
    }});
    let result = provider::sample(&data, "cli/cli", &s).unwrap();
    assert_eq!(result.first_review, vec![900]);
    assert_eq!(result.merge_time, vec![7200]);
    assert_eq!(result.waiting.len(), 1);
    assert!(provider::sample(&data, "other/repo", &s).is_err());
    s.first_review = false;
    s.requests = false;
    let result = provider::sample(&data, "cli/cli", &s).unwrap();
    assert!(result.first_review.is_empty() && result.waiting.is_empty());
}
#[tokio::test]
#[ignore = "opt in via WORKSPACE_GITHUB_SMOKE=1 to use the active gh login with the public cli/cli repository"]
async fn live_public_read() {
    if std::env::var("WORKSPACE_GITHUB_SMOKE").as_deref() != Ok("1") {
        return;
    }
    let d = provider::discover("").await.unwrap();
    let s = settings();
    let samples = provider::fetch(&d.viewer.id, &s).await.unwrap();
    assert_eq!(samples.len(), 1);
    assert!(samples[0].merged > 0);
    assert!(samples[0].open > 0);
    assert!(!samples[0].first_review.is_empty());
    let store = Store::new_calendar_fixture().await;
    let github = Service::start(store.clone());
    github
        .save(
            0,
            &Connection {
                viewer: d.viewer,
                selection: Some(s),
                samples,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    let feed = Service::start(store.clone())
        .read("/pull-requests")
        .await
        .unwrap();
    store.drop_calendar_fixture().await;
    assert_eq!(feed["samples"][0]["repo"], "cli/cli");
    eprintln!(
        "cli/cli reloaded: open {}, merged {}, waiting {}, first reviews {}",
        feed["samples"][0]["open"],
        feed["samples"][0]["merged"],
        feed["samples"][0]["waiting"].as_array().unwrap().len(),
        feed["samples"][0]["firstReview"].as_array().unwrap().len()
    );
}
