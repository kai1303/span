use super::*;
#[test]
fn only_use_account_default() {
    assert_eq!(
        default_model(&json!({"data":[{"model":"a"},{"model":"b","isDefault":true}]})),
        Ok("b")
    );
    assert!(default_model(&json!({"data":[]})).is_err());
}
#[test]
fn disable_existing_integrations_and_fail_closed() {
    let servers = disabled_servers(&json!({"config":{"mcp_servers":{"demo":{"url":"secret"}}}}));
    assert_eq!(Value::Object(servers), json!({"demo":{"enabled":false}}));
    assert!(check_tools(&json!({"data":[{"tools":{}}]})).is_ok());
    assert!(check_tools(&json!({"data":[{"tools":{"action":{}}}]})).is_err());
    assert!(check_tools(&json!({"data":[],"nextCursor":"more"})).is_err());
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
