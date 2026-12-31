use std::{
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use foundation_api::{build_router, modules::items::service::ItemService, ports::AppState};
use foundation_bus::InMemoryEventBus;
use foundation_crypto::{
    build_canonical_gateway_string, normalize_permissions, sha256_hex, GatewayHmacVerifier,
    GW_HEADER_NONCE, GW_HEADER_PERMISSIONS, GW_HEADER_SIGNATURE, GW_HEADER_SUBJECT,
    GW_HEADER_TENANT_ID, GW_HEADER_TIMESTAMP,
};
use http_body_util::BodyExt;
use tower::ServiceExt;
use uuid::Uuid;

const TEST_SECRET: &str = "integration-shared-hmac-secret-0123456789";

fn test_state() -> (AppState, Arc<InMemoryEventBus>) {
    let events = Arc::new(InMemoryEventBus::default());
    let state = AppState {
        verifier: Some(Arc::new(GatewayHmacVerifier::new(TEST_SECRET, 60))),
        allow_insecure_dev_bypass: false,
        items: ItemService::new(None, events.clone()),
        events: events.clone(),
        db: None,
    };
    (state, events)
}

fn signed_request(
    method: &str,
    path_and_query: &str,
    tenant_id: Uuid,
    subject: &str,
    permissions: &str,
    body_bytes: &[u8],
) -> Request<Body> {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("clock")
        .as_secs()
        .to_string();
    let nonce = Uuid::new_v4().to_string();
    let body_hash = sha256_hex(body_bytes);
    let norm_perms = normalize_permissions(permissions);
    let canonical = build_canonical_gateway_string(
        method,
        path_and_query,
        &body_hash,
        &ts,
        &nonce,
        &tenant_id.to_string(),
        subject,
        &norm_perms,
    );
    let verifier = GatewayHmacVerifier::new(TEST_SECRET, 60);
    let sig = verifier.sign_canonical(&canonical);

    Request::builder()
        .method(method)
        .uri(path_and_query)
        .header("content-type", "application/json")
        .header(GW_HEADER_TIMESTAMP, ts)
        .header(GW_HEADER_NONCE, nonce)
        .header(GW_HEADER_SIGNATURE, sig)
        .header(GW_HEADER_TENANT_ID, tenant_id.to_string())
        .header(GW_HEADER_SUBJECT, subject)
        .header(GW_HEADER_PERMISSIONS, permissions)
        .body(Body::from(body_bytes.to_vec()))
        .expect("build request")
}

#[tokio::test]
async fn rejects_unsigned_direct_request_fail_closed() {
    let (state, _) = test_state();
    let app = build_router(state);

    let res = app
        .oneshot(
            Request::builder()
                .uri("/items")
                .body(Body::empty())
                .expect("req"),
        )
        .await
        .expect("resp");
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn enforces_permissions_and_tenant_isolation_across_signed_calls() {
    let (state, events) = test_state();
    let app = build_router(state);
    let tenant_a = Uuid::new_v4();
    let tenant_b = Uuid::new_v4();

    // Missing write permission -> 403
    let denied = app
        .clone()
        .oneshot(signed_request(
            "POST",
            "/items",
            tenant_a,
            "reader-1",
            "items:read",
            br#"{"name":"Forbidden"}"#,
        ))
        .await
        .expect("resp");
    assert_eq!(denied.status(), StatusCode::FORBIDDEN);

    // Tenant A creates item -> 201
    let created_res = app
        .clone()
        .oneshot(signed_request(
            "POST",
            "/items",
            tenant_a,
            "writer-1",
            "items:read,items:write",
            br#"{"name":"Portable Widget","category":"infra"}"#,
        ))
        .await
        .expect("resp");
    assert_eq!(created_res.status(), StatusCode::CREATED);
    let created_bytes = created_res
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    let created_json: serde_json::Value = serde_json::from_slice(&created_bytes).expect("json");
    let item_id = created_json["id"].as_str().expect("id string");

    // Tenant B attempts to read Tenant A's item -> 404 (BOLA blocked)
    let cross_tenant = app
        .clone()
        .oneshot(signed_request(
            "GET",
            &format!("/items/{item_id}"),
            tenant_b,
            "other-user",
            "items:read",
            b"",
        ))
        .await
        .expect("resp");
    assert_eq!(cross_tenant.status(), StatusCode::NOT_FOUND);

    // Tenant A reads its own item -> 200
    let own_read = app
        .oneshot(signed_request(
            "GET",
            &format!("/items/{item_id}"),
            tenant_a,
            "writer-1",
            "items:read",
            b"",
        ))
        .await
        .expect("resp");
    assert_eq!(own_read.status(), StatusCode::OK);
    assert_eq!(events.snapshot().len(), 1);
}
