use std::sync::{Arc, Mutex};

use chrono::{DateTime, Utc};
use foundation_error::AppError;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainEvent {
    pub id: Uuid,
    #[serde(rename = "type")]
    pub event_type: String,
    pub version: u32,
    pub occurred_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tenant_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trace_id: Option<String>,
    pub payload: serde_json::Value,
}

impl DomainEvent {
    pub fn new(
        event_type: impl Into<String>,
        tenant_id: Option<Uuid>,
        payload: serde_json::Value,
    ) -> Self {
        Self {
            id: Uuid::new_v4(),
            event_type: event_type.into(),
            version: 1,
            occurred_at: Utc::now(),
            tenant_id,
            trace_id: None,
            payload,
        }
    }
}

pub trait EventPublisher: Send + Sync {
    fn publish(&self, event: DomainEvent) -> Result<(), AppError>;
}

#[derive(Default)]
pub struct NoopEventBus;

impl EventPublisher for NoopEventBus {
    fn publish(&self, _event: DomainEvent) -> Result<(), AppError> {
        Ok(())
    }
}

#[derive(Clone, Default)]
pub struct InMemoryEventBus {
    events: Arc<Mutex<Vec<DomainEvent>>>,
}

impl InMemoryEventBus {
    pub fn snapshot(&self) -> Vec<DomainEvent> {
        self.events.lock().map(|g| g.clone()).unwrap_or_default()
    }
}

impl EventPublisher for InMemoryEventBus {
    fn publish(&self, event: DomainEvent) -> Result<(), AppError> {
        let mut guard = self
            .events
            .lock()
            .map_err(|_| AppError::Internal("event bus lock poisoned".to_owned()))?;
        guard.push(event);
        Ok(())
    }
}
