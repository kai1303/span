use super::{request, tagged, write, Api, Outcome, Problem, Request, Response, Space};
use serde_json::Value;

pub(super) async fn execute(api: &Api, path: &str, req: Request) -> Outcome<Response> {
    let (person, id) = path
        .split_once('/')
        .map_or((path, None), |(person, id)| (person, Some(id)));
    let method = req.method().clone();
    if req.uri().query().is_some()
        || !matches!(
            (method.as_str(), id),
            ("GET", _) | ("POST", None) | ("DELETE", Some(_))
        )
    {
        return Err(Problem(405, "Unsupported assessment request.".into()));
    }
    let tag = (method != "GET")
        .then(|| request::require_revision(req.headers()))
        .transpose()?;
    let body = if method == "POST" {
        request::limited_json(req, 1024).await?
    } else {
        Value::Null
    };
    let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
    if let Some(tag) = tag {
        write::check_revision(&tag, snapshot.revision)?
    }
    let person = snapshot
        .data
        .items
        .iter()
        .find(|r| r["kind"] == "person" && r["id"] == person)
        .ok_or(Problem(404, "Team member not found.".into()))?;
    // Relay requests are separate resources. The existing person write path persists the comparison.
    let response = crate::assessments::execute(person, id, method, body).await?;
    Ok(tagged(response, snapshot.revision))
}
