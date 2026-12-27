use super::*;

// Never pass the local record to Google Meet. A space has no schedule or attendee list.
pub(super) async fn create(http: &Client, token: String) -> Result<Link> {
    let value = request(
        http.post("https://meet.googleapis.com/v2/spaces")
            .bearer_auth(token)
            .json(&json!({"config":{"accessType":"RESTRICTED"}})),
        true,
    )
    .await?;
    parse(&value)
}
fn parse(value: &Value) -> Result<Link> {
    let id = required(value, "/name").map_err(|_| Uncertain)?;
    let code = required(value, "/meetingCode").map_err(|_| Uncertain)?;
    let url = required(value, "/meetingUri").map_err(|_| Uncertain)?;
    if !id.starts_with("spaces/")
        || !code.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
        || url != format!("https://meet.google.com/{code}")
    {
        return Err(Uncertain);
    }
    Ok(Link {
        id: id.into(),
        url: url.into(),
        destination: "Google Meet".into(),
        stamp: id.into(),
    })
}
#[test]
fn link_is_google_only() {
    let mut value = json!({"name":"spaces/xyz","meetingCode":"abc-defg-hij","meetingUri":"https://meet.google.com/abc-defg-hij"});
    assert_eq!(parse(&value).unwrap().id, "spaces/xyz");
    value["meetingUri"] = json!("https://example.org");
    assert!(matches!(parse(&value), Err(Uncertain)));
}
