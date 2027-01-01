use super::*;
use serde_json::json;

const LINK: &str = "https://example.slack.com/archives/C123/p1700000000000001";

struct Mock {
    history: bool,
    private_chat: bool,
    edit: bool,
}
impl Api for Mock {
    async fn call(&self, method: &str, args: &[(&str, &str)]) -> Result<Value> {
        let args: BTreeMap<_, _> = args.iter().copied().collect();
        if method != "auth.test" {
            assert_eq!(args["channel"], "C123");
        }
        let root =
            json!({"ts":"1700000000.000001","user":"U1","text":"Readiness check","reply_count":1});
        Ok(match method {
            "auth.test" => json!({"url":"https://example.slack.com/","user_id":"U1"}),
            "conversations.info" => {
                json!({"channel":{"id":"C123","is_mpim":self.private_chat,"is_channel":true,"name":"delivery"}})
            }
            "conversations.history" => {
                assert!(self.history && !self.private_chat);
                if args.contains_key("cursor") {
                    assert_eq!(args["cursor"], "next");
                    json!({"messages":[{"ts":"1699999999.000001","user":"U1","bot_id":"B1","text":"ignored bot"}]})
                } else {
                    json!({"messages":[root,{"ts":"1700000001.000001","thread_ts":"1700000000.000001","text":"broadcast","user":"U2"}],"response_metadata":{"next_cursor":"next"}})
                }
            }
            "conversations.replies" => {
                assert_eq!(args["ts"], "1700000000.000001");
                assert!(!self.private_chat);
                json!({"messages":[root,{"ts":"1700000001.000001","thread_ts":"1700000000.000001","user":"U2","text":if self.edit {"Updated reply"} else {"Payment migration depends on Ledger."}}]})
            }
            _ => panic!("unexpected method"),
        })
    }
}
pub(crate) async fn fixture() -> Result<History> {
    poll(
        &Mock {
            history: true,
            private_chat: false,
            edit: false,
        },
        &Selection {
            channels: vec!["C123".into()],
            threads: vec![LINK.into()],
        },
        History::default(),
        1,
    )
    .await
}

#[tokio::test]
async fn history_and_pinned_thread_deduplicate_and_refresh() {
    let saved = fixture().await.unwrap();
    let rows = saved.rows();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[1].title, "Reply");
    assert_eq!(rows[1].url,"https://example.slack.com/archives/C123/p1700000001000001?thread_ts=1700000000.000001&cid=C123");
    let pin = Selection {
        channels: vec![],
        threads: vec![LINK.into()],
    };
    let mut api = Mock {
        history: false,
        private_chat: false,
        edit: true,
    };
    let edited = poll(&api, &pin, saved, 2).await.unwrap();
    assert_eq!(edited.rows()[1].body, "Updated reply");
    api.private_chat = true;
    assert!(matches!(poll(&api, &pin, edited, 3).await, Err(ACCESS)));
    api.private_chat = false;
    let other = Selection {
        channels: vec![],
        threads: vec![LINK.replace("example", "other")],
    };
    assert!(matches!(
        poll(&api, &other, History::default(), 4).await,
        Err(THREAD_ERROR)
    ));
}
#[test]
fn reject_dms_unbounded_or_ambiguous_subscription() {
    for channels in [
        vec![],
        vec!["D123"],
        vec!["C1", "C1"],
        vec!["C1", "C2", "C3", "C4", "C5", "C6"],
        vec!["C1/../D1"],
    ] {
        assert!(!Selection {
            channels: channels.into_iter().map(String::from).collect(),
            threads: vec![]
        }
        .valid());
    }
    for link in [
        LINK.replace("C123", "D123"),
        LINK.replace("slack.com", "slack.com.example.org"),
        format!("{LINK}?secret=abc"),
    ] {
        assert!(thread_id(&link).is_err());
    }
}

#[tokio::test]
async fn resumes_large_threads_and_rechecks_the_tail_after_restart() {
    struct Page(usize);
    impl Api for Page {
        async fn call(&self, method: &str, args: &[(&str, &str)]) -> Result<Value> {
            assert_eq!(method, "conversations.replies");
            let args: BTreeMap<_, _> = args.iter().copied().collect();
            let reply = |n: usize| json!({"user":"U2","ts":format!("1700000000.{n:06}"),"thread_ts":"1700000000.000001","text":format!("reply {n}")});
            Ok(match self.0 {
                0 => {
                    assert!(!args.contains_key("oldest"));
                    let mut messages =
                        vec![json!({"user":"U1","ts":"1700000000.000001","text":"Root"})];
                    messages.extend((2..=15).map(reply));
                    json!({"messages":messages,"has_more":true})
                }
                1 => {
                    assert_eq!(args["oldest"], "1700000000.000015");
                    json!({"messages":[reply(16),reply(17)]})
                }
                _ => {
                    assert_eq!(args["oldest"], "1700000000.000006");
                    assert_eq!(args["inclusive"], "true");
                    json!({"messages":[reply(6),reply(17)]})
                }
            })
        }
    }
    let mut history = fixture().await.unwrap();
    history.threads[0].update(&Page(0)).await.unwrap();
    let mut restored: History = serde_json::from_value(json!(history)).unwrap();
    let thread = &mut restored.threads[0];
    thread.update(&Page(1)).await.unwrap();
    assert_eq!(thread.replies.len(), REPLIES);
    thread.update(&Page(2)).await.unwrap();
    assert_eq!(thread.replies.len(), 2);
    assert_eq!(thread.replies[1].text, "reply 17");
    assert_eq!(thread.root.text, "Root");
}
