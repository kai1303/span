use super::{request, tagged, write, Api};
use crate::code::architecture::{Map, Saved};
use crate::{
    code::Indexes,
    factory::Factories,
    model::{Outcome, Problem, Space},
};
use axum::Json;
use axum::{
    extract::Request,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
};

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Change {
    version: u64,
    graph: Map,
}

pub(super) async fn execute(
    api: &Api,
    id: &str,
    resource: &str,
    req: Request,
) -> Outcome<Response> {
    let missing = || {
        Problem(
            404,
            "Repository is not registered in this workspace.".into(),
        )
    };
    if id.len() != 24 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(missing());
    }
    let architecture = resource == "code/architecture";
    let source = match resource {
        "code" | "code/architecture" => None,
        _ => {
            let (commit, symbol) = resource
                .strip_prefix("code/")
                .and_then(|v| v.split_once("/symbols/"))
                .ok_or_else(missing)?;
            if !matches!(commit.len(), 40 | 64) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(missing());
            }
            Some((commit, symbol.parse::<usize>().map_err(|_| missing())?))
        }
    };
    if req.method() != "GET" && !(architecture && req.method() == "PUT") {
        return Err(Problem(405, "Unsupported code operation.".into()));
    }
    if req.uri().query().is_some() {
        return Err(Problem::invalid("Unexpected code filters."));
    }
    let unavailable = || Problem(503, "Code intelligence unavailable.".into());
    let factory = req
        .extensions()
        .get::<Factories>()
        .ok_or_else(unavailable)?
        .get(api.store.role);
    let indexes = req
        .extensions()
        .get::<Indexes>()
        .ok_or_else(unavailable)?
        .clone();
    let change = if req.method() == "PUT" {
        let tag = request::require_revision(req.headers())?;
        let change: Change = serde_json::from_value(request::limited_json(req, 640_000).await?)
            .map_err(|_| Problem::invalid("Invalid architecture update."))?;
        Some((tag, change))
    } else {
        None
    };
    let _guard = if change.is_some() {
        Some(api.writer.lock().await)
    } else {
        None
    };
    // Recheck membership even on cache hits and every poll.
    let stream = format!("code/architecture/{id}");
    let (view, snapshot, (version, previous)) = tokio::try_join!(
        factory.read(&api.store),
        api.snapshots.load(&api.store, Space::Personal),
        async {
            if architecture {
                let (version, previous, _) = api.store.stream::<Option<Saved>>(&stream).await?;
                Ok((version, previous))
            } else {
                Ok((0, None))
            }
        }
    )?;
    let (path, origin) = view.checkout(id).ok_or_else(missing)?;
    let revision = snapshot.revision;
    if architecture {
        let (version, saved) = if let Some((tag, change)) = change {
            write::check_revision(&tag, revision)?;
            if change.version != version {
                return Err(Problem(
                    409,
                    "Architecture changed in another tab. Refresh before saving.".into(),
                ));
            }
            let index = indexes
                .get(id, path, origin)
                .await?
                .ok_or_else(|| Problem(409, "The index changed. Refresh before saving.".into()))?;
            let saved = change.graph.validate(&index.bytes)?;
            api.store
                .commit_stream(
                    &stream,
                    version,
                    &saved,
                    &Default::default(),
                    &Default::default(),
                )
                .await?;
            (version + 1, Some(saved))
        } else {
            (version, previous)
        };
        return Ok(tagged(
            Json(serde_json::json!({"version":version,"saved":saved})).into_response(),
            revision,
        ));
    }
    let response = match indexes.get(id, path.clone(), origin).await? {
        None => (StatusCode::ACCEPTED, [(header::RETRY_AFTER, "1")]).into_response(),
        Some(index) => {
            if let Some((commit, symbol)) = source {
                (
                    [(header::CACHE_CONTROL, "private, no-store")],
                    Json(index.source(path, commit, symbol).await?),
                )
                    .into_response()
            } else {
                (
                    [(header::CONTENT_TYPE, "application/json")],
                    index.bytes.clone(),
                )
                    .into_response()
            }
        }
    };
    Ok(tagged(response, revision))
}

#[cfg(test)]
#[tokio::test]
#[ignore = "uses a temporary ClickHouse database"]
async fn code_index_latency() {
    use crate::store::Store;
    use axum::{
        body::{to_bytes, Body},
        extract::State,
    };
    use serde_json::{json, Value};
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().canonicalize().unwrap();
    for i in 0..300 {
        std::fs::write(
            path.join(format!("file{i}.ts")),
            format!(
                "import {{ name{0} as next }} from './file{0}'; export function name{i}() {{next()}}",
                (i + 1) % 300
            ),
        )
        .unwrap();
    }
    for args in [
        vec!["init", "-q"],
        vec!["add", "."],
        vec!["commit", "-qm", "example"],
    ] {
        assert!(std::process::Command::new("git")
            .current_dir(&path)
            .args([
                "-c",
                "user.name=Example",
                "-c",
                "user.email=example@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "-c",
                "core.hooksPath=/dev/null"
            ])
            .args(args)
            .status()
            .unwrap()
            .success());
    }
    let store = Store::new_calendar_fixture().await;
    let api = super::services(store.clone());
    let factories = Factories::default();
    let indexes = Indexes::default();
    let put = async |uri: &str, payload: Value| {
        let req = Request::builder()
            .method("PUT")
            .uri(format!(
                "/api/v1/workspaces/personal/integrations/repositories{uri}"
            ))
            .extension(factories.clone())
            .extension(indexes.clone())
            .header(header::HOST, "127.0.0.1:5188")
            .header(header::IF_MATCH, "\"0\"")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(payload.to_string()))
            .unwrap();
        let start = std::time::Instant::now();
        let response = super::handle(State(api.clone()), req).await;
        let status = response.status().as_u16();
        let _ = to_bytes(response.into_body(), 1_000_000).await.unwrap();
        (status, start.elapsed().as_micros())
    };
    let call = async |method: &str, space: &str, tail: &str, version: u64| {
        let req = Request::builder()
            .method(method)
            .uri(format!(
                "/api/v1/workspaces/{space}/integrations/repositories{tail}"
            ))
            .extension(factories.clone())
            .extension(indexes.clone())
            .header(header::HOST, "127.0.0.1:5188")
            .header(header::IF_MATCH, "\"0\"")
            .header("x-factory-version", version)
            .header(header::CONTENT_TYPE, "application/json")
            .body(if method == "GET" {
                Body::empty()
            } else {
                Body::from(json!({"path":path}).to_string())
            })
            .unwrap();
        let start = std::time::Instant::now();
        let response = super::handle(State(api.clone()), req).await;
        let status = response.status().as_u16();
        let bytes = to_bytes(response.into_body(), 1_000_000).await.unwrap();
        (
            status,
            start.elapsed().as_micros(),
            serde_json::from_slice::<Value>(&bytes).unwrap_or_default(),
        )
    };
    let (status, _, data) = call("POST", "personal", "", 0).await;
    assert_eq!(status, 201, "{data}");
    let url = format!("/{}/code", data["repositories"][0]["id"].as_str().unwrap());
    let mut times = vec![];
    let mut pending = vec![];
    for _ in 0..60 {
        let (status, elapsed, value) = call("GET", "personal", &url, 0).await;
        if status == 202 {
            pending.push(elapsed);
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
            continue;
        }
        assert_eq!(status, 200, "{value}");
        assert_eq!(value["files"].as_array().unwrap().len(), 300);
        assert!(value["files"]
            .as_array()
            .unwrap()
            .iter()
            .all(|f| f["symbols"][0]["calls"].as_array().unwrap().len() == 1));
        times.push(elapsed);
        if times.len() == 20 {
            break;
        }
    }
    let arch = format!("{url}/architecture");
    let head = call("GET", "personal", &url, 0).await.2["commit"].clone();
    let source_url = format!("{url}/{}/symbols/", head.as_str().unwrap());
    std::fs::write(path.join("file0.ts"), "function dirty(){}").unwrap();
    let mut source_reads = vec![];
    for _ in 0..20 {
        let (status, elapsed, body) = call("GET", "personal", &format!("{source_url}0"), 0).await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(body["code"], "export function name0() {next()}");
        assert_eq!(body["sites"], json!([{"start":25,"end":29,"target":1}]));
        assert_eq!(body["firstLine"], 1);
        source_reads.push(elapsed);
    }
    assert_eq!(
        call("GET", "personal", &format!("{source_url}999"), 0)
            .await
            .0,
        404
    );
    assert_eq!(
        call("GET", "personal", &format!("{source_url}../x"), 0)
            .await
            .0,
        404
    );
    assert_eq!(
        call(
            "GET",
            "personal",
            &format!("{url}/{}/symbols/0", "0".repeat(40)),
            0
        )
        .await
        .0,
        409
    );
    assert_eq!(
        call("GET", "example", &format!("{source_url}0"), 0).await.0,
        404
    );
    let mut payload = json!({"version":0,"graph":{"agent":"codex","commit":head,"sampled":2,"nodes":[
        {"name":"Checkout","kind":"Workflow","summary":"Starts an order","evidence":[0],"confirmed":false},
        {"name":"Payment","kind":"Domain","summary":"Charges a card","evidence":[1],"confirmed":false}
    ],"links":[{"from":0,"to":1,"relation":"requests","confidence":"medium"}]}});
    let mut invalid_graph = payload.clone();
    invalid_graph["graph"]["nodes"][0]["evidence"] = json!([999]);
    assert_eq!(put(&arch, invalid_graph).await.0, 422);
    let mut invalid_graph = payload.clone();
    invalid_graph["graph"]["links"][0]["to"] = json!(9);
    assert_eq!(put(&arch, invalid_graph).await.0, 422);
    let mut invalid_graph = payload.clone();
    invalid_graph["graph"]["commit"] = json!("stale");
    assert_eq!(put(&arch, invalid_graph).await.0, 409);
    assert_eq!(call("GET", "example", &arch, 0).await.0, 404);
    // Exercise a full map with a realistic description size and two links
    // per node, including the body size and ClickHouse round trip.
    let nodes: Vec<_> = (0..240).map(|i| json!({
        "name":format!("Order workflow {i}"),"kind":"Workflow",
        "summary": "Validates an order and records its payment before dispatching to the selected carrier.",
        "evidence":[i],"confirmed": i % 4 == 0
    })).collect();
    let links: Vec<_> = (0..480).map(|i| json!({
        "from":i%240,"to":(i+1+i/240)%240,"relation":"requests payment","confidence":"medium"
    })).collect();
    payload["graph"]["sampled"] = json!(240);
    payload["graph"]["nodes"] = json!(nodes);
    payload["graph"]["links"] = json!(links);
    assert!(payload.to_string().len() > 64_000);
    let mut too_many = payload.clone();
    too_many["graph"]["nodes"].as_array_mut().unwrap().push(json!({
        "name":"Extra","kind":"Service","summary":"Extra workflow","evidence":[0],"confirmed":false
    }));
    assert_eq!(put(&arch, too_many).await.0, 422);
    let mut too_many = payload.clone();
    too_many["graph"]["links"]
        .as_array_mut()
        .unwrap()
        .push(json!({
            "from":0,"to":3,"relation":"dispatches","confidence":"low"
        }));
    assert_eq!(put(&arch, too_many).await.0, 422);
    let mut reads = vec![];
    let mut writes = vec![];
    for i in 0..20 {
        let (status, elapsed, data) = call("GET", "personal", &arch, 0).await;
        assert_eq!(status, 200);
        assert_eq!(data["version"], i);
        if i > 0 {
            assert_eq!(data["saved"]["anchors"]["0"][1], "name0");
            assert_eq!(data["saved"]["graph"]["nodes"], payload["graph"]["nodes"]);
            assert_eq!(data["saved"]["graph"]["links"], payload["graph"]["links"]);
        }
        reads.push(elapsed);
        payload["version"] = json!(i);
        let (status, elapsed) = put(&arch, payload.clone()).await;
        assert_eq!(status, 200);
        writes.push(elapsed);
    }
    assert_eq!(put(&arch, payload).await.0, 409);
    let denied = call("GET", "example", &url, 0).await.0;
    let invalid = call("GET", "personal", &format!("{url}?path=bad"), 0)
        .await
        .0;
    let removed = call("DELETE", "personal", "", data["version"].as_u64().unwrap())
        .await
        .0;
    let stale = call("GET", "personal", &url, 0).await.0;
    assert_eq!(call("GET", "personal", &arch, 0).await.0, 404);
    assert_eq!(
        call("GET", "personal", &format!("{source_url}0"), 0)
            .await
            .0,
        404
    );
    store.drop_calendar_fixture().await;
    for (name, mut durations) in [
        ("GET symbol source", source_reads),
        ("GET architecture", reads),
        ("PUT architecture", writes),
    ] {
        durations.sort_unstable();
        println!(
            "{} n=20 p50/p95/max us {} {} {}, misses {}",
            name,
            durations[9],
            durations[18],
            durations[19],
            durations.iter().filter(|&&d| d >= 200000).count()
        );
        assert!(durations[19] < 200000);
    }
    assert_eq!((denied, invalid, removed, stale), (404, 422, 200, 404));
    assert_eq!(times.len(), 20);
    times.sort_unstable();
    println!(
        "GET code pending us {pending:?}, ready n=20 p50/p95/max us {} {} {}, misses {}",
        times[9],
        times[18],
        times[19],
        times
            .iter()
            .chain(&pending)
            .filter(|&&t| t >= 200000)
            .count()
    );
    assert!(!pending.is_empty());
    assert!(times.iter().chain(&pending).all(|&t| t < 200000));
}
