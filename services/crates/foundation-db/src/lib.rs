use std::{path::Path, str::FromStr, time::Duration};

use chrono::{DateTime, Utc};
use foundation_error::AppError;
use serde::{Deserialize, Serialize};
use sqlx::{
    postgres::{PgConnectOptions, PgPoolOptions, PgSslMode},
    PgPool, Postgres, Transaction,
};
use uuid::Uuid;

fn is_loopback_host(host: &str) -> bool {
    matches!(
        host.trim().to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1" | "host.docker.internal"
    )
}

fn parse_pg_ssl_mode(raw: &str) -> Option<PgSslMode> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "disable" => Some(PgSslMode::Disable),
        "allow" => Some(PgSslMode::Allow),
        "prefer" => Some(PgSslMode::Prefer),
        "require" => Some(PgSslMode::Require),
        "verify-ca" | "verify_ca" => Some(PgSslMode::VerifyCa),
        "verify-full" | "verify_full" => Some(PgSslMode::VerifyFull),
        _ => None,
    }
}

pub fn build_pg_connect_options(
    database_url: &str,
    service_name: &str,
    ssl_mode_env: Option<&str>,
    ssl_root_cert_env: Option<&str>,
    is_prod_env: bool,
) -> Result<PgConnectOptions, sqlx::Error> {
    let mut opts = PgConnectOptions::from_str(database_url)?
        .application_name(service_name)
        .options([
            ("statement_timeout", "15000"),
            ("lock_timeout", "5000"),
            ("idle_in_transaction_session_timeout", "30000"),
        ]);

    let root_cert = ssl_root_cert_env
        .map(str::trim)
        .filter(|s| !s.is_empty() && Path::new(s).is_file());
    if let Some(ca_path) = root_cert {
        opts = opts.ssl_root_cert(ca_path);
    }

    if let Some(mode) = ssl_mode_env.and_then(parse_pg_ssl_mode) {
        opts = opts.ssl_mode(mode);
    } else if !is_loopback_host(opts.get_host()) {
        if root_cert.is_some() {
            opts = opts.ssl_mode(PgSslMode::VerifyCa);
        } else if is_prod_env {
            opts = opts.ssl_mode(PgSslMode::Require);
        }
    }

    Ok(opts)
}

pub async fn create_pool(
    database_url: &str,
    service_name: &str,
    max_connections: u32,
) -> Result<PgPool, sqlx::Error> {
    let ssl_mode_env = std::env::var("DB_SSL_MODE").ok();
    let ssl_root_cert_env = std::env::var("DB_SSL_ROOT_CERT").ok();
    let is_prod_env = matches!(
        std::env::var("APP_ENV").ok().as_deref(),
        Some("production") | Some("staging")
    );
    let opts = build_pg_connect_options(
        database_url,
        service_name,
        ssl_mode_env.as_deref(),
        ssl_root_cert_env.as_deref(),
        is_prod_env,
    )?;

    PgPoolOptions::new()
        .max_connections(max_connections.clamp(2, 50))
        .acquire_timeout(Duration::from_secs(5))
        .idle_timeout(Duration::from_secs(300))
        .max_lifetime(Duration::from_secs(1800))
        .connect_with(opts)
        .await
}

/// Opens a transaction scoped strictly to a single tenant for PostgreSQL FORCE RLS.
pub async fn begin_tenant_tx(
    pool: &PgPool,
    tenant_id: Uuid,
) -> Result<Transaction<'_, Postgres>, AppError> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        "SELECT set_config('app.tenant_id', $1, true), set_config('app.tenant_scope', 'tenant', true), set_config('app.rls_strict', 'on', true)",
    )
    .bind(tenant_id.to_string())
    .execute(&mut *tx)
    .await?;
    Ok(tx)
}

/// Opens a transaction explicitly allowed to read across tenants (e.g. outbox relay / admin).
pub async fn begin_system_tx(pool: &PgPool) -> Result<Transaction<'_, Postgres>, AppError> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        "SELECT set_config('app.tenant_scope', 'all', true), set_config('app.rls_strict', 'on', true)",
    )
    .execute(&mut *tx)
    .await?;
    Ok(tx)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutboxEvent {
    pub id: Uuid,
    pub event_type: String,
    pub aggregate_type: String,
    pub aggregate_id: String,
    pub tenant_id: Uuid,
    pub payload: serde_json::Value,
    pub occurred_at: DateTime<Utc>,
}

pub async fn enqueue_outbox_event(
    tx: &mut Transaction<'_, Postgres>,
    event: &OutboxEvent,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO event_outbox (id, event_type, aggregate_type, aggregate_id, tenant_id, payload, occurred_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')",
    )
    .bind(event.id)
    .bind(&event.event_type)
    .bind(&event.aggregate_type)
    .bind(&event.aggregate_id)
    .bind(event.tenant_id)
    .bind(&event.payload)
    .bind(event.occurred_at)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_ssl_on_remote_prod_hosts() {
        let opts = build_pg_connect_options(
            "postgres://app:secret@db.internal:5432/app",
            "foundation-api",
            None,
            None,
            true,
        )
        .expect("opts");
        assert!(matches!(opts.get_ssl_mode(), PgSslMode::Require));
        assert_eq!(opts.get_application_name(), Some("foundation-api"));
    }

    #[test]
    fn respects_explicit_ssl_override() {
        let opts = build_pg_connect_options(
            "postgres://app:secret@127.0.0.1:5432/app",
            "foundation-api",
            Some("disable"),
            None,
            false,
        )
        .expect("opts");
        assert!(matches!(opts.get_ssl_mode(), PgSslMode::Disable));
    }
}
