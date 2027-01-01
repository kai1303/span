use super::*;
#[test]
fn disable_existing_integrations_and_fail_closed() {
    let servers = disabled_servers(&json!({"config":{"mcp_servers":{"demo":{"url":"secret"}}}}));
    assert_eq!(Value::Object(servers), json!({"demo":{"enabled":false}}));
    assert!(check_tools(&json!({"data":[{"tools":{}}]})).is_ok());
    assert!(check_tools(&json!({"data":[{"tools":{"action":{}}}]})).is_err());
    assert!(check_tools(&json!({"data":[],"nextCursor":"more"})).is_err());
}
#[test]
fn public_progress_is_scoped_and_final_text_is_reconciled() {
    let mut a = Answer::new("t");
    let item = json!({"type":"agentMessage","phase":"commentary","id":"p"});
    assert!(a
        .commentary(&json!({"method":"item/started","params":{"turnId":"t","item":item}}))
        .is_none());
    let delta = |turn: &str, id: &str, s: &str| json!({"method":"item/agentMessage/delta","params":{"turnId":turn,"itemId":id,"delta":s}});
    assert!(a.commentary(&delta("wrong", "p", "wrong")).is_none());
    assert!(a.commentary(&delta("t", "other", "hidden")).is_none());
    assert_eq!(
        a.commentary(&delta("t", "p", "Reading")).unwrap()["commentary"]["status"],
        "streaming"
    );
    assert_eq!(
        a.commentary(&delta("t", "p", " docs")).unwrap()["commentary"]["text"],
        "Reading docs"
    );
    let complete = |s: &str| json!({"method":"item/completed","params":{"turnId":"t","item":{"type":"agentMessage","phase":"final_answer","id":"f","text":s}}});
    let mut start = complete("");
    start["method"] = json!("item/started");
    a.consume(&start).unwrap();
    assert_eq!(
        a.consume(&delta("t", "f", "Hel")).unwrap().as_deref(),
        Some("Hel")
    );
    assert_eq!(
        a.consume(&complete("Hello")).unwrap().as_deref(),
        Some("lo")
    );
    assert_eq!(a.consume(&complete("Hello")).unwrap(), None);
    assert_eq!(a.consume(&complete("Hi")).unwrap().as_deref(), Some("Hi"));
    assert!(a.replace);
}

#[test]
fn stream_only_answer_text_once() {
    let mut stream = Answer::new("t");
    let mut consume = |method: &str, params: Value| {
        stream
            .consume(&json!({"method":method,"params":params}))
            .unwrap()
    };
    for phase in ["commentary", "final_answer"] {
        let item = json!({"type":"agentMessage","id":phase,"phase":phase,"text":"Hello"});
        assert_eq!(
            consume("item/started", json!({"turnId":"t","item":item})),
            None
        );
        assert_eq!(
            consume(
                "item/agentMessage/delta",
                json!({"turnId":"other","itemId":phase,"delta":"hidden"})
            ),
            None
        );
        assert_eq!(
            consume(
                "item/agentMessage/delta",
                json!({"turnId":"t","itemId":phase,"delta":"Hello"})
            ),
            (phase == "final_answer").then(|| "Hello".to_owned())
        );
        assert_eq!(
            consume("item/completed", json!({"turnId":"t","item":item})),
            None
        );
    }
    assert_eq!(
        consume(
            "turn/completed",
            json!({"turn":{"id":"t","status":"completed"}})
        ),
        None
    );
    assert!(stream.done);
}
#[test]
fn failed_turn_does_not_expose_provider_details() {
    let mut stream = Answer::new("t");
    let event = json!({"method":"turn/completed","params":{"turn":{"id":"t","status":"failed","error":{"message":"private"}}}});
    assert_eq!(stream.consume(&event), Err(INTERRUPTED));
}

#[test]
fn only_a_current_terminal_provider_429_is_retryable() {
    let mut answer = Answer::new("current");
    let failure = |id: &str, status: &str, info: Value| {
        json!({"method":"turn/completed","params":{"turn":{"id":id,"status":status,
            "error":{"message":"429 private details", "codexErrorInfo":info}}}})
    };
    let limited = json!({"responseTooManyFailedAttempts":{"httpStatusCode":429}});
    assert_eq!(
        answer.consume(&failure("old", "failed", limited.clone())),
        Ok(None)
    );
    assert_eq!(
        answer.consume(&json!({"method":"error","params":{
            "turnId":"current","willRetry":true,"error":{"codexErrorInfo":limited}
        }})),
        Ok(None)
    );
    for (status, info, expected) in [
        ("failed", limited.clone(), RATE_LIMITED),
        (
            "failed",
            json!({"httpConnectionFailed":{"httpStatusCode":429}}),
            RATE_LIMITED,
        ),
        (
            "failed",
            json!({"responseTooManyFailedAttempts":{"httpStatusCode":503}}),
            INTERRUPTED,
        ),
        (
            "failed",
            json!("usageLimitExceeded"),
            "Codex usage limit reached. Try again later.",
        ),
        ("failed", json!("unauthorized"), LOGIN),
        ("interrupted", limited, INTERRUPTED),
    ] {
        assert_eq!(
            answer.consume(&failure("current", status, info)),
            Err(expected)
        );
    }
}

#[test]
fn interactive_chat_announces_each_bounded_retry() {
    let mut retry = Retry::new("sample".into(), true);
    retry.backoff = Retry::CHAT;
    for (index, seconds) in [8, 60, 90].into_iter().enumerate() {
        assert_eq!(
            retry.schedule(),
            Some(json!({
                "status":"retrying", "attempt":index + 1, "limit":3, "retryAfterSeconds":seconds
            }))
        );
        assert_eq!(retry.wait.take().unwrap().as_secs(), seconds);
    }
    assert!(retry.schedule().is_none());
    assert!(retry.wait.is_none());
}

#[test]
fn background_retry_waits_are_unchanged() {
    let mut graph = Retry::new("sample".into(), true);
    assert!(graph.schedule().is_some());
    assert_eq!(graph.wait.take().unwrap().as_secs(), 8);
    assert!(graph.schedule().is_none());
    assert!(graph.wait.is_none());
    let mut retry = Retry::new("sample".into(), false);
    for seconds in [8, 18, 34] {
        assert!(retry.schedule().is_some());
        assert_eq!(retry.wait.take().unwrap().as_secs(), seconds);
    }
    assert!(retry.schedule().is_none());
    assert!(retry.wait.is_none());
}

#[test]
fn activity_only_reports_the_current_turn_label() {
    let answer = Answer::new("t");
    let mut event = json!({"method":"item/started","params":{"turnId":"t","item":{"type":"reasoning","text":"private"}}});
    assert_eq!(answer.activity(&event), Some("thinking"));
    event["params"]["turnId"] = json!("other");
    assert_eq!(answer.activity(&event), None);
    event["params"]["turnId"] = json!("t");
    event["params"]["item"] = json!({"type":"agentMessage","phase":"commentary"});
    assert_eq!(answer.activity(&event), None);
}

#[test]
fn only_enable_the_exact_staged_spec_kit_skill() {
    let path = std::path::Path::new("/private/source/.agents/skills/speckit-implement/SKILL.md");
    let list = json!({"data":[{"skills":[
        {"name":"speckit-implement","path":"/elsewhere/SKILL.md","enabled":true,"scope":"user"},
        {"name":"speckit-implement","path":path,"enabled":true,"scope":"repo"}
    ]}]});
    let config = policy::skill_config(&list, Some(("speckit-implement", path)), None).unwrap();
    assert_eq!(config[0]["enabled"], false);
    assert_eq!(config[1]["enabled"], true);
    assert!(policy::skill_config(&list, None, None)
        .unwrap()
        .iter()
        .all(|s| s["enabled"] == false));
    for (k, v) in [
        ("name", json!("another")),
        ("scope", json!("user")),
        ("enabled", json!(false)),
    ] {
        let mut changed = list.clone();
        changed["data"][0]["skills"][1][k] = v;
        assert!(policy::skill_config(&changed, Some(("speckit-implement", path)), None).is_err());
    }
}

#[test]
fn chat_selects_only_a_fresh_enabled_native_skill() {
    let path = std::path::Path::new("/installed/example/SKILL.md");
    let selected = crate::agent_skills::entry(
        crate::agents::Agent::Codex,
        path,
        "example",
        "Test",
        "Personal",
    )
    .unwrap()
    .selection;
    let mut list = json!({"data":[{"skills":[
        {"name":"example","path":"/elsewhere/SKILL.md","scope":"user","enabled":true},
        {"name":"example","path":path,"scope":"user","enabled":true}
    ]}]});
    let exact = skills::resolve(&list, &selected).unwrap();
    assert_eq!(exact, path);
    let config = policy::skill_config(&list, None, Some(exact)).unwrap();
    assert_eq!(config[0]["enabled"], false);
    assert_eq!(config[1]["enabled"], true);
    for (key, value) in [
        ("scope", json!("repo")),
        ("enabled", json!(false)),
        ("name", json!("other")),
        ("path", json!("/replaced/SKILL.md")),
    ] {
        let mut other = list.clone();
        other["data"][0]["skills"][1][key] = value;
        assert!(skills::resolve(&other, &selected).is_err());
    }
    list["data"] = json!([]);
    assert!(skills::resolve(&list, &selected).is_err());
}

fn worker_reply(id: &str) -> Value {
    json!({"thread":{"id":id,"section":null},"approvalPolicy":"never",
        "modelProvider":"openai","sandbox":{"type":"readOnly","networkAccess":false}})
}

async fn open_worker(
    cli: &mut Transport,
    binding: &FactoryThread,
) -> Result<(String, Option<ThreadGuard>)> {
    let guard = match binding {
        FactoryThread::New => None,
        FactoryThread::Resume(id) | FactoryThread::Fork(id) => {
            Some(reserve_thread(id, true).await?)
        }
    };
    cli.open_thread(
        json!({"ephemeral":false,"dynamicTools":[],"sandbox":"read-only"}),
        Some(binding),
        Some("Factory · Profile page · Coding"),
        std::path::Path::new("/fixture"),
        false,
        guard,
    )
    .await
}

#[tokio::test]
async fn name_and_group_only_the_verified_worker_before_its_turn() {
    for (binding, method, target) in [
        (FactoryThread::New, "thread/start", "fresh"),
        (
            FactoryThread::Resume("live".into()),
            "thread/resume",
            "live",
        ),
        (FactoryThread::Fork("parent".into()), "thread/fork", "child"),
    ] {
        let mut cli = Transport::fake(&[
            json!({"id":5,"result":worker_reply(target)}),
            json!({"id":6,"result":{"data":[]}}),
            json!({"id":21,"result":{}}),
            json!({"id":22,"result":{"data":[
                {"name":"Software factory","id":"other"},{"name":"Software Factory","id":"desk"}
            ]}}),
            json!({"id":23,"result":{}}),
        ]);
        let (id, _guard) = open_worker(&mut cli, &binding).await.unwrap();
        assert_eq!(id, target);
        assert!(reserve_thread(target, true).await.is_err());
        let rows = cli.requests();
        assert_eq!(rows[0]["method"], method);
        assert_eq!(rows[1]["method"], "mcpServerStatus/list");
        assert_eq!(
            rows[2],
            json!({"id":21,"method":"thread/name/set","params":{
                "threadId":target,"name":"Factory · Profile page · Coding"}})
        );
        assert_eq!(rows[3]["method"], "threadSection/list");
        assert_eq!(rows[3]["params"], json!({}));
        assert_eq!(rows[4]["method"], "thread/section/move");
        assert_eq!(
            rows[4]["params"],
            json!({"threadId":target,"sectionId":"desk"})
        );
    }
}

#[tokio::test]
async fn archived_resume_and_fork_restore_the_reserved_source_then_retry_once() {
    for (binding, target) in [
        (FactoryThread::Resume("saved".into()), "saved"),
        (FactoryThread::Fork("saved".into()), "forked"),
    ] {
        let mut reply = worker_reply(target);
        reply["thread"]["section"] = json!({"id":"personal"});
        let mut cli = Transport::fake(&[
            json!({"id":5,"error":{"message":"Archived thread"}}),
            json!({"id":20,"result":{"thread":{"id":"saved"}}}),
            json!({"id":24,"result":reply}),
            json!({"id":6,"result":{"data":[]}}),
            json!({"id":21,"error":{"message":"unsupported"}}),
        ]);
        assert_eq!(open_worker(&mut cli, &binding).await.unwrap().0, target);
        let rows = cli.requests();
        assert_eq!(rows[1]["method"], "thread/unarchive");
        assert_eq!(rows[1]["params"], json!({"threadId":"saved"}));
        assert_eq!(rows[0]["params"], rows[2]["params"]);
        assert_eq!(rows[0]["method"], rows[2]["method"]);
        assert_eq!(rows[4]["params"]["threadId"], target);
        assert_eq!(rows.len(), 5);
    }
}

#[tokio::test]
async fn unsafe_worker_replies_never_reach_metadata_calls() {
    let mut unsafe_policy = worker_reply("expected");
    unsafe_policy["sandbox"]["networkAccess"] = json!(true);
    let mut unrelated = worker_reply("other-child");
    unrelated["thread"]["forkedFromId"] = json!("other-parent");
    for (binding, reply) in [
        (FactoryThread::New, unsafe_policy),
        (
            FactoryThread::Resume("expected".into()),
            worker_reply("wrong"),
        ),
        (FactoryThread::Fork("same".into()), worker_reply("same")),
        (FactoryThread::Fork("source".into()), unrelated),
        (FactoryThread::New, worker_reply("bad/path")),
        (FactoryThread::New, worker_reply("untrusted-tools")),
    ] {
        let mut cli = Transport::fake(&[
            json!({"id":5,"result":reply}),
            json!({"id":6,"result":{"data":[{"tools":{"unsafe":{}}}]}}),
        ]);
        assert!(matches!(
            open_worker(&mut cli, &binding).await,
            Err(UNSAFE_SESSION)
        ));
        assert!(cli
            .requests()
            .iter()
            .all(|r| r["id"].as_u64().unwrap() <= 6));
    }
}

#[tokio::test]
async fn grouping_skips_occupied_unknown_pinned_ambiguous_and_unavailable_sections() {
    let section = json!({"name":"Software Factory","id":"fixture"});
    let mut cli = Transport::fake(&[
        json!({"id":22,"result":{"data":[]}}),
        json!({"id":22,"result":{"data":[section,section]}}),
        json!({"id":22,"error":{"message":"unsupported"}}),
        Value::Null,
        json!({"id":7,"result":{"turn":{"id":"normal"}}}),
    ]);
    for thread in [
        json!({}),
        json!({"section":{"id":"existing"}}),
        json!({"section":null,"pinned":true}),
    ] {
        cli.group_worker(&thread, "test").await.unwrap();
    }
    for _ in 0..4 {
        cli.group_worker(&json!({"section":null}), "test")
            .await
            .unwrap();
    }
    let turn = cli.request(7, "turn/start", json!({})).await.unwrap();
    assert_eq!(turn["turn"]["id"], "normal");
    let rows = cli.requests();
    assert_eq!(rows.len(), 5);
    assert!(rows[..4]
        .iter()
        .all(|r| r["method"] == "threadSection/list"));
}

#[tokio::test]
async fn archival_skips_reserved_ids_and_continues_after_rpc_failure() {
    let _busy = reserve_thread("busy", true).await.unwrap();
    let mut cli = Transport::fake(&[
        json!({"id":1,"result":{}}),
        Value::Null,
        json!({"id":3,"error":{"message":"unavailable"}}),
        json!({"id":4,"result":{}}),
    ]);
    cli.archive(["busy", "one", "two"].map(String::from).into())
        .await
        .unwrap();
    let rows = cli.requests();
    assert_eq!(rows[0]["method"], "initialize");
    assert_eq!(rows[1]["method"], "initialized");
    assert_eq!(rows.len(), 4);
    for (row, target) in rows[2..].iter().zip(["one", "two"]) {
        assert_eq!(row["method"], "thread/archive");
        assert_eq!(row["params"], json!({"threadId":target}));
    }
}

#[tokio::test]
async fn fast_discard_waits_for_interruption_but_not_a_live_conversation() {
    let id = "cancelled-worker";
    let worker = reserve_thread(id, true).await.unwrap();
    assert!(lifecycle::reserve_archive(id).await.is_none());
    worker.mark_interrupting();
    let cleanup = lifecycle::reserve_archive(id);
    tokio::pin!(cleanup);
    tokio::select! {
        biased;
        _ = &mut cleanup => panic!("must wait for the interrupted writer"),
        _ = tokio::task::yield_now() => (),
    }
    drop(worker);
    let archive = cleanup.await.unwrap();
    assert!(reserve_thread(id, true).await.is_err());
    drop(archive);
    let _followup = reserve_thread(id, true).await.unwrap();
    assert!(lifecycle::reserve_archive(id).await.is_none());
}

#[tokio::test]
async fn ordinary_and_triage_threads_do_not_receive_worker_metadata() {
    for binding in [None, Some(FactoryThread::New)] {
        let mut cli = Transport::fake(&[
            json!({"id":5,"result":worker_reply("conversation")}),
            json!({"id":6,"result":{"data":[]}}),
        ]);
        cli.open_thread(
            json!({}),
            binding.as_ref(),
            None,
            std::path::Path::new("/fixture"),
            false,
            None,
        )
        .await
        .unwrap();
        assert_eq!(cli.requests().len(), 2);
    }
}

#[test]
fn adaptive_resolution_preserves_astra_and_manual_validation() {
    let catalog = [crate::agent_models::Model {
        id: "astra".into(),
        efforts: vec!["medium".into(), "low".into()],
        default_effort: Some("low".into()),
        ..Default::default()
    }];
    let resolve = |level| models::adaptive(&catalog, Some("astra"), level);
    assert_eq!(
        resolve("medium").unwrap(),
        ("astra".into(), Some("medium".into()))
    );
    assert_eq!(resolve("high").unwrap().1.as_deref(), Some("low"));
    assert!(models::resolve(&catalog, Some("astra"), Some("high")).is_err());
    assert!(models::resolve(&catalog, Some("astra"), Some("auto")).is_err());
    assert_eq!(
        models::resolve(&catalog, Some("astra"), None)
            .unwrap()
            .1
            .as_deref(),
        Some("low")
    );
    assert_eq!(
        models::adaptive(
            &[crate::agent_models::Model {
                default: true,
                ..Default::default()
            }],
            None,
            "medium"
        )
        .unwrap()
        .1,
        None
    );
}

#[test]
fn usage_requires_current_thread_turn_and_total_not_last() {
    let mut event = json!({"method":"thread/tokenUsage/updated","params":{
        "threadId":"new","turnId":"two","tokenUsage":{"last":{"totalTokens":9}}}});
    assert_eq!(running::total(&event, "new", "two"), None);
    event["params"]["tokenUsage"]["total"] = json!({"totalTokens":140});
    assert_eq!(running::total(&event, "old", "two"), None);
    assert_eq!(running::total(&event, "new", "one"), None);
    assert_eq!(running::total(&event, "new", "two"), Some(140));
    event["id"] = json!(5);
    assert_eq!(running::total(&event, "new", "two"), None);
}

#[tokio::test]
async fn only_resume_supplies_preceding_turn_for_a_baseline() {
    for (binding, id, prior) in [
        (FactoryThread::New, "usage-new", None),
        (
            FactoryThread::Resume("usage-existing".into()),
            "usage-existing",
            Some("last"),
        ),
        (
            FactoryThread::Fork("usage-parent".into()),
            "usage-child",
            None,
        ),
    ] {
        let mut reply = worker_reply(id);
        reply["thread"]["turns"] = json!([{"id":"earlier"},{"id":"last"}]);
        let mut cli = Transport::fake(&[
            json!({"id":5,"result":reply}),
            json!({"id":6,"result":{"data":[]}}),
            json!({"id":21,"result":{}}),
            json!({"id":22,"result":{"data":[]}}),
        ]);
        let (_id, _guard) = open_worker(&mut cli, &binding).await.unwrap();
        assert_eq!(cli.previous_turn.as_deref(), prior);
    }
}

#[test]
fn resume_hints_are_single_use_thread_scoped_and_reject_conflicts() {
    let mut hints = running::Completions::default();
    hints.remember("thread", "completed");
    assert_eq!(hints.take("other", None), None);
    assert_eq!(hints.take("thread", None).as_deref(), Some("completed"));
    assert_eq!(hints.take("thread", None), None);
    hints.remember("thread", "completed");
    assert_eq!(hints.take("thread", Some("intervening".into())), None);
}

#[test]
fn adaptive_factory_prefers_available_astra_without_overriding_manual_models() {
    let catalog = [
        crate::agent_models::Model {
            id: "other".into(),
            default: true,
            ..Default::default()
        },
        crate::agent_models::Model {
            id: "gpt-6.3-astra".into(),
            efforts: vec!["high".into()],
            ..Default::default()
        },
    ];
    assert_eq!(
        models::adaptive(&catalog, None, "high").unwrap(),
        ("gpt-6.3-astra".into(), Some("high".into()))
    );
    assert_eq!(
        models::adaptive(&catalog, Some("other"), "high").unwrap().0,
        "other"
    );
    assert_eq!(models::resolve(&catalog, None, None).unwrap().0, "other");
    assert_eq!(
        models::adaptive(&catalog[..1], None, "high").unwrap().0,
        "other"
    );
}
