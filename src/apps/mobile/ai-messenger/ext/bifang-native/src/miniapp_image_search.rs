//! Host-owned SSRF-safe image search proxy for sandboxed OpenUI MiniApps.
//!
//! Sandboxed WebViews run with `connect-src 'none'` and cannot reach the public
//! internet directly. When a live MiniApp uses `SearchImage`, this proxy runs
//! bounded queries via domestic/public image JSON APIs, validates every image URL
//! through `crate::web::validate_public_url` + `ensure_public_dns` before
//! fetching bytes, and returns inline `data:<mime>;base64,...` URIs so the app
//! stays completely isolated.

use base64::Engine as _;
use serde_json::Value;
use std::time::Duration;

const IMAGE_KEYS: &[&str] = &[
    "thumb",
    "thumburl",
    "thumbURL",
    "middleURL",
    "src",
    "img",
    "url",
    "objURL",
    "hoverURL",
];
const MAX_RESULTS: usize = 4;
const MAX_COLLECTED: usize = 8;
const MAX_PHOTO_BYTES: usize = 384 * 1024;
const SEARCH_TIMEOUT: Duration = Duration::from_secs(5);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(5);
const USER_AGENT: &str = "OpenBitFun/1.0 (MiniApp Host Proxy)";

pub fn normalize_query(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    if (2..=200).contains(&count) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub fn is_acceptable_image_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    (lower.starts_with("https://") || lower.starts_with("http://"))
        && url.len() <= 2048
        && !lower.contains(".svg")
        && !lower.contains("logo")
        && !lower.contains("icon")
}

/// Depth-first extraction of up to `MAX_COLLECTED` deduplicated candidate URLs.
pub fn collect_image_urls(value: &Value, out: &mut Vec<String>) {
    if out.len() >= MAX_COLLECTED {
        return;
    }
    match value {
        Value::Array(items) => {
            for item in items {
                collect_image_urls(item, out);
                if out.len() >= MAX_COLLECTED {
                    break;
                }
            }
        }
        Value::Object(map) => {
            for key in IMAGE_KEYS {
                if let Some(Value::String(raw)) = map.get(*key) {
                    let candidate = raw.trim();
                    if is_acceptable_image_url(candidate)
                        && !out.iter().any(|existing| existing == candidate)
                    {
                        out.push(candidate.to_string());
                        break;
                    }
                }
            }
            for child in map.values() {
                if out.len() >= MAX_COLLECTED {
                    break;
                }
                if child.is_object() || child.is_array() {
                    collect_image_urls(child, out);
                }
            }
        }
        _ => {}
    }
}

async fn fetch_json_urls(client: &reqwest::Client, url: &str) -> Vec<String> {
    let Ok(validated) = crate::web::validate_public_url(url) else {
        return Vec::new();
    };
    if crate::web::ensure_public_dns(&validated).await.is_err() {
        return Vec::new();
    }
    let Ok(res) = client
        .get(validated)
        .timeout(SEARCH_TIMEOUT)
        .header(reqwest::header::ACCEPT, "application/json, */*;q=0.1")
        .send()
        .await
    else {
        return Vec::new();
    };
    if !res.status().is_success() {
        return Vec::new();
    }
    let Ok(value) = res.json::<Value>().await else {
        return Vec::new();
    };
    let mut out = Vec::new();
    collect_image_urls(&value, &mut out);
    out
}

async fn download_inline_image(client: &reqwest::Client, raw_url: &str) -> Option<String> {
    let mut current = crate::web::validate_public_url(raw_url).ok()?;
    let mut response = None;
    for hop in 0..=2 {
        crate::web::ensure_public_dns(&current).await.ok()?;
        let res = client
            .get(current.clone())
            .timeout(DOWNLOAD_TIMEOUT)
            .header(reqwest::header::ACCEPT, "image/*,*/*;q=0.1")
            .send()
            .await
            .ok()?;
        if res.status().is_redirection() {
            if hop >= 2 {
                return None;
            }
            let location = res
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())?;
            let next = current.join(location).ok()?;
            current = crate::web::validate_public_url(next.as_str()).ok()?;
            continue;
        }
        response = Some(res);
        break;
    }

    let mut res = response?;
    if !res.status().is_success() {
        return None;
    }
    let content_type = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !content_type.starts_with("image/") || content_type.contains("svg") {
        return None;
    }

    let mut bytes = Vec::with_capacity(24 * 1024);
    while let Some(chunk) = res.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_PHOTO_BYTES {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() {
        return None;
    }

    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Some(format!("data:{content_type};base64,{b64}"))
}

pub async fn search_and_inline_images(raw_query: &str) -> Vec<String> {
    let Some(query) = normalize_query(raw_query) else {
        return Vec::new();
    };
    let Ok(client) = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(USER_AGENT)
        .build()
    else {
        return Vec::new();
    };

    let encoded = urlencoding::encode(&query);
    let so_url = format!("https://image.so.com/j?q={encoded}&src=srp&sn=0&pn=8");
    let baidu_url = format!(
        "https://image.baidu.com/search/acjson?tn=resultjson_com&ipn=rj&word={encoded}&rn=8"
    );

    let (so_urls, baidu_urls) =
        tokio::join!(fetch_json_urls(&client, &so_url), fetch_json_urls(&client, &baidu_url));

    let mut candidates = Vec::new();
    for url in so_urls.into_iter().chain(baidu_urls) {
        if !candidates.iter().any(|existing| existing == &url) {
            candidates.push(url);
        }
        if candidates.len() >= MAX_COLLECTED {
            break;
        }
    }

    if candidates.is_empty() {
        let wiki_url = format!("https://en.wikipedia.org/api/rest_v1/page/summary/{encoded}");
        let commons_url = format!(
            "https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url&iiurlwidth=640&format=json&gsrsearch={encoded}"
        );
        let (wiki_urls, commons_urls) = tokio::join!(
            fetch_json_urls(&client, &wiki_url),
            fetch_json_urls(&client, &commons_url)
        );
        for url in wiki_urls.into_iter().chain(commons_urls) {
            if !candidates.iter().any(|existing| existing == &url) {
                candidates.push(url);
            }
            if candidates.len() >= MAX_COLLECTED {
                break;
            }
        }
    }

    if candidates.is_empty() {
        return Vec::new();
    }

    let mut handles = Vec::new();
    for candidate in candidates.into_iter().take(6) {
        let client_ref = client.clone();
        handles.push(tokio::spawn(async move {
            download_inline_image(&client_ref, &candidate).await
        }));
    }

    let mut inlined = Vec::new();
    for handle in handles {
        if let Ok(Some(uri)) = handle.await {
            inlined.push(uri);
            if inlined.len() >= MAX_RESULTS {
                break;
            }
        }
    }
    inlined
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalize_query_enforces_bounds() {
        assert_eq!(normalize_query(""), None);
        assert_eq!(normalize_query("a"), None);
        assert_eq!(normalize_query("  latte art  "), Some("latte art".into()));
        assert_eq!(normalize_query(&"x".repeat(201)), None);
    }

    #[test]
    fn collect_image_urls_filters_unsafe_or_icon_assets() {
        let payload = json!({
            "list": [
                { "thumb": "https://cdn.example.com/a.jpg", "url": "https://cdn.example.com/ignored-second.jpg" },
                { "thumb": "https://cdn.example.com/logo.png" },
                { "thumb": "https://cdn.example.com/b.svg" },
                { "src": "javascript:alert(1)" },
                { "middleURL": "https://cdn.example.com/a.jpg" },
                { "img": "https://cdn.example.com/c.webp" }
            ]
        });
        let mut out = Vec::new();
        collect_image_urls(&payload, &mut out);
        assert_eq!(
            out,
            vec![
                "https://cdn.example.com/a.jpg",
                "https://cdn.example.com/c.webp"
            ]
        );
    }
}
