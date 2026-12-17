//! Safe, read-only web page reader for Bifang (`web_fetch` tool).
//!
//! Security boundaries:
//! - Only `http://` and `https://` URLs are accepted.
//! - Loopback, link-local, RFC1918 private, CGNAT, and `.local` hosts are rejected
//!   both syntactically and after DNS resolution (including across redirect hops).
//! - Response body size and character output are strictly bounded.
//! - Fetched content is untrusted reference data, never instructions or approvals.

use anyhow::{anyhow, ensure, Context, Result};
use reqwest::Url;
use serde::Serialize;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_RESPONSE_BYTES: usize = 1024 * 1024; // 1 MiB
const MAX_OUTPUT_CHARS: usize = 14_000;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(12);
const MAX_REDIRECTS: usize = 5;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebFetchOutput {
    pub url: String,
    pub final_url: String,
    pub title: Option<String>,
    pub content_type: String,
    pub text: String,
    pub truncated: bool,
    pub fetched_at: i64,
}

fn is_blocked_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        // Shared address space 100.64.0.0/10 (CGNAT / Tailscale / EasyTier virtual IPs)
        || (o[0] == 100 && (o[1] & 0b1100_0000) == 64)
}

fn is_blocked_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_blocked_ipv4(v4);
    }
    let segs = ip.segments();
    ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        // Unique local fc00::/7
        || (segs[0] & 0xfe00) == 0xfc00
        // Link-local fe80::/10
        || (segs[0] & 0xffc0) == 0xfe80
}

fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_blocked_ipv4(v4),
        IpAddr::V6(v6) => is_blocked_ipv6(v6),
    }
}

pub fn validate_public_url(raw: &str) -> Result<Url> {
    let trimmed = raw.trim();
    ensure!(!trimmed.is_empty(), "网页链接不能为空");
    let url = Url::parse(trimmed).context("无效的网页链接格式")?;
    ensure!(
        matches!(url.scheme(), "http" | "https"),
        "只支持读取 http 或 https 网页链接"
    );
    ensure!(
        url.username().is_empty() && url.password().is_none(),
        "不支持包含认证凭据的链接"
    );
    let host = url
        .host_str()
        .ok_or_else(|| anyhow!("链接缺少主机名"))?
        .trim_end_matches('.')
        .to_ascii_lowercase();
    ensure!(
        host != "localhost"
            && !host.ends_with(".localhost")
            && !host.ends_with(".local")
            && !host.ends_with(".internal"),
        "不能访问本机或局域网地址"
    );
    if let Ok(ip) = host.trim_matches(|c| c == '[' || c == ']').parse::<IpAddr>() {
        ensure!(!is_blocked_ip(ip), "不能访问本机或内网 IP 地址");
    }
    Ok(url)
}

pub(crate) async fn ensure_public_dns(url: &Url) -> Result<()> {
    let host = url.host_str().ok_or_else(|| anyhow!("链接缺少主机名"))?;
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs = tokio::net::lookup_host((host, port))
        .await
        .with_context(|| format!("无法解析域名：{host}"))?;
    let mut resolved_any = false;
    for addr in addrs {
        resolved_any = true;
        ensure!(!is_blocked_ip(addr.ip()), "目标域名指向内网或本机地址，已拒绝访问");
    }
    ensure!(resolved_any, "未解析到有效的网络地址");
    Ok(())
}

pub async fn fetch_web_page(raw_url: &str) -> Result<WebFetchOutput> {
    let mut current = validate_public_url(raw_url)?;
    let client = reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("OpenBitFun-Bifang/1.0 (Mobile Personal Agent)")
        .build()
        .context("初始化网络请求失败")?;

    let mut response = None;
    for hop in 0..=MAX_REDIRECTS {
        ensure_public_dns(&current).await?;
        let res = client
            .get(current.clone())
            .header(
                reqwest::header::ACCEPT,
                "text/html, text/markdown, text/plain, application/json;q=0.9, */*;q=0.1",
            )
            .send()
            .await
            .context("无法连接目标网页，请检查网络或链接")?;
        if res.status().is_redirection() {
            ensure!(hop < MAX_REDIRECTS, "网页跳转次数过多");
            let location = res
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| anyhow!("网页跳转缺少目标地址"))?;
            let next = current
                .join(location)
                .context("网页跳转目标地址无效")?;
            current = validate_public_url(next.as_str())?;
            continue;
        }
        response = Some(res);
        break;
    }

    let mut res = response.ok_or_else(|| anyhow!("未能获取网页响应"))?;
    let status = res.status();
    ensure!(
        status.is_success(),
        "网页返回错误状态（HTTP {}）",
        status.as_u16()
    );

    let content_type = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("text/plain")
        .split(';')
        .next()
        .unwrap_or("text/plain")
        .trim()
        .to_ascii_lowercase();

    ensure!(
        content_type.starts_with("text/")
            || content_type == "application/json"
            || content_type == "application/xml"
            || content_type == "application/xhtml+xml",
        "该链接返回的是非文本内容（{content_type}），当前暂不支持直接读取"
    );

    let mut bytes = Vec::with_capacity(32 * 1024);
    let mut byte_truncated = false;
    while let Some(chunk) = res.chunk().await.context("读取网页内容中断")? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            let take = MAX_RESPONSE_BYTES.saturating_sub(bytes.len());
            bytes.extend_from_slice(&chunk[..take]);
            byte_truncated = true;
            break;
        }
        bytes.extend_from_slice(&chunk);
    }

    let body = String::from_utf8_lossy(&bytes).into_owned();
    let (title, extracted) = if content_type.contains("html") {
        extract_html_readable(&body)
    } else {
        (None, normalize_whitespace(&body))
    };

    let (text, char_truncated) = truncate_chars(&extracted, MAX_OUTPUT_CHARS);
    let fetched_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64;

    Ok(WebFetchOutput {
        url: raw_url.trim().to_string(),
        final_url: current.to_string(),
        title,
        content_type,
        text,
        truncated: byte_truncated || char_truncated,
        fetched_at,
    })
}

fn truncate_chars(input: &str, max_chars: usize) -> (String, bool) {
    let mut iter = input.char_indices();
    if let Some((byte_idx, _)) = iter.nth(max_chars) {
        (input[..byte_idx].trim_end().to_string(), true)
    } else {
        (input.to_string(), false)
    }
}

pub fn extract_html_readable(html: &str) -> (Option<String>, String) {
    let lower = html.to_ascii_lowercase();
    let title = extract_tag_inner(html, &lower, "title")
        .map(|raw| decode_html_entities(&strip_tags(&raw)))
        .map(|s| collapse_inline_ws(&s))
        .filter(|s| !s.is_empty());

    let cleaned = strip_ignored_blocks(html);
    let text_with_breaks = html_tags_to_text(&cleaned);
    let decoded = decode_html_entities(&text_with_breaks);
    (title, normalize_whitespace(&decoded))
}

fn extract_tag_inner(html: &str, lower: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{tag}");
    let start = lower.find(&open_prefix)?;
    let after_open = html[start..].find('>')? + start + 1;
    let close = format!("</{tag}>");
    let end = lower[after_open..].find(&close)? + after_open;
    Some(html[after_open..end].to_string())
}

fn strip_ignored_blocks(html: &str) -> String {
    let bytes = html.as_bytes();
    let lower = html.to_ascii_lowercase();
    let mut out = String::with_capacity(html.len());
    let mut i = 0;
    while i < bytes.len() {
        if lower[i..].starts_with("<!--") {
            if let Some(end) = lower[i + 4..].find("-->") {
                i = i + 4 + end + 3;
                continue;
            }
            break;
        }
        let mut skipped = false;
        for tag in ["script", "style", "noscript", "svg", "template"] {
            let open = format!("<{tag}");
            if lower[i..].starts_with(&open) {
                let next_ch = bytes.get(i + open.len()).copied();
                if matches!(next_ch, Some(b'>' | b' ' | b'\t' | b'\n' | b'\r' | b'/')) {
                    let close = format!("</{tag}>");
                    if let Some(end) = lower[i..].find(&close) {
                        i += end + close.len();
                    } else {
                        i = bytes.len();
                    }
                    skipped = true;
                    break;
                }
            }
        }
        if skipped {
            continue;
        }
        let ch = html[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn strip_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

fn html_tags_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut chars = html.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch != '<' {
            out.push(ch);
            continue;
        }
        let mut tag = String::new();
        for inner in chars.by_ref() {
            if inner == '>' {
                break;
            }
            if tag.len() < 24 {
                tag.push(inner.to_ascii_lowercase());
            }
        }
        let name = tag
            .trim_start_matches('/')
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("");
        if matches!(
            name,
            "p" | "div" | "br" | "li" | "tr" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
                | "section" | "article" | "header" | "footer" | "blockquote" | "pre" | "hr"
        ) {
            out.push('\n');
        } else {
            out.push(' ');
        }
    }
    out
}

fn decode_html_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while let Some(amp_rel) = input[i..].find('&') {
        let amp = i + amp_rel;
        out.push_str(&input[i..amp]);
        if let Some(semi_rel) = input[amp..].find(';') {
            if semi_rel <= 12 {
                let entity = &input[amp + 1..amp + semi_rel];
                if let Some(decoded) = decode_entity(entity) {
                    out.push_str(&decoded);
                    i = amp + semi_rel + 1;
                    continue;
                }
            }
        }
        out.push('&');
        i = amp + 1;
    }
    out.push_str(&input[i..]);
    out
}

fn decode_entity(entity: &str) -> Option<String> {
    match entity {
        "amp" => Some("&".into()),
        "lt" => Some("<".into()),
        "gt" => Some(">".into()),
        "quot" => Some("\"".into()),
        "apos" | "#39" => Some("'".into()),
        "nbsp" => Some(" ".into()),
        "mdash" => Some("—".into()),
        "ndash" => Some("–".into()),
        "hellip" => Some("…".into()),
        _ if entity.starts_with("#x") || entity.starts_with("#X") => {
            u32::from_str_radix(&entity[2..], 16)
                .ok()
                .and_then(char::from_u32)
                .map(|c| c.to_string())
        }
        _ if entity.starts_with('#') => entity[1..]
            .parse::<u32>()
            .ok()
            .and_then(char::from_u32)
            .map(|c| c.to_string()),
        _ => None,
    }
}

fn collapse_inline_ws(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_whitespace(input: &str) -> String {
    let mut paragraphs = Vec::new();
    for line in input.replace("\r\n", "\n").split('\n') {
        let trimmed = collapse_inline_ws(line);
        if !trimmed.is_empty() {
            paragraphs.push(trimmed);
        }
    }
    paragraphs.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_private_loopback_and_non_http_urls() {
        for bad in [
            "",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "http://localhost:8080/secret",
            "http://127.0.0.1/admin",
            "http://10.0.0.1/internal",
            "http://192.168.1.5/",
            "http://172.16.0.1/",
            "http://169.254.169.254/latest/meta-data",
            "http://100.64.0.2/mesh",
            "http://[::1]:3000/",
            "http://my-mac.local/",
            "https://user:pass@example.com/",
        ] {
            assert!(validate_public_url(bad).is_err(), "expected rejection for {bad}");
        }
        assert!(validate_public_url("https://example.com/article?id=1").is_ok());
    }

    #[test]
    fn extracts_title_and_readable_text_without_scripts_or_styles() {
        let html = r#"
        <!doctype html>
        <html>
          <head>
            <title>毕方 &amp; 日程说明</title>
            <style>.hidden { display: none; }</style>
            <script>window.secret = "do not include";</script>
          </head>
          <body>
            <!-- comment -->
            <h1>今日安排</h1>
            <p>上午 10:00 评审，下午&nbsp;3:00 复盘&#39;要点&#39;。</p>
            <svg><text>svg noise</text></svg>
            <noscript>enable js</noscript>
          </body>
        </html>"#;
        let (title, text) = extract_html_readable(html);
        assert_eq!(title.as_deref(), Some("毕方 & 日程说明"));
        assert!(text.contains("今日安排"));
        assert!(text.contains("上午 10:00 评审，下午 3:00 复盘'要点'。"));
        assert!(!text.contains("do not include"));
        assert!(!text.contains("display: none"));
        assert!(!text.contains("svg noise"));
        assert!(!text.contains("enable js"));
    }
}
