use std::{env, net::SocketAddr, sync::Arc};

use foundation_api::{build_router, modules::items::service::ItemService, ports::AppState};
use foundation_bus::InMemoryEventBus;
use foundation_crypto::GatewayHmacVerifier;
use foundation_db::create_pool;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
        .with(tracing_subscriber::fmt::layer().with_target(false))
        .init();

    let port = env::var("DOMAIN_PORT")
        .or_else(|_| env::var("PORT"))
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(8080);

    let replay_window_secs = env::var("GATEWAY_REPLAY_WINDOW_SECS")
        .ok()
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(60);

    let verifier = env::var("GATEWAY_HMAC_SECRET")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .map(|secret| Arc::new(GatewayHmacVerifier::new(secret, replay_window_secs)));

    let allow_insecure_dev_bypass = env::var("ALLOW_INSECURE_DEV_BYPASS")
        .ok()
        .map(|v| v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    let db = match env::var("DATABASE_URL") {
        Ok(url) if !url.trim().is_empty() => {
            let max_conns = env::var("DB_MAX_CONNECTIONS")
                .ok()
                .and_then(|v| v.parse::<u32>().ok())
                .unwrap_or(15);
            match create_pool(&url, "foundation-api", max_conns).await {
                Ok(pool) => {
                    tracing::info!("connected to PostgreSQL pool");
                    Some(pool)
                }
                Err(err) => {
                    tracing::error!(error = %err, "failed to connect to DATABASE_URL");
                    std::process::exit(1);
                }
            }
        }
        _ => {
            tracing::warn!("DATABASE_URL not set; running in-memory reference mode");
            None
        }
    };

    let events = Arc::new(InMemoryEventBus::default());
    let state = AppState {
        verifier,
        allow_insecure_dev_bypass,
        items: ItemService::new(db.clone(), events.clone()),
        events,
        db,
    };

    let app = build_router(state);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!(%addr, "foundation-api listening");

    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(err) => {
            tracing::error!(error = %err, %addr, "failed to bind TCP listener");
            std::process::exit(1);
        }
    };

    if let Err(err) = axum::serve(listener, app).await {
        tracing::error!(error = %err, "server exited with error");
        std::process::exit(1);
    }
}
