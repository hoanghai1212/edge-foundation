use std::sync::{Arc, RwLock};

use chrono::Utc;
use foundation_auth::VerifiedAuthContext;
use foundation_bus::{DomainEvent, EventPublisher};
use foundation_db::{begin_tenant_tx, enqueue_outbox_event, OutboxEvent};
use foundation_error::AppError;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use super::domain::{CreateItemRequest, ItemRecord};

#[derive(Clone)]
pub struct ItemService {
    db: Option<PgPool>,
    memory: Arc<RwLock<Vec<ItemRecord>>>,
    events: Arc<dyn EventPublisher>,
}

impl ItemService {
    pub fn new(db: Option<PgPool>, events: Arc<dyn EventPublisher>) -> Self {
        Self {
            db,
            memory: Arc::new(RwLock::new(Vec::new())),
            events,
        }
    }

    pub async fn list(&self, auth: &VerifiedAuthContext) -> Result<Vec<ItemRecord>, AppError> {
        auth.require_permission("items:read")?;

        if let Some(pool) = &self.db {
            let mut tx = begin_tenant_tx(pool, auth.tenant_id).await?;
            let rows = sqlx::query(
                "SELECT id, tenant_id, name, category, created_by, created_at
                 FROM public.items
                 ORDER BY created_at DESC
                 LIMIT 100",
            )
            .fetch_all(&mut *tx)
            .await?;
            tx.commit().await?;

            return rows
                .into_iter()
                .map(|row| {
                    Ok(ItemRecord {
                        id: row.try_get("id")?,
                        tenant_id: row.try_get("tenant_id")?,
                        name: row.try_get("name")?,
                        category: row.try_get("category")?,
                        created_by: row.try_get("created_by")?,
                        created_at: row.try_get("created_at")?,
                    })
                })
                .collect();
        }

        let guard = self
            .memory
            .read()
            .map_err(|_| AppError::Internal("items store lock poisoned".to_owned()))?;
        let mut items: Vec<ItemRecord> = guard
            .iter()
            .filter(|item| item.tenant_id == auth.tenant_id)
            .cloned()
            .collect();
        items.sort_by_key(|item| std::cmp::Reverse(item.created_at));
        Ok(items)
    }

    pub async fn get(&self, auth: &VerifiedAuthContext, id: Uuid) -> Result<ItemRecord, AppError> {
        auth.require_permission("items:read")?;

        if let Some(pool) = &self.db {
            let mut tx = begin_tenant_tx(pool, auth.tenant_id).await?;
            let maybe = sqlx::query(
                "SELECT id, tenant_id, name, category, created_by, created_at
                 FROM public.items
                 WHERE id = $1",
            )
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
            tx.commit().await?;

            let row = maybe.ok_or_else(|| AppError::NotFound("item not found".to_owned()))?;
            let record = ItemRecord {
                id: row.try_get("id")?,
                tenant_id: row.try_get("tenant_id")?,
                name: row.try_get("name")?,
                category: row.try_get("category")?,
                created_by: row.try_get("created_by")?,
                created_at: row.try_get("created_at")?,
            };
            auth.require_tenant(record.tenant_id)?;
            return Ok(record);
        }

        let guard = self
            .memory
            .read()
            .map_err(|_| AppError::Internal("items store lock poisoned".to_owned()))?;
        let record = guard
            .iter()
            .find(|item| item.id == id && item.tenant_id == auth.tenant_id)
            .cloned()
            .ok_or_else(|| AppError::NotFound("item not found".to_owned()))?;
        Ok(record)
    }

    pub async fn create(
        &self,
        auth: &VerifiedAuthContext,
        input: CreateItemRequest,
    ) -> Result<ItemRecord, AppError> {
        auth.require_permission("items:write")?;

        let name = input.name.trim().to_owned();
        if name.is_empty() || name.len() > 200 {
            return Err(AppError::BadRequest(
                "item name must be between 1 and 200 characters".to_owned(),
            ));
        }
        let category = {
            let trimmed = input.category.trim();
            if trimmed.is_empty() {
                "general".to_owned()
            } else {
                trimmed.to_owned()
            }
        };

        let record = ItemRecord {
            id: Uuid::new_v4(),
            tenant_id: auth.tenant_id,
            name,
            category,
            created_by: auth.subject.clone(),
            created_at: Utc::now(),
        };

        let payload = serde_json::json!({
            "itemId": record.id,
            "name": record.name,
            "category": record.category,
        });

        if let Some(pool) = &self.db {
            let mut tx = begin_tenant_tx(pool, auth.tenant_id).await?;
            sqlx::query(
                "INSERT INTO public.items (id, tenant_id, name, category, created_by, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6)",
            )
            .bind(record.id)
            .bind(record.tenant_id)
            .bind(&record.name)
            .bind(&record.category)
            .bind(&record.created_by)
            .bind(record.created_at)
            .execute(&mut *tx)
            .await?;

            enqueue_outbox_event(
                &mut tx,
                &OutboxEvent {
                    id: Uuid::new_v4(),
                    event_type: "items.created".to_owned(),
                    aggregate_type: "item".to_owned(),
                    aggregate_id: record.id.to_string(),
                    tenant_id: record.tenant_id,
                    payload: payload.clone(),
                    occurred_at: record.created_at,
                },
            )
            .await?;

            tx.commit().await?;
        } else {
            let mut guard = self
                .memory
                .write()
                .map_err(|_| AppError::Internal("items store lock poisoned".to_owned()))?;
            guard.push(record.clone());
        }

        let _ = self.events.publish(DomainEvent::new(
            "items.created",
            Some(record.tenant_id),
            payload,
        ));
        Ok(record)
    }
}
