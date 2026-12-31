use std::time::{SystemTime, UNIX_EPOCH};

use axum::{
    body::Body,
    extract::{Request, State},
    http::HeaderMap,
    middleware::Next,
    response::Response,
};
use foundation_auth::{DataScope, VerifiedAuthContext};
use foundation_crypto::{
    sha256_hex, GW_HEADER_NONCE, GW_HEADER_PERMISSIONS, GW_HEADER_SIGNATURE, GW_HEADER_SUBJECT,
    GW_HEADER_TENANT_ID, GW_HEADER_TIMESTAMP,
};
use foundation_error::AppError;
use http_body_util::BodyExt;
use uuid::Uuid;

use crate::ports::AppState;

const MAX_VERIFY_BODY_BYTES: usize = 2 * 1024 * 1024;

fn header_str<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
}

fn current_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub async fn verify_gateway_trust(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Result<Response, AppError> {
    let verifier = match &state.verifier {
        Some(v) => v,
        None if state.allow_insecure_dev_bypass => {
            let tenant_id = header_str(request.headers(), GW_HEADER_TENANT_ID)
                .parse::<Uuid>()
                .unwrap_or_else(|_| Uuid::from_u128(1));
            let subject = {
                let raw = header_str(request.headers(), GW_HEADER_SUBJECT);
                if raw.is_empty() {
                    "dev-local".to_owned()
                } else {
                    raw.to_owned()
                }
            };
            let perms: Vec<String> = header_str(request.headers(), GW_HEADER_PERMISSIONS)
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .collect();
            let effective_perms = if perms.is_empty() {
                vec!["items:read".to_owned(), "items:write".to_owned()]
            } else {
                perms
            };
            let mut req = request;
            req.extensions_mut().insert(VerifiedAuthContext::new(
                subject,
                tenant_id,
                effective_perms,
                DataScope::Branch,
            ));
            return Ok(next.run(req).await);
        }
        None => {
            return Err(AppError::Unauthorized(
                "gateway HMAC verifier not configured (fail-closed)".to_owned(),
            ));
        }
    };

    let method = request.method().as_str().to_owned();
    let path_and_query = request
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_owned())
        .unwrap_or_else(|| request.uri().path().to_owned());

    let (parts, body) = request.into_parts();
    let collected = body
        .collect()
        .await
        .map_err(|_| AppError::BadRequest("failed to read request body".to_owned()))?;
    let bytes = collected.to_bytes();
    if bytes.len() > MAX_VERIFY_BODY_BYTES {
        return Err(AppError::BadRequest("request payload too large".to_owned()));
    }

    let body_hash = sha256_hex(&bytes);
    let claims = verifier.verify(
        &method,
        &path_and_query,
        &body_hash,
        header_str(&parts.headers, GW_HEADER_TIMESTAMP),
        header_str(&parts.headers, GW_HEADER_NONCE),
        header_str(&parts.headers, GW_HEADER_SIGNATURE),
        header_str(&parts.headers, GW_HEADER_TENANT_ID),
        header_str(&parts.headers, GW_HEADER_SUBJECT),
        header_str(&parts.headers, GW_HEADER_PERMISSIONS),
        current_epoch_secs(),
    )?;

    let tenant_id = claims
        .tenant_id
        .parse::<Uuid>()
        .map_err(|_| AppError::BadRequest("x-tenant-id must be a valid UUID".to_owned()))?;

    let mut rebuilt = Request::from_parts(parts, Body::from(bytes));
    rebuilt.extensions_mut().insert(VerifiedAuthContext::new(
        claims.subject,
        tenant_id,
        claims.permissions,
        DataScope::Branch,
    ));

    Ok(next.run(rebuilt).await)
}
