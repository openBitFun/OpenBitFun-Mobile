//! Dual-mode model configuration (BYO + Managed OpenBitFun Proxy) and ModelProvider adapter.

use crate::secret_store::{mask_secret, SecretStore};
use anyhow::{anyhow, ensure, Result};
use async_trait::async_trait;
use obf_agent_core::{ModelProvider, ModelStream, ToolDefinition};
use obf_agent_providers::{resolve_request_url, AIClient, AIConfig};
use serde::{Deserialize, Serialize};

pub const SECRET_BYO_API_KEY: &str = "byo_api_key";
pub const SECRET_MANAGED_ACCOUNT_TOKEN: &str = "managed_account_token";
pub const DEFAULT_MANAGED_ENDPOINT: &str = "https://api.openbitfun.com/v1";
pub const DEFAULT_MANAGED_MODEL: &str = "bifang-default";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelMode {
    Managed,
    Byo,
}

impl Default for ModelMode {
    fn default() -> Self {
        Self::Byo
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderFormat {
    Openai,
    Anthropic,
    Gemini,
    Responses,
}

impl Default for ProviderFormat {
    fn default() -> Self {
        Self::Openai
    }
}

impl ProviderFormat {
    pub fn as_sdk_format(self) -> &'static str {
        match self {
            Self::Openai => "openai",
            Self::Anthropic => "anthropic",
            Self::Gemini => "gemini",
            Self::Responses => "responses",
        }
    }

    pub fn default_base_url(self) -> &'static str {
        match self {
            Self::Openai | Self::Responses => "https://api.openai.com/v1",
            Self::Anthropic => "https://api.anthropic.com",
            Self::Gemini => "https://generativelanguage.googleapis.com/v1beta",
        }
    }

    pub fn default_model(self) -> &'static str {
        match self {
            Self::Openai => "gpt-4.1-mini",
            Self::Responses => "gpt-4.1",
            Self::Anthropic => "claude-sonnet-4-5",
            Self::Gemini => "gemini-2.5-flash",
        }
    }
}

/// Non-secret model metadata persisted in SQLite.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredModelSettings {
    #[serde(default)]
    pub mode: ModelMode,
    #[serde(default)]
    pub provider_format: ProviderFormat,
    #[serde(default = "default_byo_base_url")]
    pub base_url: String,
    #[serde(default = "default_byo_model")]
    pub model: String,
    #[serde(default = "default_managed_endpoint")]
    pub managed_endpoint: String,
    #[serde(default = "default_managed_model")]
    pub managed_model: String,
    #[serde(default = "default_context_window")]
    pub context_window: u32,
}

fn default_byo_base_url() -> String {
    ProviderFormat::Openai.default_base_url().to_string()
}

fn default_byo_model() -> String {
    ProviderFormat::Openai.default_model().to_string()
}

fn default_managed_endpoint() -> String {
    DEFAULT_MANAGED_ENDPOINT.to_string()
}

fn default_managed_model() -> String {
    DEFAULT_MANAGED_MODEL.to_string()
}

fn default_context_window() -> u32 {
    128_000
}

impl Default for StoredModelSettings {
    fn default() -> Self {
        Self {
            mode: ModelMode::Byo,
            provider_format: ProviderFormat::Openai,
            base_url: default_byo_base_url(),
            model: default_byo_model(),
            managed_endpoint: default_managed_endpoint(),
            managed_model: default_managed_model(),
            context_window: default_context_window(),
        }
    }
}

/// Payload sent from UI when saving model settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveModelSettingsInput {
    pub mode: ModelMode,
    pub provider_format: ProviderFormat,
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub managed_endpoint: Option<String>,
    #[serde(default)]
    pub managed_model: Option<String>,
    #[serde(default)]
    pub managed_token: Option<String>,
}

/// Public, secret-safe projection returned to NSH UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicModelConfig {
    pub mode: ModelMode,
    pub provider_format: ProviderFormat,
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub masked_api_key: Option<String>,
    pub managed_endpoint: String,
    pub managed_model: String,
    pub has_managed_token: bool,
    pub ready: bool,
    pub active_label: String,
    pub readiness_hint: String,
}

impl StoredModelSettings {
    pub fn to_public(&self, secrets: &dyn SecretStore) -> Result<PublicModelConfig> {
        let byo_key = secrets.get(SECRET_BYO_API_KEY)?;
        let managed_token = secrets.get(SECRET_MANAGED_ACCOUNT_TOKEN)?;
        let has_api_key = byo_key.is_some();
        let has_managed_token = managed_token.is_some();
        let masked_api_key = byo_key.as_deref().map(mask_secret);

        let (ready, active_label, readiness_hint) = match self.mode {
            ModelMode::Byo => {
                let valid = has_api_key
                    && !self.base_url.trim().is_empty()
                    && !self.model.trim().is_empty();
                let label = format!("BYO · {}", self.model.trim());
                let hint = if valid {
                    "已就绪：端侧 OpenBitFun-SDK 直接调用你的模型".to_string()
                } else {
                    "尚未填写 API Key，请先配置后启用实时对话".to_string()
                };
                (valid, label, hint)
            }
            ModelMode::Managed => {
                let valid = has_managed_token && !self.managed_endpoint.trim().is_empty();
                let label = format!("官方托管 · {}", self.managed_model.trim());
                let hint = if valid {
                    "已就绪：通过 OpenBitFun 账号托管通道运行".to_string()
                } else {
                    "需要登录 OpenBitFun 账号或配置托管令牌；也可随时切至自有模型 (BYO)".to_string()
                };
                (valid, label, hint)
            }
        };

        Ok(PublicModelConfig {
            mode: self.mode,
            provider_format: self.provider_format,
            base_url: self.base_url.clone(),
            model: self.model.clone(),
            has_api_key,
            masked_api_key,
            managed_endpoint: self.managed_endpoint.clone(),
            managed_model: self.managed_model.clone(),
            has_managed_token,
            ready,
            active_label,
            readiness_hint,
        })
    }

    pub fn build_ai_config(&self, secrets: &dyn SecretStore) -> Result<AIConfig> {
        match self.mode {
            ModelMode::Byo => {
                let api_key = secrets
                    .get(SECRET_BYO_API_KEY)?
                    .ok_or_else(|| anyhow!("请先在「我的毕方」中配置模型 API Key"))?;
                let base_url = self.base_url.trim();
                let model = self.model.trim();
                ensure!(!base_url.is_empty(), "模型 Base URL 不能为空");
                ensure!(!model.is_empty(), "模型名称不能为空");
                let format = self.provider_format.as_sdk_format();
                let request_url = resolve_request_url(base_url, format, model);
                build_sdk_ai_config(
                    format!("byo-{model}"),
                    model.to_string(),
                    base_url.to_string(),
                    request_url,
                    api_key,
                    format.to_string(),
                    self.context_window,
                )
            }
            ModelMode::Managed => {
                let token = secrets
                    .get(SECRET_MANAGED_ACCOUNT_TOKEN)?
                    .ok_or_else(|| anyhow!("官方托管模式需要先登录 OpenBitFun 账号，或切至自有模型 (BYO)"))?;
                let base_url = self.managed_endpoint.trim();
                let model = self.managed_model.trim();
                ensure!(!base_url.is_empty(), "托管模型端点不能为空");
                ensure!(!model.is_empty(), "托管模型名称不能为空");
                let request_url = resolve_request_url(base_url, "openai", model);
                build_sdk_ai_config(
                    format!("managed-{model}"),
                    model.to_string(),
                    base_url.to_string(),
                    request_url,
                    token,
                    "openai".to_string(),
                    self.context_window,
                )
            }
        }
    }

    pub fn build_model_provider(&self, secrets: &dyn SecretStore) -> Result<Box<dyn ModelProvider>> {
        let config = self.build_ai_config(secrets)?;
        #[cfg(target_env = "ohos")]
        if config.format == "openai" {
            return Ok(Box::new(crate::openai_direct::DirectOpenAiStreamProvider::new(
                &config,
            )?));
        }
        Ok(match self.mode {
            ModelMode::Byo => Box::new(AIClient::new_with_proxy(
                config,
                Some(obf_agent_core::types::ProxyConfig::default()),
            )),
            ModelMode::Managed => Box::new(ManagedModelProvider::new(config)),
        })
    }
}

fn build_sdk_ai_config(
    name: String,
    model: String,
    base_url: String,
    request_url: String,
    api_key: String,
    format: String,
    context_window: u32,
) -> Result<AIConfig> {
    let json = serde_json::json!({
        "name": name,
        "model": model,
        "base_url": base_url,
        "request_url": request_url,
        "api_key": api_key,
        "format": format,
        "context_window": context_window,
        "inline_think_in_text": false,
        "skip_ssl_verify": false
    });
    serde_json::from_value(json).map_err(|e| anyhow!("invalid AIConfig: {e}"))
}

/// Managed-mode ModelProvider delegating streaming transport to `obf-agent-providers::AIClient`.
/// Keeping this distinct type makes it straightforward to inject OpenBitFun-specific
/// account headers, quota diagnostics, or token refresh in Phase 2.
pub struct ManagedModelProvider {
    model_id: String,
    client: AIClient,
}

impl ManagedModelProvider {
    pub fn new(config: AIConfig) -> Self {
        let model_id = config.model.clone();
        let client = AIClient::new_with_proxy(config, Some(obf_agent_core::types::ProxyConfig::default()));
        Self { model_id, client }
    }
}

#[async_trait]
impl ModelProvider for ManagedModelProvider {
    fn model_id(&self) -> &str {
        &self.model_id
    }

    async fn stream(
        &self,
        messages: Vec<obf_agent_core::Message>,
        tools: Vec<ToolDefinition>,
    ) -> Result<ModelStream> {
        self.client.stream(messages, tools).await
    }
}
