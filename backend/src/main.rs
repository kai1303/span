mod agent;
mod agent_cli;
mod agents;
mod assessments;
mod codex;
mod domain;
mod http;
mod mcp;
mod model;
mod outcomes;
mod search;
mod store;
mod sync;

#[tokio::main]
async fn main() {
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        if let Err(reason) = mcp::stdio(std::env::args().skip(2).collect()).await {
            eprintln!("{reason}");
            std::process::exit(1);
        }
        return;
    }
    if std::env::args().nth(1).as_deref() == Some("--assessment-relay") {
        return assessments::host().await;
    }
    if std::env::args().nth(1).as_deref() == Some("--check-outcomes") {
        let refresh = std::env::args().nth(2).as_deref() == Some("--refresh-knowledge");
        if outcomes::run(refresh).await.is_err() {
            eprintln!("Could not finish background outcome checks.");
            std::process::exit(1);
        }
        return;
    }
    let address = if std::env::var_os("WORKSPACE_TEST_DB").is_some() {
        "127.0.0.1:5188"
    } else {
        "127.0.0.1:5187"
    };
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .expect("bind local API");
    let (store, contributor) = tokio::try_join!(
        store::Store::connect(store::Role::Manager),
        store::Store::connect(store::Role::Contributor),
    )
    .expect("connect to Workspace ClickHouse");
    assessments::connect(&store).await;
    println!("Workspace API ready at http://{address}");
    axum::serve(listener, http::router(store, contributor))
        .with_graceful_shutdown(async {
            use tokio::signal::unix::{signal, SignalKind};
            let mut terminate = signal(SignalKind::terminate()).expect("listen for termination");
            tokio::select! {
                _ = tokio::signal::ctrl_c() => (),
                _ = terminate.recv() => (),
            }
        })
        .await
        .expect("serve REST API");
}
