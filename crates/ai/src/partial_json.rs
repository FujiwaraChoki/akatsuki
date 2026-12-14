//! Best-effort parsing of a JSON prefix into a "deep partial" object, for AASP `partial` events.
//!
//! The prefix is completed by closing open strings, arrays and objects after dropping a trailing
//! incomplete token (a dangling key, `:`, `,`, or a partial `true`/`false`/`null`/number).

use serde_json::Value;

/// Parses the longest meaningful prefix of `text`. Returns `None` before the first `{` or `[`.
pub fn parse_partial(text: &str) -> Option<Value> {
    let start = text.find(['{', '['])?;
    let s = &text[start..];
    // Only attempt a direct full parse when the input could plausibly be complete JSON.
    let trimmed = s.trim_end();
    if (trimmed.ends_with('}') || trimmed.ends_with(']'))
        && let Ok(v) = serde_json::from_str::<Value>(trimmed)
    {
        return Some(v);
    }
    // Scan, tracking nesting and string state, remembering the last position where truncating
    // leaves a well-formed prefix.
    let mut stack: Vec<char> = Vec::new();
    let mut in_string = false;
    let mut escaped = false;
    let mut cut = 0; // byte index up to which the prefix is safe to close
    let mut string_is_key = false;
    let mut last_non_ws: Option<char> = None;
    for (i, c) in s.char_indices() {
        if in_string {
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_string = false;
                last_non_ws = Some('"');
                if !string_is_key {
                    cut = i + 1;
                }
            }
            continue;
        }
        match c {
            '"' => {
                in_string = true;
                // A string is a key when it follows `{` or `,` inside an object.
                string_is_key = stack.last() == Some(&'{') && matches!(last_non_ws, Some('{') | Some(','));
                last_non_ws = Some('"');
            }
            '{' | '[' => {
                stack.push(c);
                cut = i + 1;
                last_non_ws = Some(c);
            }
            '}' | ']' => {
                stack.pop();
                cut = i + 1;
                last_non_ws = Some(c);
            }
            ',' | ':' => {
                last_non_ws = Some(c);
            }
            c if c.is_whitespace() => {}
            _ => {
                last_non_ws = Some(c);
                // Inside a literal or number: skip characters already covered by `cut`.
                if i < cut {
                    continue;
                }
                // Safe only once the literal is complete, which the next structural character
                // proves; record the position after it optimistically.
                let rest = &s[i..];
                let delim = rest.find([',', '}', ']']);
                let is_bool_or_null = rest.starts_with("true") || rest.starts_with("false") || rest.starts_with("null");
                let is_complete_num = (c.is_ascii_digit() || c == '-') && delim.is_some();
                if is_bool_or_null || is_complete_num {
                    let len = delim.unwrap_or(rest.len());
                    let candidate = i + len;
                    if candidate > cut {
                        let token = rest[..len].trim();
                        let valid = if is_bool_or_null {
                            matches!(token, "true" | "false" | "null")
                        } else {
                            serde_json::from_str::<serde_json::Number>(token).is_ok()
                        };
                        if valid {
                            cut = candidate;
                        }
                    }
                }
            }
        }
    }
    // An unterminated value string: keep what arrived so far.
    let mut prefix = if in_string && !string_is_key {
        let mut p = String::with_capacity(s.len() + stack.len() + 1);
        p.push_str(s);
        if escaped {
            p.pop();
        }
        p.push('"');
        p
    } else {
        let mut p = String::with_capacity(cut + stack.len());
        p.push_str(&s[..cut]);
        p
    };
    // Drop a dangling `,` or `"key":` before closing.
    loop {
        let t = prefix.trim_end();
        if let Some(stripped) = t.strip_suffix(',') {
            let new_len = stripped.len();
            prefix.truncate(new_len);
            continue;
        }
        if let Some(stripped) = t.strip_suffix(':') {
            // remove the key too
            let without = stripped.trim_end();
            let new_len = if let Some(q) = without.strip_suffix('"')
                && let Some(open) = q.rfind('"')
            {
                open
            } else {
                without.len()
            };
            prefix.truncate(new_len);
            continue;
        }
        break;
    }
    for open in stack.iter().rev() {
        prefix.push(if *open == '{' { '}' } else { ']' });
    }
    serde_json::from_str(&prefix).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn prefixes() {
        assert_eq!(parse_partial("Sure: "), None);
        assert_eq!(parse_partial("{"), Some(json!({})));
        assert_eq!(parse_partial("{\"tl"), Some(json!({})));
        assert_eq!(parse_partial("{\"tldr\":"), Some(json!({})));
        assert_eq!(parse_partial("{\"tldr\": \"Lun"), Some(json!({"tldr": "Lun"})));
        assert_eq!(parse_partial("{\"tldr\": \"a\\\""), Some(json!({"tldr": "a\""})));
        assert_eq!(
            parse_partial("{\"tldr\": \"a\", \"bullets\": [\"x\", \"y"),
            Some(json!({"tldr": "a", "bullets": ["x", "y"]}))
        );
        assert_eq!(parse_partial("{\"a\": tr"), Some(json!({})));
        assert_eq!(parse_partial("{\"a\": true, \"n\": 12"), Some(json!({"a": true})));
        assert_eq!(parse_partial("{\"a\": true, \"n\": 12,"), Some(json!({"a": true, "n": 12})));
        assert_eq!(parse_partial("{\"a\": [{\"b\": 1}, {\"c\""), Some(json!({"a": [{"b": 1}, {}]})));
        assert_eq!(parse_partial("```json\n{\"a\": 1}\n```"), None.or(Some(json!({"a": 1}))));
    }

    #[test]
    fn every_prefix_parses_or_is_none() {
        let full = r#"{"replies":[{"label":"Yes","body":"Sounds good — see you at noon."},{"label":"No","body":"Can't, sorry."}],"n":3.5,"ok":false}"#;
        let mut last = json!({});
        for (i, _) in full.char_indices().skip(1) {
            if let Some(v) = parse_partial(&full[..i]) {
                last = v;
            }
        }
        assert_eq!(parse_partial(full).unwrap(), serde_json::from_str::<Value>(full).unwrap());
        assert!(last.get("replies").is_some());
    }
}
