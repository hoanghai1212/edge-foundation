use std::collections::BTreeSet;

use foundation_error::AppError;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DataScope {
    Own,
    Team,
    Branch,
    All,
}

#[derive(Debug, Clone)]
pub struct VerifiedAuthContext {
    pub subject: String,
    pub tenant_id: Uuid,
    pub permissions: BTreeSet<String>,
    pub scope: DataScope,
}

impl VerifiedAuthContext {
    pub fn new(
        subject: impl Into<String>,
        tenant_id: Uuid,
        permissions: impl IntoIterator<Item = String>,
        scope: DataScope,
    ) -> Self {
        Self {
            subject: subject.into(),
            tenant_id,
            permissions: permissions.into_iter().collect(),
            scope,
        }
    }

    pub fn require_permission(&self, permission: &str) -> Result<(), AppError> {
        if self.permissions.contains(permission) || self.permissions.contains("*") {
            return Ok(());
        }
        Err(AppError::Forbidden(format!(
            "missing required permission: {permission}"
        )))
    }

    pub fn require_tenant(&self, target_tenant_id: Uuid) -> Result<(), AppError> {
        if self.scope == DataScope::All || self.tenant_id == target_tenant_id {
            return Ok(());
        }
        Err(AppError::NotFound("resource not found".to_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_permission_and_tenant_isolation() {
        let tenant_a = Uuid::new_v4();
        let tenant_b = Uuid::new_v4();
        let ctx = VerifiedAuthContext::new(
            "user-1",
            tenant_a,
            ["items:read".to_owned()],
            DataScope::Branch,
        );

        assert!(ctx.require_permission("items:read").is_ok());
        assert!(ctx.require_permission("items:write").is_err());
        assert!(ctx.require_tenant(tenant_a).is_ok());
        assert!(ctx.require_tenant(tenant_b).is_err());
    }
}
