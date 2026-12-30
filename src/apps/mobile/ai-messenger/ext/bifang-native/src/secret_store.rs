//! Secret storage for credentials (BYO API keys, future account tokens & X25519 keys).
//!
//! Secrets are never written to NSH Storage or echoed back to JS in plaintext.
//! On Unix/mobile sandboxes, secrets are stored in 0600-permissioned files inside
//! the OS-encrypted app container directory; platform Keychain/Keystore/HUKS adapters
//! can be plugged behind `SecretStore` without changing any caller.

use anyhow::{Context, Result};
use std::fs;
use std::path::{Path, PathBuf};

pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>>;
    fn set(&self, key: &str, value: &str) -> Result<()>;
    fn delete(&self, key: &str) -> Result<()>;
}

pub struct SandboxSecretStore {
    root: PathBuf,
}

impl SandboxSecretStore {
    pub fn open(root: impl AsRef<Path>) -> Result<Self> {
        let root = root.as_ref().to_path_buf();
        fs::create_dir_all(&root).with_context(|| format!("create secret dir {}", root.display()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&root, fs::Permissions::from_mode(0o700));
        }
        Ok(Self { root })
    }

    fn path_for(&self, key: &str) -> Result<PathBuf> {
        anyhow::ensure!(
            !key.is_empty()
                && key.len() <= 64
                && key
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.')),
            "invalid secret key name"
        );
        Ok(self.root.join(format!("{key}.secret")))
    }
}

impl SecretStore for SandboxSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>> {
        let path = self.path_for(key)?;
        match fs::read_to_string(&path) {
            Ok(raw) => {
                let trimmed = raw.trim().to_string();
                if trimmed.is_empty() {
                    Ok(None)
                } else {
                    Ok(Some(trimmed))
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(err) => Err(err).with_context(|| format!("read secret {key}")),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<()> {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            return self.delete(key);
        }
        let path = self.path_for(key)?;
        // Replacing in the same directory keeps the previous complete value
        // available if the process stops while staging a credential rotation.
        use std::io::Write;
        let tmp = self.root.join(format!(".{}.tmp", uuid::Uuid::new_v4().simple()));
        let mut options = fs::OpenOptions::new();
        options.create_new(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp).with_context(|| format!("stage secret {key}"))?;
        let result = file.write_all(trimmed.as_bytes()).and_then(|_| {
            drop(file);
            fs::rename(&tmp, &path)
        });
        if result.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        result.with_context(|| format!("write secret {key}"))
    }

    fn delete(&self, key: &str) -> Result<()> {
        let path = self.path_for(key)?;
        match fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(err) => Err(err).with_context(|| format!("delete secret {key}")),
        }
    }
}

/// Returns a display-safe masked preview of a secret (never exposing the full key).
pub fn mask_secret(secret: &str) -> String {
    let trimmed = secret.trim();
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = chars[..3].iter().collect();
    let suffix: String = chars[chars.len() - 4..].iter().collect();
    format!("{prefix}••••{suffix}")
}
