mod agent;
mod agent_cli;
mod agents;
mod codex;
mod domain;
mod http;
mod model;
mod store;
mod sync;

#[tokio::main]
async fn main() {
    let address = if std::env::var_os("WORKSPACE_TEST_DB").is_some() {
        "127.0.0.1:5188"
    } else {
        "127.0.0.1:5187"
    };
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .expect("bind local API");
    let store = store::Store::connect()
        .await
        .expect("connect to Workspace ClickHouse");
    println!("Workspace API ready at http://{address}");
    axum::serve(listener, http::router(store))
        .await
        .expect("serve REST API");
}
