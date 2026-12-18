//! Direct, proxy-free OpenAI Chat Completions streaming provider using small
//! TLS records and fresh HTTP/1.1 connections for mobile/HarmonyOS reliability.

#![cfg_attr(not(target_env = "ohos"), allow(dead_code))]

use anyhow::{anyhow, ensure, Result};
use async_trait::async_trait;
use futures::{stream, StreamExt};
use obf_agent_core::types::AIConfig;
use obf_agent_core::{
    Message, ModelProvider, ModelStream, ToolDefinition, UnifiedResponse, UnifiedTokenUsage,
    UnifiedToolCall,
};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot};

const DIRECT_TLS_MAX_FRAGMENT_BYTES: usize = 4096;
const BLOCKING_TLS_MAX_FRAGMENT_BYTES: usize = 1024;
const TRANSPORT_RETRY_DELAYS_MS: [u64; 1] = [200];

pub struct DirectOpenAiStreamProvider {
    model_id: String,
    request_url: String,
    api_key: String,
    max_tokens: Option<u32>,
    temperature: Option<f64>,
    top_p: Option<f64>,
    custom_headers: Vec<(String, String)>,
    client: Client,
}

impl DirectOpenAiStreamProvider {
    pub fn new(config: &AIConfig) -> Result<Self> {
        let client = build_direct_tls_client()?;
        let custom_headers = config
            .custom_headers
            .as_ref()
            .map(|headers| {
                headers
                    .iter()
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(Self {
            model_id: config.model.clone(),
            request_url: config.request_url.clone(),
            api_key: config.api_key.clone(),
            max_tokens: config.max_tokens,
            temperature: config.temperature,
            top_p: config.top_p,
            custom_headers,
            client,
        })
    }

    fn build_request_body(&self, messages: &[Message], tools: &[ToolDefinition]) -> Value {
        let serialized_messages: Vec<Value> = messages.iter().map(serialize_openai_message).collect();
        let mut root = Map::new();
        root.insert("model".to_string(), Value::String(self.model_id.clone()));
        root.insert("stream".to_string(), Value::Bool(true));
        root.insert("messages".to_string(), Value::Array(serialized_messages));

        if let Some(max_tokens) = self.max_tokens {
            root.insert("max_tokens".to_string(), json!(max_tokens));
        }
        if let Some(temperature) = self.temperature {
            root.insert("temperature".to_string(), json!(temperature));
        }
        if let Some(top_p) = self.top_p {
            root.insert("top_p".to_string(), json!(top_p));
        }
        if !tools.is_empty() {
            let serialized_tools: Vec<Value> = tools
                .iter()
                .map(|t| {
                    json!({
                        "type": "function",
                        "function": {
                            "name": t.name,
                            "description": t.description,
                            "parameters": t.parameters,
                        }
                    })
                })
                .collect();
            root.insert("tools".to_string(), Value::Array(serialized_tools));
        }
        Value::Object(root)
    }

    /// Run the same proxy-free transport used for chat against a minimal
    /// prompt. The SDK health check uses AIClient's separate transport, which
    /// is unreliable on HarmonyOS for this provider.
    pub async fn test_connection(&self) -> Result<String> {
        let mut response = self
            .stream(vec![Message::user("Reply with OK.".to_string())], Vec::new())
            .await?;
        let mut text = String::new();
        while let Some(item) = response.stream.next().await {
            let item = item?;
            if let Some(delta) = item.text {
                text.push_str(&delta);
            }
        }
        ensure!(!text.trim().is_empty(), "连接测试收到空回复");
        Ok(text)
    }
}

fn build_rustls_config(max_fragment_bytes: usize, prefer_aes128: bool) -> Result<rustls::ClientConfig> {
    crate::runtime::ensure_rustls_provider();
    let mut provider = rustls::crypto::ring::default_provider();
    if prefer_aes128 {
        use rustls::crypto::ring::cipher_suite::*;
        provider.cipher_suites = vec![
            TLS13_CHACHA20_POLY1305_SHA256,
            TLS13_AES_128_GCM_SHA256,
            TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256,
            TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256,
            TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256,
            TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256,
            TLS13_AES_256_GCM_SHA384,
            TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384,
        ];
    }
    let mut root_store = rustls::RootCertStore::empty();
    root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let mut tls = rustls::ClientConfig::builder_with_provider(Arc::new(provider))
        .with_safe_default_protocol_versions()
        .map_err(|e| anyhow!("rustls protocol versions: {e}"))?
        .with_root_certificates(root_store)
        .with_no_client_auth();
    tls.max_fragment_size = Some(max_fragment_bytes);
    tls.resumption = rustls::client::Resumption::disabled();
    Ok(tls)
}

pub(crate) fn build_direct_tls_client() -> Result<Client> {
    let tls = build_rustls_config(DIRECT_TLS_MAX_FRAGMENT_BYTES, true)?;
    Client::builder()
        .tls_backend_preconfigured(tls)
        .no_proxy()
        .http1_only()
        .pool_max_idle_per_host(0)
        .connect_timeout(Duration::from_secs(30))
        .user_agent("OpenBitFun/1.0")
        .build()
        .map_err(|e| anyhow!("build direct OpenAI client: {e}"))
}

fn serialize_openai_message(msg: &Message) -> Value {
    let mut obj = Map::new();
    obj.insert("role".to_string(), Value::String(msg.role.clone()));

    let has_tool_calls = msg.tool_calls.as_ref().is_some_and(|calls| !calls.is_empty());
    let content_value = match msg.content.as_deref() {
        Some(raw) if msg.role == "user" && raw.trim_start().starts_with('[') => {
            if let Ok(Value::Array(items)) = serde_json::from_str::<Value>(raw) {
                let looks_multimodal = !items.is_empty()
                    && items
                        .iter()
                        .all(|it| it.as_object().and_then(|o| o.get("type")).is_some());
                if looks_multimodal {
                    Value::Array(items)
                } else {
                    Value::String(raw.to_string())
                }
            } else {
                Value::String(raw.to_string())
            }
        }
        Some(raw) => Value::String(raw.to_string()),
        None if has_tool_calls => Value::Null,
        None => Value::String(String::new()),
    };
    obj.insert("content".to_string(), content_value);

    if let Some(ref reasoning) = msg.reasoning_content {
        obj.insert(
            "reasoning_content".to_string(),
            Value::String(reasoning.clone()),
        );
    }

    if let Some(ref tool_calls) = msg.tool_calls {
        if !tool_calls.is_empty() {
            let calls: Vec<Value> = tool_calls
                .iter()
                .map(|tc| {
                    json!({
                        "id": tc.id,
                        "type": "function",
                        "function": {
                            "name": tc.name,
                            "arguments": tc.serialized_arguments(),
                        }
                    })
                })
                .collect();
            obj.insert("tool_calls".to_string(), Value::Array(calls));
        }
    }

    if let Some(ref tool_call_id) = msg.tool_call_id {
        obj.insert(
            "tool_call_id".to_string(),
            Value::String(tool_call_id.clone()),
        );
    }
    if let Some(ref name) = msg.name {
        obj.insert("name".to_string(), Value::String(name.clone()));
    }

    Value::Object(obj)
}

#[derive(Deserialize)]
struct OpenAiSseChunk {
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    choices: Option<Vec<OpenAiChoice>>,
    #[serde(default)]
    usage: Option<OpenAiUsage>,
}

#[derive(Deserialize)]
struct OpenAiChoice {
    #[serde(default)]
    delta: Option<OpenAiDelta>,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct OpenAiDelta {
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    reasoning_content: Option<String>,
    #[serde(default)]
    tool_calls: Option<Vec<OpenAiToolCallDelta>>,
}

#[derive(Deserialize)]
struct OpenAiToolCallDelta {
    #[serde(default)]
    index: Option<usize>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    function: Option<OpenAiFunctionDelta>,
}

#[derive(Deserialize)]
struct OpenAiFunctionDelta {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    arguments: Option<String>,
}

#[derive(Deserialize)]
struct OpenAiUsage {
    #[serde(default)]
    prompt_tokens: Option<u32>,
    #[serde(default)]
    completion_tokens: Option<u32>,
    #[serde(default)]
    total_tokens: Option<u32>,
    #[serde(default)]
    prompt_cache_hit_tokens: Option<u32>,
    #[serde(default)]
    prompt_tokens_details: Option<OpenAiPromptTokensDetails>,
    #[serde(default)]
    completion_tokens_details: Option<OpenAiCompletionTokensDetails>,
}

#[derive(Deserialize)]
struct OpenAiPromptTokensDetails {
    #[serde(default)]
    cached_tokens: Option<u32>,
}

#[derive(Deserialize)]
struct OpenAiCompletionTokensDetails {
    #[serde(default)]
    reasoning_tokens: Option<u32>,
}

fn parse_sse_line(line: &str) -> Result<Option<Vec<UnifiedResponse>>> {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with(':') {
        return Ok(None);
    }
    let Some(data) = trimmed.strip_prefix("data:") else {
        return Ok(None);
    };
    let payload = data.trim();
    if payload.is_empty() {
        return Ok(None);
    }
    if payload == "[DONE]" {
        return Ok(Some(Vec::new()));
    }

    let chunk: OpenAiSseChunk = serde_json::from_str(payload)
        .map_err(|e| anyhow!("invalid OpenAI SSE chunk JSON: {e}"))?;
    let mut out = Vec::new();
    let response_model = chunk.model.filter(|s| !s.is_empty());

    let usage = chunk.usage.map(|u| {
        let prompt = u.prompt_tokens.unwrap_or(0);
        let completion = u.completion_tokens.unwrap_or(0);
        let total = u.total_tokens.unwrap_or(prompt.saturating_add(completion));
        let cached = u
            .prompt_cache_hit_tokens
            .or_else(|| u.prompt_tokens_details.and_then(|d| d.cached_tokens));
        let reasoning = u
            .completion_tokens_details
            .and_then(|d| d.reasoning_tokens);
        UnifiedTokenUsage {
            prompt_token_count: prompt,
            candidates_token_count: completion,
            total_token_count: total,
            reasoning_token_count: reasoning,
            cached_content_token_count: cached,
            cache_creation_token_count: None,
        }
    });

    let choice = chunk.choices.unwrap_or_default().into_iter().next();
    let finish_reason = choice
        .as_ref()
        .and_then(|c| c.finish_reason.clone())
        .filter(|s| !s.is_empty());

    if let Some(delta) = choice.and_then(|c| c.delta) {
        if let Some(reasoning) = delta.reasoning_content.filter(|s| !s.is_empty()) {
            out.push(UnifiedResponse {
                response_model: response_model.clone(),
                reasoning_content: Some(reasoning),
                ..Default::default()
            });
        }
        if let Some(text) = delta.content.filter(|s| !s.is_empty()) {
            out.push(UnifiedResponse {
                response_model: response_model.clone(),
                text: Some(text),
                ..Default::default()
            });
        }
        if let Some(tool_calls) = delta.tool_calls {
            for tc in tool_calls {
                let func_name = tc
                    .function
                    .as_ref()
                    .and_then(|f| f.name.clone())
                    .filter(|s| !s.is_empty());
                let func_args = tc.function.and_then(|f| f.arguments);
                let call_id = tc.id.filter(|s| !s.is_empty());
                if call_id.is_some() || func_name.is_some() || func_args.is_some() {
                    out.push(UnifiedResponse {
                        response_model: response_model.clone(),
                        tool_call: Some(UnifiedToolCall {
                            tool_call_index: tc.index,
                            id: call_id,
                            name: func_name,
                            arguments: func_args,
                            arguments_is_snapshot: false,
                        }),
                        ..Default::default()
                    });
                }
            }
        }
    }

    if finish_reason.is_some() || usage.is_some() {
        out.push(UnifiedResponse {
            response_model,
            finish_reason,
            usage,
            ..Default::default()
        });
    }

    Ok(Some(out))
}

fn process_pending_lines(
    pending_bytes: &mut Vec<u8>,
    tx: &mpsc::UnboundedSender<Result<UnifiedResponse>>,
) -> Result<bool> {
    while let Some(pos) = pending_bytes.iter().position(|&b| b == b'\n') {
        let line_bytes: Vec<u8> = pending_bytes.drain(..=pos).collect();
        let line = String::from_utf8_lossy(&line_bytes);
        if let Some(items) = parse_sse_line(&line)? {
            let done = items.is_empty() && line.contains("[DONE]");
            for item in items {
                if tx.send(Ok(item)).is_err() {
                    return Ok(true);
                }
            }
            if done {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

fn flush_trailing_bytes(
    pending_bytes: &[u8],
    tx: &mpsc::UnboundedSender<Result<UnifiedResponse>>,
) -> Result<()> {
    if !pending_bytes.is_empty() {
        let line = String::from_utf8_lossy(pending_bytes);
        if let Some(items) = parse_sse_line(&line)? {
            for item in items {
                let _ = tx.send(Ok(item));
            }
        }
    }
    Ok(())
}

fn read_http1_sse_stream<R: Read>(
    stream: R,
    tx: &mpsc::UnboundedSender<Result<UnifiedResponse>>,
    on_status_ok: oneshot::Sender<Result<()>>,
) -> Result<()> {
    let mut reader = BufReader::new(stream);
    let mut status_line = String::new();
    let n = reader.read_line(&mut status_line)?;
    if n == 0 {
        let err = anyhow!("OpenAI Direct HTTP/1.1 empty response");
        let _ = on_status_ok.send(Err(anyhow!("{err}")));
        return Err(err);
    }

    let status_code: u16 = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| anyhow!("invalid HTTP status line: {}", status_line.trim()))?;

    let mut chunked = false;
    let mut header_line = String::new();
    loop {
        header_line.clear();
        let read = reader.read_line(&mut header_line)?;
        if read == 0 {
            break;
        }
        let trimmed = header_line.trim();
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            if k.trim().eq_ignore_ascii_case("transfer-encoding")
                && v.to_ascii_lowercase().contains("chunked")
            {
                chunked = true;
            }
        }
    }

    if !(200..300).contains(&status_code) {
        let mut snippet_buf = vec![0u8; 2048];
        let count = reader.read(&mut snippet_buf).unwrap_or(0);
        let snippet: String = String::from_utf8_lossy(&snippet_buf[..count])
            .chars()
            .take(400)
            .collect();
        let err = anyhow!(
            "OpenAI Direct API HTTP {}: {}",
            status_code,
            if snippet.trim().is_empty() {
                status_line.trim()
            } else {
                snippet.trim()
            }
        );
        log::warn!("blocking TLS non-2xx HTTP {}: {}", status_code, snippet.trim());
        let _ = on_status_ok.send(Err(anyhow!("{err}")));
        return Err(err);
    }

    let _ = on_status_ok.send(Ok(()));

    let mut pending_bytes: Vec<u8> = Vec::new();
    if chunked {
        let mut size_line = String::new();
        loop {
            size_line.clear();
            if reader.read_line(&mut size_line)? == 0 {
                break;
            }
            let hex_part = size_line.split(';').next().unwrap_or("").trim();
            if hex_part.is_empty() {
                continue;
            }
            let chunk_size = usize::from_str_radix(hex_part, 16)
                .map_err(|e| anyhow!("invalid HTTP chunk size '{hex_part}': {e}"))?;
            if chunk_size == 0 {
                let mut crlf = [0u8; 2];
                let _ = reader.read(&mut crlf);
                break;
            }
            let mut chunk_buf = vec![0u8; chunk_size];
            reader.read_exact(&mut chunk_buf)?;
            let mut crlf = [0u8; 2];
            let _ = reader.read_exact(&mut crlf);
            pending_bytes.extend_from_slice(&chunk_buf);
            if process_pending_lines(&mut pending_bytes, tx)? {
                return Ok(());
            }
        }
    } else {
        let mut buf = [0u8; 4096];
        loop {
            let count = reader.read(&mut buf)?;
            if count == 0 {
                break;
            }
            pending_bytes.extend_from_slice(&buf[..count]);
            if process_pending_lines(&mut pending_bytes, tx)? {
                return Ok(());
            }
        }
    }

    flush_trailing_bytes(&pending_bytes, tx)?;
    Ok(())
}

fn send_blocking_small_tls_records(
    request_url: &str,
    api_key: &str,
    custom_headers: &[(String, String)],
    body_bytes: &[u8],
    tx: &mpsc::UnboundedSender<Result<UnifiedResponse>>,
    on_status_ok: oneshot::Sender<Result<()>>,
) -> Result<()> {
    let url = reqwest::Url::parse(request_url)?;
    ensure!(url.scheme() == "https", "blocking direct TLS requires https URL");
    let host = url
        .host_str()
        .ok_or_else(|| anyhow!("missing host in request_url"))?
        .to_string();
    let port = url.port_or_known_default().unwrap_or(443);
    let host_header = match url.port() {
        Some(p) => format!("{host}:{p}"),
        None => host.clone(),
    };
    let path_and_query = match url.query() {
        Some(q) => format!("{}?{}", url.path(), q),
        None => url.path().to_string(),
    };

    let tls_config = Arc::new(build_rustls_config(BLOCKING_TLS_MAX_FRAGMENT_BYTES, true)?);
    let server_name = rustls::pki_types::ServerName::try_from(host.clone())
        .map_err(|e| anyhow!("invalid TLS server name '{host}': {e:?}"))?;
    let conn = rustls::ClientConnection::new(tls_config, server_name)
        .map_err(|e| anyhow!("create rustls ClientConnection: {e}"))?;

    let addrs: Vec<_> = (host.as_str(), port).to_socket_addrs()?.collect();
    let addr = addrs
        .into_iter()
        .next()
        .ok_or_else(|| anyhow!("DNS resolved no addresses for {host}:{port}"))?;

    let tcp = TcpStream::connect_timeout(&addr, Duration::from_secs(30))?;
    let _ = tcp.set_read_timeout(Some(Duration::from_secs(90)));
    let _ = tcp.set_write_timeout(Some(Duration::from_secs(30)));
    let _ = tcp.set_nodelay(true);

    let mut tls_stream = rustls::StreamOwned::new(conn, tcp);

    let mut header = format!(
        "POST {path_and_query} HTTP/1.1\r\n\
         Host: {host_header}\r\n\
         User-Agent: OpenBitFun/1.0\r\n\
         Content-Type: application/json\r\n\
         Accept: text/event-stream\r\n\
         Content-Length: {}\r\n\
         Connection: close\r\n",
        body_bytes.len()
    );
    if !api_key.is_empty() {
        header.push_str(&format!("Authorization: Bearer {api_key}\r\n"));
    }
    for (k, v) in custom_headers {
        header.push_str(&format!("{k}: {v}\r\n"));
    }
    header.push_str("\r\n");

    tls_stream.write_all(header.as_bytes())?;
    for chunk in body_bytes.chunks(BLOCKING_TLS_MAX_FRAGMENT_BYTES) {
        tls_stream.write_all(chunk)?;
    }
    tls_stream.flush()?;

    read_http1_sse_stream(tls_stream, tx, on_status_ok)
}

#[async_trait]
impl ModelProvider for DirectOpenAiStreamProvider {
    fn stream_idle_timeout(&self) -> Option<Duration> {
        Some(Duration::from_secs(90))
    }

    fn model_id(&self) -> &str {
        &self.model_id
    }

    async fn stream(&self, messages: Vec<Message>, tools: Vec<ToolDefinition>) -> Result<ModelStream> {
        let body_bytes = Arc::new(serde_json::to_vec(&self.build_request_body(&messages, &tools))?);
        let body_len = body_bytes.len();

        let mut last_err: Option<reqwest::Error> = None;
        let mut response: Option<reqwest::Response> = None;
        let max_attempts = TRANSPORT_RETRY_DELAYS_MS.len() + 1;

        for attempt in 0..max_attempts {
            let mut req = self
                .client
                .post(&self.request_url)
                .header("Content-Type", "application/json")
                .header("Accept", "text/event-stream")
                .header("Connection", "close")
                .body(body_bytes.as_ref().clone());
            if !self.api_key.is_empty() {
                req = req.header("Authorization", format!("Bearer {}", self.api_key));
            }
            for (k, v) in &self.custom_headers {
                req = req.header(k, v);
            }

            match req.send().await {
                Ok(resp) => {
                    response = Some(resp);
                    break;
                }
                Err(err) => {
                    log::warn!(
                        "OpenAI Direct reqwest attempt {}/{} failed (bytes={}, url={}): {:?}",
                        attempt + 1,
                        max_attempts,
                        body_len,
                        self.request_url,
                        err
                    );
                    last_err = Some(err);
                    if let Some(&delay_ms) = TRANSPORT_RETRY_DELAYS_MS.get(attempt) {
                        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                    }
                }
            }
        }

        if let Some(mut resp) = response {
            let status = resp.status();
            if !status.is_success() {
                let err_text = resp.text().await.unwrap_or_default();
                let snippet: String = err_text.chars().take(400).collect();
                log::warn!(
                    "OpenAI Direct HTTP {} (bytes={}): {}",
                    status.as_u16(),
                    body_len,
                    snippet.trim()
                );
                return Err(anyhow!(
                    "OpenAI Direct API HTTP {}: {}",
                    status.as_u16(),
                    if snippet.trim().is_empty() {
                        status.canonical_reason().unwrap_or("request failed")
                    } else {
                        snippet.trim()
                    }
                ));
            }

            let (tx, rx) = mpsc::unbounded_channel::<Result<UnifiedResponse>>();
            let url_owned = self.request_url.clone();
            tokio::spawn(async move {
                let mut pending_bytes: Vec<u8> = Vec::new();
                loop {
                    match resp.chunk().await {
                        Ok(Some(chunk)) => {
                            pending_bytes.extend_from_slice(&chunk);
                            match process_pending_lines(&mut pending_bytes, &tx) {
                                Ok(true) => return,
                                Ok(false) => {}
                                Err(err) => {
                                    log::warn!("OpenAI Direct SSE parse error ({}): {}", url_owned, err);
                                    let _ = tx.send(Err(err));
                                    return;
                                }
                            }
                        }
                        Ok(None) => {
                            if let Err(err) = flush_trailing_bytes(&pending_bytes, &tx) {
                                log::warn!("OpenAI Direct SSE tail parse error ({}): {}", url_owned, err);
                                let _ = tx.send(Err(err));
                            }
                            return;
                        }
                        Err(err) => {
                            log::warn!("OpenAI Direct SSE stream read error ({}): {}", url_owned, err);
                            let _ = tx.send(Err(anyhow!("OpenAI SSE stream read error: {err}")));
                            return;
                        }
                    }
                }
            });

            let stream = stream::unfold(rx, |mut rx| async move {
                rx.recv().await.map(|item| (item, rx))
            });
            return Ok(ModelStream::new(stream));
        }

        // Strategy 2: fallback to blocking std::net::TcpStream + 1 KiB rustls::StreamOwned.
        log::warn!(
            "Falling back to blocking 1 KiB TLS stream for {} (bytes={}, reqwest_err={:?})",
            self.request_url,
            body_len,
            last_err
        );
        let (tx, rx) = mpsc::unbounded_channel::<Result<UnifiedResponse>>();
        let (ready_tx, ready_rx) = oneshot::channel::<Result<()>>();
        let url_owned = self.request_url.clone();
        let api_key_owned = self.api_key.clone();
        let headers_owned = self.custom_headers.clone();
        let body_owned = Arc::clone(&body_bytes);

        tokio::task::spawn_blocking(move || {
            let tx_err = tx.clone();
            if let Err(err) = send_blocking_small_tls_records(
                &url_owned,
                &api_key_owned,
                &headers_owned,
                &body_owned,
                &tx,
                ready_tx,
            ) {
                log::warn!("Blocking 1 KiB TLS stream failed ({}): {}", url_owned, err);
                let _ = tx_err.send(Err(err));
            }
        });

        match ready_rx.await {
            Ok(Ok(())) => {
                let stream = stream::unfold(rx, |mut rx| async move {
                    rx.recv().await.map(|item| (item, rx))
                });
                Ok(ModelStream::new(stream))
            }
            Ok(Err(err)) => Err(err),
            Err(_) => Err(anyhow!("Blocking TLS fallback ended before HTTP status")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use obf_agent_core::types::ToolCall;
    use std::io::Cursor;

    fn sample_ai_config() -> AIConfig {
        serde_json::from_value(json!({
            "name": "test-openai",
            "model": "DeepSeek-V4.1-Flash-1214",
            "base_url": "https://113.46.219.251/v1",
            "request_url": "https://113.46.219.251/v1/chat/completions",
            "api_key": "sk-test",
            "format": "openai",
            "context_window": 131072,
            "inline_think_in_text": false,
            "skip_ssl_verify": false
        }))
        .unwrap()
    }

    #[test]
    fn constructs_direct_tls_client_without_error() {
        let provider = DirectOpenAiStreamProvider::new(&sample_ai_config()).unwrap();
        assert_eq!(provider.model_id(), "DeepSeek-V4.1-Flash-1214");
        assert_eq!(provider.request_url, "https://113.46.219.251/v1/chat/completions");
    }

    #[test]
    fn builds_openai_request_with_tools_and_multimodal_user_content() {
        let provider = DirectOpenAiStreamProvider::new(&sample_ai_config()).unwrap();
        let multimodal = serde_json::json!([
            { "type": "text", "text": "look" },
            { "type": "image_url", "image_url": { "url": "data:image/png;base64,AAA=" } }
        ])
        .to_string();

        let mut assistant = Message::user("ok".into());
        assistant.role = "assistant".into();
        assistant.content = None;
        assistant.tool_calls = Some(vec![ToolCall {
            id: "call_1".into(),
            name: "create_miniapp".into(),
            arguments: json!({ "title": "Water" }),
            raw_arguments: None,
        }]);

        let messages = vec![Message::user(multimodal), assistant];
        let tools = vec![ToolDefinition {
            name: "create_miniapp".into(),
            description: "Create app".into(),
            parameters: json!({ "type": "object" }),
        }];

        let body = provider.build_request_body(&messages, &tools);
        assert_eq!(body["model"], "DeepSeek-V4.1-Flash-1214");
        assert_eq!(body["stream"], true);
        assert!(body["messages"][0]["content"].is_array());
        assert_eq!(body["messages"][0]["content"][1]["type"], "image_url");
        assert_eq!(body["messages"][1]["tool_calls"][0]["function"]["name"], "create_miniapp");
        assert_eq!(body["tools"][0]["type"], "function");
        assert_eq!(body["tools"][0]["function"]["name"], "create_miniapp");
    }

    #[test]
    fn parses_sse_text_reasoning_null_choices_and_tool_call_deltas() {
        let null_choices = parse_sse_line(
            r#"data: {"model":"DeepSeek","choices":null,"usage":{"prompt_tokens":10,"completion_tokens":2}}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(null_choices.len(), 1);
        assert_eq!(null_choices[0].usage.as_ref().unwrap().total_token_count, 12);

        let text_items = parse_sse_line(
            r#"data: {"model":"DeepSeek","choices":[{"delta":{"reasoning_content":"想一下","content":"你好"}}]}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(text_items.len(), 2);
        assert_eq!(text_items[0].reasoning_content.as_deref(), Some("想一下"));
        assert_eq!(text_items[1].text.as_deref(), Some("你好"));

        let tool_items = parse_sse_line(
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"create_miniapp","arguments":"{\"title\":"}}]}}]}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(tool_items.len(), 1);
        let tc = tool_items[0].tool_call.as_ref().unwrap();
        assert_eq!(tc.tool_call_index, Some(0));
        assert_eq!(tc.id.as_deref(), Some("call_1"));
        assert_eq!(tc.name.as_deref(), Some("create_miniapp"));
        assert_eq!(tc.arguments.as_deref(), Some("{\"title\":"));
        assert!(!tc.arguments_is_snapshot);

        let done_items = parse_sse_line("data: [DONE]").unwrap().unwrap();
        assert!(done_items.is_empty());
    }

    #[test]
    fn read_http1_sse_stream_handles_chunked_and_plain_responses() {
        let part1 = "data: {\"choices\":[{\"delta\":{\"content\":\"你好\"}}]}\n\n";
        let part2 = "data: [DONE]\n\n";
        let chunked_raw = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n\
             {:x}\r\n{}\r\n{:x}\r\n{}\r\n0\r\n\r\n",
            part1.len(),
            part1,
            part2.len(),
            part2
        );
        let (tx, mut rx) = mpsc::unbounded_channel();
        let (ready_tx, ready_rx) = oneshot::channel();
        read_http1_sse_stream(Cursor::new(chunked_raw.into_bytes()), &tx, ready_tx).unwrap();
        assert!(ready_rx.blocking_recv().unwrap().is_ok());
        let first = rx.blocking_recv().unwrap().unwrap();
        assert_eq!(first.text.as_deref(), Some("你好"));

        let plain_raw = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n\
                         data: {\"choices\":[{\"delta\":{\"content\":\"世界\"}}]}\n\ndata: [DONE]\n";
        let (tx2, mut rx2) = mpsc::unbounded_channel();
        let (ready_tx2, ready_rx2) = oneshot::channel();
        read_http1_sse_stream(Cursor::new(plain_raw.as_bytes()), &tx2, ready_tx2).unwrap();
        assert!(ready_rx2.blocking_recv().unwrap().is_ok());
        let second = rx2.blocking_recv().unwrap().unwrap();
        assert_eq!(second.text.as_deref(), Some("世界"));
    }
}
