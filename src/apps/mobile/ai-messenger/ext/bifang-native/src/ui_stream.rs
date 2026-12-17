//! Extracts only complete, top-level GenUI blocks from a streamed tool call.
//! Partial JSON is never rendered or exposed as text.
use serde_json::{json, Value};

fn skip_ws(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

fn string_end(bytes: &[u8], start: usize) -> Option<usize> {
    if bytes.get(start) != Some(&b'"') {
        return None;
    }
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i = i.checked_add(2)?,
            b'"' => return Some(i + 1),
            _ => i += 1,
        }
    }
    None
}

fn value_end(bytes: &[u8], start: usize) -> Option<usize> {
    match *bytes.get(start)? {
        b'"' => string_end(bytes, start),
        b'{' | b'[' => {
            let mut stack = vec![bytes[start]];
            let mut i = start + 1;
            while i < bytes.len() {
                match bytes[i] {
                    b'"' => i = string_end(bytes, i)?,
                    b'{' | b'[' => {
                        stack.push(bytes[i]);
                        i += 1;
                    }
                    b'}' | b']' => {
                        let opening = stack.pop()?;
                        if (opening == b'{' && bytes[i] != b'}')
                            || (opening == b'[' && bytes[i] != b']')
                        {
                            return None;
                        }
                        i += 1;
                        if stack.is_empty() {
                            return Some(i);
                        }
                    }
                    _ => i += 1,
                }
            }
            None
        }
        _ => {
            let mut i = start;
            while i < bytes.len() && !matches!(bytes[i], b',' | b'}' | b']') {
                i += 1;
            }
            (i > start).then_some(i)
        }
    }
}

fn top_level_fields(source: &str) -> Option<Vec<(String, usize, usize)>> {
    let b = source.as_bytes();
    let mut i = skip_ws(b, 0);
    if b.get(i) != Some(&b'{') {
        return None;
    }
    i += 1;
    let mut fields = Vec::new();
    loop {
        i = skip_ws(b, i);
        if b.get(i) == Some(&b'}') {
            break;
        }
        let key_end = string_end(b, i)?;
        let key: String = serde_json::from_str(&source[i..key_end]).ok()?;
        i = skip_ws(b, key_end);
        if b.get(i) != Some(&b':') {
            return None;
        }
        let start = skip_ws(b, i + 1);
        let end = match value_end(b, start) {
            Some(end) => end,
            None if key == "blocks" && b.get(start) == Some(&b'[') => b.len(),
            None => break,
        };
        let incomplete_blocks = key == "blocks" && end == b.len() && value_end(b, start).is_none();
        fields.push((key, start, end));
        if incomplete_blocks {
            break;
        }
        i = skip_ws(b, end);
        if b.get(i) == Some(&b',') {
            i += 1;
            continue;
        }
        if b.get(i) == Some(&b'}') {
            break;
        }
        return None;
    }
    Some(fields)
}

fn complete_array_values(source: &str, start: usize, end: usize) -> Vec<Value> {
    let b = source.as_bytes();
    let mut out = Vec::new();
    let mut i = skip_ws(b, start + 1);
    while i < end && b.get(i) != Some(&b']') {
        let Some(next) = value_end(b, i) else {
            break;
        };
        if next > end {
            break;
        }
        if let Ok(value) = serde_json::from_str(&source[i..next]) {
            out.push(value);
        }
        i = skip_ws(b, next);
        if b.get(i) == Some(&b',') {
            i = skip_ws(b, i + 1);
        } else {
            break;
        }
    }
    out
}

/// Returns a valid GenUI v1 payload once the streamed call has a title and at least one
/// fully closed block. Each later completed block produces a larger snapshot.
pub fn preview_payload(arguments: &str) -> Option<String> {
    if arguments.len() > 32 * 1024 {
        return None;
    }
    let fields = top_level_fields(arguments)?;
    let field = |name: &str| {
        fields
            .iter()
            .find(|(key, _, _)| key == name)
            .map(|(_, start, end)| (*start, *end))
    };
    let (ts, te) = field("title")?;
    let title: String = serde_json::from_str(&arguments[ts..te]).ok()?;
    let (bs, be) = field("blocks")?;
    if arguments.as_bytes().get(bs) != Some(&b'[') {
        return None;
    }
    let blocks = complete_array_values(arguments, bs, be);
    if blocks.is_empty() {
        return None;
    }
    let fallback = field("fallback_text")
        .and_then(|(s, e)| serde_json::from_str::<String>(&arguments[s..e]).ok())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| title.clone());
    serde_json::to_string(&json!({
        "schemaVersion": 1, "minRendererVersion": 1, "title": title,
        "fallbackText": fallback, "blocks": blocks
    }))
    .ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn emits_only_closed_blocks_and_handles_escaped_text() {
        let a = r#"{"title":"Trip","fallback_text":"Plan","blocks":[{"type":"callout","tone":"accent","text":"hello \\\"there\\\""}, {"type":"metric_row","items":[{"label":"Nights","value":"3"}"#;
        let first = preview_payload(a).unwrap();
        let parsed: Value = serde_json::from_str(&first).unwrap();
        assert_eq!(parsed["blocks"].as_array().unwrap().len(), 1);
        assert_eq!(parsed["blocks"][0]["text"], "hello \\\"there\\\"");
        let full = format!("{a}]}}");
        let second: Value = serde_json::from_str(&preview_payload(&full).unwrap()).unwrap();
        assert_eq!(second["blocks"].as_array().unwrap().len(), 2);
    }
    #[test]
    fn ignores_partial_and_oversized_arguments() {
        assert!(preview_payload(r#"{"title":"x","blocks":[{"type":"callout""#).is_none());
        assert!(preview_payload(&" ".repeat(32 * 1024 + 1)).is_none());
    }
}
