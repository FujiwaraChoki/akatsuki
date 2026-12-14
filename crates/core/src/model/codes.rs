//! Verification codes: finds the one-time code in a sign-in or verification email so the reader can
//! offer a "Copy code" button (like Gmail's). Conservative: a code is only returned when the message
//! reads like a verification email and the code sits next to a word such as "code", "OTP" or "PIN".
//!
//! The TypeScript twin is `packages/mail-model/src/codes.ts`; both run
//! `packages/mail-model/fixtures/verification-codes.json`.

/// Only the start of a body is read: codes sit near the top.
const MAX_BODY_CHARS: usize = 6000;
/// How many words a code may sit from its keyword ("Your code is: 123456" is 2).
const MAX_DISTANCE: usize = 8;

/// At least one of these must appear (lowercased) for the message to count as a verification email.
const INTENT: &[&str] = &[
    "verif",
    "vérif",
    "otp",
    "one-time",
    "one time",
    "passcode",
    "security code",
    "your code",
    "code is",
    "code:",
    "login",
    "log in",
    "log-in",
    "sign in",
    "sign-in",
    "signin",
    "sign up",
    "sign-up",
    "authenticat",
    "2fa",
    "two-factor",
    "two-step",
    "2-step",
    "confirm",
    "bestätig",
    "sicherheit",
    "anmeld",
    "einmal",
    "zugang",
    "connexion",
    "código",
    "codice",
];

/// A word containing one of these is a code keyword ("code:", "Sicherheitscode", "código")…
const KEYWORD_PARTS: &[&str] = &["code", "código", "codigo", "codice", "kod", "kód", "код"];
/// …unless it also contains one of these ("postcode", "promo-code", "Gutscheincode").
const KEYWORD_EXCLUDE: &[&str] = &[
    "promo",
    "coupon",
    "gutschein",
    "rabatt",
    "aktion",
    "discount",
    "voucher",
    "gift",
    "postcode",
    "zipcode",
    "barcode",
    "qrcode",
    "decode",
    "encode",
    "unicode",
    "sourcecode",
];
/// Whole words that are keywords on their own.
const KEYWORD_WORDS: &[&str] = &["otp", "pin", "tan", "passcode"];
/// "promo code", "zip code", "QR code": the word before "code" turns it into something else.
const EXCLUDED_PREV: &[&str] = &[
    "promo",
    "promotional",
    "coupon",
    "discount",
    "gift",
    "voucher",
    "referral",
    "invite",
    "invitation",
    "zip",
    "post",
    "postal",
    "area",
    "country",
    "dial",
    "qr",
    "bar",
    "source",
    "dress",
    "colour",
    "color",
    "tax",
    "error",
    "status",
    "product",
    "tracking",
];

const LEADING: &str = "([{<\"'“‘«*";
const TRAILING: &str = ".,;:!?)]}>\"'”’»*";

/// Tags whose content is never text.
const SKIPPED_TAGS: &[&str] = &["head", "style", "script", "title"];
/// Tags that do not break a word: `<span>2</span><span>8</span>` reads as "28".
const INLINE_TAGS: &[&str] =
    &["a", "b", "strong", "i", "em", "u", "span", "font", "small", "big", "sup", "sub", "mark", "code"];

/// The verification code in a message, as it should be pasted ("282543", "ABC-123"), or `None`.
/// Spaced or dashed digit groups ("282 543", "282-543", "G-282543") come back as bare digits.
/// `text` is preferred; `html` is read only when `text` is missing or blank.
pub fn find_verification_code(subject: Option<&str>, text: Option<&str>, html: Option<&str>) -> Option<String> {
    let body = match (text, html) {
        (Some(t), _) if !t.trim().is_empty() => t.chars().take(MAX_BODY_CHARS).collect(),
        (_, Some(h)) => html_to_text_limited(h, Some(MAX_BODY_CHARS)),
        _ => String::new(),
    };
    let all = format!("{}\n{}", subject.unwrap_or(""), body);
    let lower = all.to_lowercase();
    if !INTENT.iter().any(|w| lower.contains(w)) {
        return None;
    }

    let words: Vec<&str> = all.split(is_space).filter(|w| !w.is_empty()).map(strip_punctuation).collect();
    let lowered: Vec<String> = words.iter().map(|w| w.to_lowercase()).collect();
    let keywords: Vec<usize> =
        (0..words.len()).filter(|&i| is_keyword(&lowered[i], if i > 0 { &lowered[i - 1] } else { "" })).collect();
    if keywords.is_empty() {
        return None;
    }

    let mut best: Option<(String, usize)> = None;
    for i in 0..words.len() {
        let Some((code, end)) = candidate_at(&words, i) else { continue };
        let distance = distance_to(&keywords, i, end);
        if distance > MAX_DISTANCE || (is_year(&code) && distance > 2) {
            continue;
        }
        if best.as_ref().is_none_or(|(_, d)| distance < *d) {
            best = Some((code, distance));
        }
    }
    best.map(|(code, _)| code)
}

/// A code starting at word `i`: a run of short digit groups ("282 543"), or one code-shaped word.
fn candidate_at(words: &[&str], i: usize) -> Option<(String, usize)> {
    let mut j = i;
    let mut digits = String::new();
    while j < words.len() && j - i < 8 && is_digits(words[j]) && words[j].len() <= 4 {
        digits.push_str(words[j]);
        j += 1;
    }
    if j - i >= 2 && (4..=8).contains(&digits.len()) {
        return Some((digits, j - 1));
    }
    code_shape(words[i]).map(|c| (c, i))
}

/// The code a single word stands for, or `None`.
pub fn code_shape(word: &str) -> Option<String> {
    if is_digits(word) {
        return (4..=8).contains(&word.len()).then(|| word.to_owned());
    }
    let parts: Vec<&str> = word.split('-').collect();
    if let [a, b] = parts[..] {
        // "282-543", "1234-5678" (equal halves, so phone numbers like "555-1234" stay out).
        if is_digits(a) && is_digits(b) && a.len() == b.len() && (3..=4).contains(&a.len()) {
            return Some(format!("{a}{b}"));
        }
        // "G-282543" (Google).
        if a.len() == 1 && is_upper_ascii(a) && is_digits(b) && (4..=8).contains(&b.len()) {
            return Some(b.to_owned());
        }
    }
    // Upper-case letters and digits, both present, 5–8 of them, at most one dash: "X7K2QP", "ABC-123".
    if parts.len() > 2 || parts.iter().any(|p| p.chars().count() < 2) {
        return None;
    }
    let chars: String = parts.concat();
    if !(5..=8).contains(&chars.chars().count()) {
        return None;
    }
    let (mut digit, mut letter) = (false, false);
    for c in chars.chars() {
        if c.is_ascii_digit() {
            digit = true;
        } else if c.is_ascii_uppercase() {
            letter = true;
        } else {
            return None;
        }
    }
    (digit && letter).then(|| word.to_owned())
}

fn is_keyword(word: &str, prev: &str) -> bool {
    if KEYWORD_WORDS.contains(&word) {
        return true;
    }
    if !KEYWORD_PARTS.iter().any(|p| word.contains(p)) || KEYWORD_EXCLUDE.iter().any(|p| word.contains(p)) {
        return false;
    }
    !EXCLUDED_PREV.contains(&prev)
}

fn distance_to(keywords: &[usize], start: usize, end: usize) -> usize {
    keywords
        .iter()
        // Zero when the keyword sits inside the code's span (`start <= k <= end`).
        .map(|&k| start.saturating_sub(k).max(k.saturating_sub(end)))
        .min()
        .unwrap_or(usize::MAX)
}

fn is_year(code: &str) -> bool {
    code.len() == 4 && (code.starts_with("19") || code.starts_with("20"))
}

fn is_digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

fn is_upper_ascii(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_uppercase())
}

/// JavaScript's `\s`: Unicode white space plus the byte-order mark.
fn is_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{feff}'
}

fn strip_punctuation(word: &str) -> &str {
    word.trim_start_matches(|c| LEADING.contains(c)).trim_end_matches(|c| TRAILING.contains(c))
}

/// Sanitized HTML to text, just enough for finding codes: no layout, entities decoded, cells kept apart.
pub fn html_to_text(html: &str) -> String {
    html_to_text_limited(html, None)
}

fn html_to_text_limited(html: &str, max_chars: Option<usize>) -> String {
    let cap = max_chars.map_or(html.len(), |m| html.len().min(m));
    let mut out = String::with_capacity(cap);
    let mut chars_out = 0usize;
    let bytes = html.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if max_chars.is_some_and(|m| chars_out >= m) {
            break;
        }
        let rest = &html[i..];
        if rest.starts_with("<!--") {
            i = html[i + 4..].find("-->").map_or(bytes.len(), |e| i + 4 + e + 3);
            continue;
        }
        if bytes[i] == b'<' {
            let Some(close) = html[i + 1..].find('>').map(|e| i + 1 + e) else { break };
            let after_lt = &html[i + 1..close];
            let closing = after_lt.starts_with('/');
            let name = tag_name(after_lt);
            i = close + 1;
            if !closing && SKIPPED_TAGS.iter().any(|t| name.eq_ignore_ascii_case(t)) {
                let Some(end) = find_closing_tag(&html[i..], name).map(|e| i + e) else { break };
                i = html[end..].find('>').map_or(bytes.len(), |e| end + e + 1);
                continue;
            }
            if !INLINE_TAGS.iter().any(|t| name.eq_ignore_ascii_case(t)) {
                out.push(' ');
                chars_out += 1;
            }
            continue;
        }
        if bytes[i] == b'&'
            && let Some(semi) = html[i + 1..].find(';').map(|e| i + 1 + e)
            && semi - i <= 10
            && let Some(decoded) = decode_entity(&html[i + 1..semi])
        {
            out.push(decoded);
            chars_out += 1;
            i = semi + 1;
            continue;
        }
        let c = rest.chars().next().expect("non-empty");
        out.push(c);
        chars_out += 1;
        i += c.len_utf8();
    }
    out
}

fn tag_name(after_lt: &str) -> &str {
    let s = after_lt.strip_prefix('/').unwrap_or(after_lt);
    let end = s.bytes().position(|b| !(b.is_ascii_alphabetic() || b.is_ascii_digit())).unwrap_or(s.len());
    &s[..end]
}

fn find_closing_tag(haystack: &str, name: &str) -> Option<usize> {
    let bytes = haystack.as_bytes();
    let mut pos = 0;
    while let Some(rel) = haystack[pos..].find('<') {
        let idx = pos + rel;
        let start = idx + 2;
        if bytes.get(idx + 1) == Some(&b'/')
            && let Some(cand) = bytes.get(start..start + name.len())
            && cand.eq_ignore_ascii_case(name.as_bytes())
        {
            return Some(idx);
        }
        pos = idx + 1;
    }
    None
}

fn decode_entity(name: &str) -> Option<char> {
    match name {
        "nbsp" => return Some(' '),
        "amp" => return Some('&'),
        "lt" => return Some('<'),
        "gt" => return Some('>'),
        "quot" => return Some('"'),
        "apos" => return Some('\''),
        _ => {}
    }
    let num = name.strip_prefix('#')?;
    let cp = if let Some(hex) = num.strip_prefix(['x', 'X']) {
        if hex.is_empty() || hex.len() > 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        u32::from_str_radix(hex, 16).ok()?
    } else {
        if num.is_empty() || num.len() > 7 || !is_digits(num) {
            return None;
        }
        num.parse::<u32>().ok()?
    };
    if cp == 0xa0 {
        return Some(' ');
    }
    char::from_u32(cp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_shapes() {
        assert_eq!(code_shape("282543").as_deref(), Some("282543"));
        assert_eq!(code_shape("282-543").as_deref(), Some("282543"));
        assert_eq!(code_shape("G-282543").as_deref(), Some("282543"));
        assert_eq!(code_shape("X7K2QP").as_deref(), Some("X7K2QP"));
        for w in ["123", "123456789", "555-1234", "ABCDEF", "abc123", "A-B-C-1", "$1299", "12:30"] {
            assert_eq!(code_shape(w), None, "{w}");
        }
    }

    #[test]
    fn html_to_text_basics() {
        let t = html_to_text(
            "<HEAD><TITLE>x</TITLE></HEAD><Style>a{}</sTyle><td>1</td><td>2</td><!-- c --><b>A</b>&amp;&#66;&#x43;&nbsp;İ<i>z</i>",
        );
        assert_eq!(t.split_whitespace().collect::<Vec<_>>().join(" "), "1 2 A&BC İz");
    }
}
