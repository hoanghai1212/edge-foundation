pub mod middleware;
pub mod modules;
pub mod ports;

use axum::{
    extract::{DefaultBodyLimit, State},
    middleware as axum_mw,
    routing::get,
    Json, Router,
};
use serde_json::{json, Value};
use tower_http::trace::TraceLayer;

use crate::{middleware::gateway_trust::verify_gateway_trust, ports::AppState};

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok", "service": "foundation-api" }))
}

async fn ready(State(state): State<AppState>) -> Json<Value> {
    let mode = if state.db.is_some() {
        "postgres-rls"
    } else {
        "in-memory"
    };
    Json(json!({ "status": "ready", "storage": mode }))
}

pub fn build_router(state: AppState) -> Router {
    let protected = Router::new()
        .merge(modules::items::routes::router())
        .route_layer(axum_mw::from_fn_with_state(
            state.clone(),
            verify_gateway_trust,
        ));

    Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
        .merge(protected)
        .layer(DefaultBodyLimit::max(2 * 1024 * 1024))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
