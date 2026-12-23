//! A single, unprivileged OpenBitFun SDK turn. The host owns all external writes.
use anyhow::{Result, bail, ensure};
use obf_agent_runtime::{AgentBuilder, CancellationToken, TurnEvent, TurnOutcome};
use serde_json::{Value, json};
use std::io::{self, Read};
use std::time::Duration;
use url::Url;

use obf_agent_providers::AIClient;
use obf_agent_runtime::{ModelMessage, ModelProvider, ModelStream, ToolDefinition};
use std::sync::atomic::{AtomicBool, Ordering};

// No external tools and exactly one model request per user-visible attempt.
// Reject unsolicited tool calls, retries and requests to continue partial output.
struct ReviewModel {
    client: AIClient,
    sent: AtomicBool,
}

#[async_trait::async_trait]
impl ModelProvider for ReviewModel {
    fn model_id(&self) -> &str {
        self.client.model_id()
    }

    async fn stream(
        &self,
        messages: Vec<ModelMessage>,
        _: Vec<ToolDefinition>,
    ) -> Result<ModelStream> {
        ensure!(
            !self.sent.swap(true, Ordering::Relaxed),
            "single request only"
        );
        self.client.stream(messages, Vec::new()).await
    }
}

async fn draft() -> Result<String> {
    let mut bytes = Vec::new();
    io::stdin().take(512_001).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= 512_000);
    let request: Value = serde_json::from_slice(&bytes)?;
    let instructions = request["instructions"]
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("instructions"))?;
    ensure!(request["data"].is_object());
    let url = Url::parse(&std::env::var("REVIEW_URL")?)?;
    ensure!(
        url.scheme() == "https" || (url.scheme() == "http" && url.host_str() == Some("127.0.0.1"))
    );
    ensure!(url.username().is_empty() && url.password().is_none());
    let model = std::env::var("REVIEW_MODEL")?;
    let key = std::env::var("REVIEW_API_KEY")?;
    ensure!(!key.trim().is_empty() && !model.trim().is_empty());
    let config = serde_json::from_value(json!({
        "name": "bifang-review", "model": model, "api_key": key,
        "format": "openai", "base_url": url.as_str().trim_end_matches("/chat/completions"),
        "request_url": url.as_str(), "context_window": 65536,
        "inline_think_in_text": false, "skip_ssl_verify": false
    }))?;

    // Never open the service directory as the SDK workspace. Even the built-in
    // Read tool must not run on instructions supplied by an issue or a patch.
    let workspace = tempfile::tempdir()?;
    let state = tempfile::tempdir()?;
    let agent = AgentBuilder::from_provider(ReviewModel {
        client: AIClient::new(config),
        sent: AtomicBool::new(false),
    })
    .instructions(instructions)
    .open(workspace.path(), state.path())?;
    let session = agent.create_session("review").await?;
    let mut turn = session
        .start_turn(request["data"].to_string(), CancellationToken::new())
        .await;
    while let Some(event) = turn.next_event().await {
        if matches!(
            event,
            TurnEvent::ToolCallDetected { .. }
                | TurnEvent::PermissionRequested(_)
                | TurnEvent::Lagged { .. }
        ) {
            turn.cancel();
            bail!("tools disabled");
        }
    }
    match turn.wait().await.outcome {
        TurnOutcome::Completed(text) if !text.trim().is_empty() && text.len() <= 48_000 => Ok(text),
        _ => bail!("incomplete review"),
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> std::process::ExitCode {
    match tokio::time::timeout(Duration::from_secs(90), draft()).await {
        Ok(Ok(text)) => {
            println!("{}", text.trim());
            std::process::ExitCode::SUCCESS
        }
        _ => {
            // Provider errors can contain request bodies and secrets.
            eprintln!("OpenBitFun SDK review failed");
            std::process::ExitCode::FAILURE
        }
    }
}
