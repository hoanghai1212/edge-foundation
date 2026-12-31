use std::collections::HashMap;

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    XChaCha20Poly1305, XNonce,
};
use foundation_error::AppError;
use ring::{
    hmac,
    rand::{SecureRandom, SystemRandom},
};
use sha2::{Digest, Sha256};
use zeroize::Zeroize;

pub const GW_HEADER_TIMESTAMP: &str = "x-gw-timestamp";
pub const GW_HEADER_NONCE: &str = "x-gw-nonce";
pub const GW_HEADER_SIGNATURE: &str = "x-gw-signature";
pub const GW_HEADER_TENANT_ID: &str = "x-tenant-id";
pub const GW_HEADER_SUBJECT: &str = "x-auth-subject";
pub const GW_HEADER_PERMISSIONS: &str = "x-auth-permissions";

pub fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn hex_to_bytes(hex: &str) -> Result<Vec<u8>, AppError> {
    let trimmed = hex.trim();
    if trimmed.len() % 2 != 0 {
        return Err(AppError::BadRequest("invalid hex length".to_owned()));
    }
    let mut out = Vec::with_capacity(trimmed.len() / 2);
    for i in (0..trimmed.len()).step_by(2) {
        let byte = u8::from_str_radix(&trimmed[i..i + 2], 16)
            .map_err(|_| AppError::BadRequest("invalid hex character".to_owned()))?;
        out.push(byte);
    }
    Ok(out)
}

pub fn sha256_hex(data: &[u8]) -> String {
    let digest = Sha256::digest(data);
    bytes_to_hex(&digest)
}

pub fn blind_index(key: &[u8], value: &str) -> String {
    let normalized = value.trim().to_ascii_lowercase();
    let signing_key = hmac::Key::new(hmac::HMAC_SHA256, key);
    let tag = hmac::sign(&signing_key, normalized.as_bytes());
    bytes_to_hex(tag.as_ref())
}

pub struct SecretKey([u8; 32]);

impl Drop for SecretKey {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

/// KeyRing supporting versioned XChaCha20-Poly1305 field-level encryption & rotation.
pub struct KeyRing {
    active_version: String,
    keys: HashMap<String, SecretKey>,
}

impl KeyRing {
    pub fn from_single(version: impl Into<String>, raw_key: [u8; 32]) -> Self {
        let ver = version.into();
        let mut keys = HashMap::new();
        keys.insert(ver.clone(), SecretKey(raw_key));
        Self {
            active_version: ver,
            keys,
        }
    }

    pub fn add_key(&mut self, version: impl Into<String>, raw_key: [u8; 32]) {
        self.keys.insert(version.into(), SecretKey(raw_key));
    }

    /// Format: `<version>:<base64(nonce_24 || ciphertext_with_tag)>`
    pub fn encrypt_field(&self, plaintext: &[u8], aad: &[u8]) -> Result<String, AppError> {
        let key = self
            .keys
            .get(&self.active_version)
            .ok_or_else(|| AppError::Internal("active encryption key missing".to_owned()))?;
        let cipher = XChaCha20Poly1305::new((&key.0).into());
        let mut nonce_bytes = [0u8; 24];
        SystemRandom::new()
            .fill(&mut nonce_bytes)
            .map_err(|_| AppError::Internal("csprng failure".to_owned()))?;
        let nonce = XNonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(
                nonce,
                Payload {
                    msg: plaintext,
                    aad,
                },
            )
            .map_err(|_| AppError::Internal("encryption failure".to_owned()))?;

        let mut combined = Vec::with_capacity(24 + ciphertext.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&ciphertext);
        Ok(format!("{}:{}", self.active_version, B64.encode(combined)))
    }

    pub fn decrypt_field(&self, encoded: &str, aad: &[u8]) -> Result<Vec<u8>, AppError> {
        let (version, payload_b64) = encoded
            .split_once(':')
            .ok_or_else(|| AppError::BadRequest("invalid encrypted field envelope".to_owned()))?;
        let key = self
            .keys
            .get(version)
            .ok_or_else(|| AppError::Internal("unknown encryption key version".to_owned()))?;
        let combined = B64
            .decode(payload_b64)
            .map_err(|_| AppError::BadRequest("invalid encrypted field base64".to_owned()))?;
        if combined.len() < 24 {
            return Err(AppError::BadRequest(
                "encrypted payload shorter than nonce".to_owned(),
            ));
        }
        let (nonce_bytes, ciphertext) = combined.split_at(24);
        let cipher = XChaCha20Poly1305::new((&key.0).into());
        cipher
            .decrypt(
                XNonce::from_slice(nonce_bytes),
                Payload {
                    msg: ciphertext,
                    aad,
                },
            )
            .map_err(|_| AppError::Unauthorized("decryption authentication failed".to_owned()))
    }
}

pub fn normalize_permissions(raw: &str) -> String {
    let mut parts: Vec<&str> = raw
        .split(',')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect();
    parts.sort_unstable();
    parts.dedup();
    parts.join(",")
}

/// Canonical string MUST match `packages/security/src/index.ts` byte-for-byte.
#[allow(clippy::too_many_arguments)]
pub fn build_canonical_gateway_string(
    method: &str,
    path_and_query: &str,
    body_hash_hex: &str,
    timestamp: &str,
    nonce: &str,
    tenant_id: &str,
    subject: &str,
    permissions: &str,
) -> String {
    [
        method.to_ascii_uppercase(),
        path_and_query.to_owned(),
        body_hash_hex.to_ascii_lowercase(),
        timestamp.to_owned(),
        nonce.to_owned(),
        tenant_id.to_owned(),
        subject.to_owned(),
        permissions.to_owned(),
    ]
    .join("\n")
}

#[derive(Debug, Clone)]
pub struct VerifiedGatewayClaims {
    pub tenant_id: String,
    pub subject: String,
    pub permissions: Vec<String>,
    pub timestamp: i64,
    pub nonce: String,
}

#[derive(Clone)]
pub struct GatewayHmacVerifier {
    secret: Vec<u8>,
    replay_window_secs: i64,
}

impl Drop for GatewayHmacVerifier {
    fn drop(&mut self) {
        self.secret.zeroize();
    }
}

impl GatewayHmacVerifier {
    pub fn new(secret: impl Into<Vec<u8>>, replay_window_secs: i64) -> Self {
        Self {
            secret: secret.into(),
            replay_window_secs: replay_window_secs.max(1),
        }
    }

    pub fn sign_canonical(&self, canonical: &str) -> String {
        let key = hmac::Key::new(hmac::HMAC_SHA256, &self.secret);
        let tag = hmac::sign(&key, canonical.as_bytes());
        bytes_to_hex(tag.as_ref())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn verify(
        &self,
        method: &str,
        path_and_query: &str,
        body_hash_hex: &str,
        timestamp_raw: &str,
        nonce: &str,
        signature_hex: &str,
        tenant_id: &str,
        subject: &str,
        permissions_raw: &str,
        now_epoch_secs: i64,
    ) -> Result<VerifiedGatewayClaims, AppError> {
        let ts_trimmed = timestamp_raw.trim();
        let nonce_trimmed = nonce.trim();
        let sig_trimmed = signature_hex.trim();
        let tenant_trimmed = tenant_id.trim();
        let subject_trimmed = subject.trim();

        if ts_trimmed.is_empty()
            || nonce_trimmed.is_empty()
            || sig_trimmed.is_empty()
            || tenant_trimmed.is_empty()
            || subject_trimmed.is_empty()
        {
            return Err(AppError::Unauthorized(
                "missing required gateway signature headers".to_owned(),
            ));
        }

        let timestamp = ts_trimmed
            .parse::<i64>()
            .map_err(|_| AppError::Unauthorized("invalid gateway timestamp".to_owned()))?;
        if (now_epoch_secs - timestamp).abs() > self.replay_window_secs {
            return Err(AppError::Unauthorized(
                "gateway signature timestamp outside replay window".to_owned(),
            ));
        }

        let sig_bytes = hex_to_bytes(sig_trimmed)
            .map_err(|_| AppError::Unauthorized("invalid gateway signature encoding".to_owned()))?;
        let normalized_perms = normalize_permissions(permissions_raw);
        let canonical = build_canonical_gateway_string(
            method,
            path_and_query,
            body_hash_hex,
            ts_trimmed,
            nonce_trimmed,
            tenant_trimmed,
            subject_trimmed,
            &normalized_perms,
        );

        let key = hmac::Key::new(hmac::HMAC_SHA256, &self.secret);
        hmac::verify(&key, canonical.as_bytes(), &sig_bytes)
            .map_err(|_| AppError::Unauthorized("invalid gateway HMAC signature".to_owned()))?;

        let permissions = if normalized_perms.is_empty() {
            Vec::new()
        } else {
            normalized_perms.split(',').map(str::to_owned).collect()
        };

        Ok(VerifiedGatewayClaims {
            tenant_id: tenant_trimmed.to_owned(),
            subject: subject_trimmed.to_owned(),
            permissions,
            timestamp,
            nonce: nonce_trimmed.to_owned(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyring_encrypts_decrypts_and_rejects_wrong_aad() {
        let ring = KeyRing::from_single("v1", [7u8; 32]);
        let ct = ring
            .encrypt_field(b"sensitive-data", b"tenant:1")
            .expect("encrypt");
        assert!(ct.starts_with("v1:"));
        let pt = ring.decrypt_field(&ct, b"tenant:1").expect("decrypt");
        assert_eq!(pt, b"sensitive-data");
        assert!(ring.decrypt_field(&ct, b"tenant:2").is_err());
    }

    #[test]
    fn blind_index_is_deterministic_and_case_insensitive() {
        let a = blind_index(b"key-123", " Alice@Example.COM ");
        let b = blind_index(b"key-123", "alice@example.com");
        assert_eq!(a, b);
        assert_eq!(a.len(), 64);
    }

    #[test]
    fn hmac_verifier_matches_ts_canonical_vector_and_rejects_tampering() {
        let verifier = GatewayHmacVerifier::new("test-shared-gateway-secret-0123456789abcdef", 60);
        let body_hash = sha256_hex(br#"{"name":"Widget"}"#);
        let canonical = build_canonical_gateway_string(
            "POST",
            "/items?dry=1",
            &body_hash,
            "1700000000",
            "nonce-fixed-01",
            "00000000-0000-0000-0000-000000000001",
            "user-42",
            "items:read,items:write",
        );
        assert_eq!(
            canonical,
            format!(
                "POST\n/items?dry=1\n{body_hash}\n1700000000\nnonce-fixed-01\n00000000-0000-0000-0000-000000000001\nuser-42\nitems:read,items:write"
            )
        );

        let sig = verifier.sign_canonical(&canonical);
        let ok = verifier.verify(
            "POST",
            "/items?dry=1",
            &body_hash,
            "1700000000",
            "nonce-fixed-01",
            &sig,
            "00000000-0000-0000-0000-000000000001",
            "user-42",
            "items:write, items:read",
            1700000010,
        );
        assert!(ok.is_ok());

        let tampered = verifier.verify(
            "POST",
            "/items?dry=1",
            &sha256_hex(br#"{"name":"Hacked"}"#),
            "1700000000",
            "nonce-fixed-01",
            &sig,
            "00000000-0000-0000-0000-000000000001",
            "user-42",
            "items:read,items:write",
            1700000010,
        );
        assert!(tampered.is_err());

        let expired = verifier.verify(
            "POST",
            "/items?dry=1",
            &body_hash,
            "1700000000",
            "nonce-fixed-01",
            &sig,
            "00000000-0000-0000-0000-000000000001",
            "user-42",
            "items:read,items:write",
            1700000500,
        );
        assert!(expired.is_err());
    }
}
