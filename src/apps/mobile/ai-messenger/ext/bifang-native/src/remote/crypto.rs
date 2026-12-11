//! Pairwise E2EE device key derivation and AES-256-GCM envelope codec.
//!
//! Wire-compatible with `openBitFun/OpenBitFun`:
//! `src/crates/services/services-integrations/src/remote_connect/device_crypto.rs`
//! and `encryption.rs`.

use aes_gcm::aead::{Aead, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Nonce};
use anyhow::{anyhow, ensure, Result};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use hkdf::Hkdf;
use rand::RngCore;
use sha2::Sha256;
use x25519_dalek::{PublicKey, StaticSecret};

pub const KDF_SALT: &[u8] = b"OpenBitFun Relay v1.0.0 device key";
const NONCE_SIZE: usize = 12;

pub fn generate_secret() -> [u8; 32] {
    StaticSecret::random_from_rng(OsRng).to_bytes()
}

pub fn public_key(secret: &[u8; 32]) -> [u8; 32] {
    PublicKey::from(&StaticSecret::from(*secret)).to_bytes()
}

pub fn public_key_base64(secret: &[u8; 32]) -> String {
    BASE64.encode(public_key(secret))
}

pub fn encode_secret_base64(secret: &[u8; 32]) -> String {
    BASE64.encode(secret)
}

pub fn parse_key_32(b64: &str) -> Result<[u8; 32]> {
    let bytes = BASE64
        .decode(b64.trim())
        .map_err(|e| anyhow!("base64 decode key: {e}"))?;
    ensure!(
        bytes.len() == 32,
        "invalid key length: expected 32, got {}",
        bytes.len()
    );
    let mut key = [0u8; 32];
    key.copy_from_slice(&bytes);
    Ok(key)
}

/// X25519 + HKDF-SHA256 symmetric pairwise key derivation.
/// Lexicographic ordering of the two 32-byte public keys makes the derived key
/// identical on both peers while binding both identities and the protocol domain.
pub fn derive_message_key(secret: &[u8; 32], peer_public: &[u8; 32]) -> Result<[u8; 32]> {
    let local_public = public_key(secret);
    let shared = StaticSecret::from(*secret).diffie_hellman(&PublicKey::from(*peer_public));
    if !shared.was_contributory() {
        return Err(anyhow!("invalid peer public key"));
    }
    let (first, second) = if local_public < *peer_public {
        (&local_public, peer_public)
    } else {
        (peer_public, &local_public)
    };
    let mut info = [0u8; 64];
    info[..32].copy_from_slice(first);
    info[32..].copy_from_slice(second);
    let mut key = [0u8; 32];
    Hkdf::<Sha256>::new(Some(KDF_SALT), shared.as_bytes())
        .expand(&info, &mut key)
        .map_err(|_| anyhow!("device message key derivation failed"))?;
    Ok(key)
}

pub fn encrypt_to_base64(key: &[u8; 32], plaintext: &str) -> Result<(String, String)> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| anyhow!("cipher init: {e}"))?;
    let mut nonce_bytes = [0u8; NONCE_SIZE];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| anyhow!("encrypt: {e}"))?;
    Ok((BASE64.encode(ciphertext), BASE64.encode(nonce_bytes)))
}

pub fn decrypt_from_base64(key: &[u8; 32], ciphertext_b64: &str, nonce_b64: &str) -> Result<String> {
    let ct = BASE64
        .decode(ciphertext_b64)
        .map_err(|e| anyhow!("base64 decode ciphertext: {e}"))?;
    let nonce_vec = BASE64
        .decode(nonce_b64)
        .map_err(|e| anyhow!("base64 decode nonce: {e}"))?;
    ensure!(
        nonce_vec.len() == NONCE_SIZE,
        "invalid nonce length: expected {NONCE_SIZE}, got {}",
        nonce_vec.len()
    );
    let mut nonce_bytes = [0u8; NONCE_SIZE];
    nonce_bytes.copy_from_slice(&nonce_vec);
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| anyhow!("cipher init: {e}"))?;
    let plain = cipher
        .decrypt(Nonce::from_slice(&nonce_bytes), ct.as_slice())
        .map_err(|e| anyhow!("decrypt: {e}"))?;
    if plain.first() == Some(&0xff) {
        return Err(anyhow!(
            "peer returned compressed relay payload without accept_encoding offer"
        ));
    }
    String::from_utf8(plain).map_err(|e| anyhow!("invalid UTF-8 relay plaintext: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Canonical OpenBitFun `device_crypto.rs` test vector ensuring 100% wire compatibility.
    #[test]
    fn matches_openbitfun_canonical_kdf_vector() {
        let alice = [7u8; 32];
        let bob = [11u8; 32];
        let charlie = [17u8; 32];

        let sending = derive_message_key(&alice, &public_key(&bob)).unwrap();
        let receiving = derive_message_key(&bob, &public_key(&alice)).unwrap();
        assert_eq!(sending, receiving);

        let hex: String = sending.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex,
            "6e8f5da837e91e9ddb09c5aa7dee229e731fc94499d29d10dcf5f1437193f56c"
        );

        let (data, nonce) = encrypt_to_base64(&sending, "remote approval 毕方").unwrap();
        assert_eq!(
            decrypt_from_base64(&receiving, &data, &nonce).unwrap(),
            "remote approval 毕方"
        );

        let unrelated = derive_message_key(&charlie, &public_key(&alice)).unwrap();
        assert!(decrypt_from_base64(&unrelated, &data, &nonce).is_err());
        assert!(derive_message_key(&alice, &[0u8; 32]).is_err());
    }
}
