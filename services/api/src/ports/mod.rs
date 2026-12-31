use std::sync::Arc;

use foundation_bus::EventPublisher;
use foundation_crypto::GatewayHmacVerifier;
use sqlx::PgPool;

use crate::modules::items::service::ItemService;

#[derive(Clone)]
pub struct AppState {
    pub verifier: Option<Arc<GatewayHmacVerifier>>,
    pub allow_insecure_dev_bypass: bool,
    pub items: ItemService,
    pub events: Arc<dyn EventPublisher>,
    pub db: Option<PgPool>,
}
