use super::{request, tagged, write, Api};
use crate::{
    model::{Outcome, Problem, Space},
    sync::infra::{connection::Connection, fleet::Settings},
};
use axum::{
    extract::Request,
    response::{IntoResponse, Response},
    Json,
};

pub(super) async fn execute(api: &Api, req: Request) -> Outcome<Response> {
    if req.uri().query().is_some() {
        return Err(Problem::invalid("Unexpected infrastructure filters."));
    }
    let connection = req
        .extensions()
        .get::<Connection>()
        .cloned()
        .ok_or(Problem(503, "Monitor unavailable.".into()))?;
    let change = match req.method().as_str() {
        "GET" => None,
        "PUT" | "DELETE" => {
            let tag = request::require_revision(req.headers())?;
            let version = req
                .headers()
                .get("x-connection-version")
                .and_then(|h| h.to_str().ok()?.parse::<u64>().ok())
                .ok_or(Problem(428, "Send X-Connection-Version.".into()))?;
            let next = if req.method() == "DELETE" {
                None
            } else {
                Some(
                    serde_json::from_value::<Settings>(request::limited_json(req, 65536).await?)
                        .map_err(|_| Problem::invalid("Check the infrastructure settings."))?,
                )
            };
            Some((tag, version, next))
        }
        _ => return Err(Problem(405, "Use GET, PUT or DELETE.".into())),
    };
    let _guard = api.writer.lock().await;
    let revision = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    let state = if let Some((tag, version, next)) = change {
        write::check_revision(&tag, revision)?;
        connection.change(version, next).await?
    } else {
        connection.state().await?
    };
    Ok(tagged(Json(state).into_response(), revision))
}
