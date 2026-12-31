use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::get,
    Extension, Json, Router,
};
use foundation_auth::VerifiedAuthContext;
use foundation_error::AppError;
use serde::Serialize;
use uuid::Uuid;

use crate::ports::AppState;

use super::domain::{CreateItemRequest, ItemRecord};

#[derive(Serialize)]
struct ListItemsResponse {
    items: Vec<ItemRecord>,
}

async fn list_items(
    State(state): State<AppState>,
    Extension(auth): Extension<VerifiedAuthContext>,
) -> Result<Json<ListItemsResponse>, AppError> {
    let items = state.items.list(&auth).await?;
    Ok(Json(ListItemsResponse { items }))
}

async fn create_item(
    State(state): State<AppState>,
    Extension(auth): Extension<VerifiedAuthContext>,
    Json(input): Json<CreateItemRequest>,
) -> Result<(StatusCode, Json<ItemRecord>), AppError> {
    let created = state.items.create(&auth, input).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn get_item(
    State(state): State<AppState>,
    Extension(auth): Extension<VerifiedAuthContext>,
    Path(id): Path<Uuid>,
) -> Result<Json<ItemRecord>, AppError> {
    let item = state.items.get(&auth, id).await?;
    Ok(Json(item))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/items", get(list_items).post(create_item))
        .route("/items/{id}", get(get_item))
}
