//! Markdown for the composer (D-141): the plain-text part of a message is what the user typed, the
//! HTML part is this rendering of it. TypeScript twin: `packages/mail-model/src/markdown.ts`; both run
//! `packages/mail-model/fixtures/markdown.json` and must agree byte for byte. The subset and its rules
//! are documented at the top of the TypeScript file.

fn is_space(c: Option<char>) -> bool {
    matches!(c, Some(' ' | '\t' | '\n' | '\u{a0}'))
}

fn is_word(c: Option<char>) -> bool {
    c.is_some_and(char::is_alphanumeric)
}

fn esc_into(c: char, out: &mut String) {
    match c {
        '&' => out.push_str("&amp;"),
        '<' => out.push_str("&lt;"),
        '>' => out.push_str("&gt;"),
        '"' => out.push_str("&quot;"),
        '\'' => out.push_str("&#39;"),
        _ => out.push(c),
    }
}

fn esc(s: &[char]) -> String {
    let mut out = String::with_capacity(s.len());
    for &c in s {
        esc_into(c, &mut out);
    }
    out
}

fn at(s: &[char], i: usize) -> Option<char> {
    s.get(i).copied()
}

/// The char before `i` (`None` at the start).
fn before(s: &[char], i: usize) -> Option<char> {
    i.checked_sub(1).and_then(|j| at(s, j))
}

fn starts_at(s: &[char], i: usize, m: &str) -> bool {
    m.chars().enumerate().all(|(k, c)| at(s, i + k) == Some(c))
}

fn starts_at_lower(s: &[char], i: usize, m: &str) -> bool {
    m.chars().enumerate().all(|(k, c)| at(s, i + k).map(|x| x.to_ascii_lowercase()) == Some(c))
}

fn find(s: &[char], from: usize, c: char) -> Option<usize> {
    s.get(from..)?.iter().position(|&x| x == c).map(|p| p + from)
}

const DELIMS: [(&str, &str); 5] = [("**", "strong"), ("__", "strong"), ("~~", "del"), ("*", "em"), ("_", "em")];

enum CloseResult {
    Found(usize),
    /// Opener preconditions failed before scanning; a later opener may still close.
    OpenerRejected,
    /// Scanned to the end of `s` without finding a valid closer.
    NotFoundAfterScan,
}

/// Where the closing delimiter `m` for an opener at `i` is.
fn closing(s: &[char], i: usize, m: &str) -> CloseResult {
    let n = m.len();
    let Some(first) = m.chars().next() else { return CloseResult::OpenerRejected };
    let under = first == '_';
    if at(s, i + n).is_none() || is_space(at(s, i + n)) {
        return CloseResult::OpenerRejected;
    }
    if under && is_word(before(s, i)) {
        return CloseResult::OpenerRejected;
    }
    let mut j = i + n;
    while j + n <= s.len() {
        // A literal delimiter inside an escape or a code span cannot close the surrounding emphasis.
        if s[j] == '\\' && at(s, j + 1).is_some_and(|c| c.is_ascii_punctuation()) {
            j += 2;
            continue;
        }
        if s[j] == '`'
            && let Some(end) = find(s, j + 1, '`')
            && end > j + 1
        {
            j = end + 1;
            continue;
        }
        let ok = j > i + n
            && starts_at(s, j, m)
            && !is_space(before(s, j))
            && !(n == 1 && (at(s, j + 1) == Some(first) || before(s, j) == Some(first)))
            && !(under && is_word(at(s, j + n)));
        if ok {
            return CloseResult::Found(j);
        }
        j += 1;
    }
    CloseResult::NotFoundAfterScan
}

/// End (exclusive) of a bare URL starting at `i`.
fn url_end(s: &[char], i: usize) -> usize {
    let mut j = i;
    let mut balance = 0;
    while j < s.len() && !is_space(at(s, j)) && !matches!(s[j], '<' | '>') {
        match s[j] {
            '(' => balance += 1,
            ')' => balance -= 1,
            _ => {}
        }
        j += 1;
    }
    loop {
        match s[j - 1] {
            '.' | ',' | ';' | ':' | '!' | '?' | '\'' | '"' => j -= 1,
            ')' if balance < 0 => {
                j -= 1;
                balance += 1;
            }
            _ => break,
        }
    }
    j
}

const LINK_SCHEMES: [&str; 3] = ["http://", "https://", "mailto:"];

/// `links` is false inside link text, so links never nest.
fn inline_chars(s: &[char], links: bool, out: &mut String) {
    let mut i = 0;
    // Fail-fast flags for delimiters/brackets already proven absent through the end of `s`,
    // preventing O(N²) rescanning on long runs of unmatched markers.
    let mut no_close = [false; 5];
    let mut no_backtick = false;
    let mut no_rbracket = false;
    let mut no_rparen = false;
    'scan: while i < s.len() {
        let c = s[i];
        if c == '\\' && at(s, i + 1).is_some_and(|n| n.is_ascii_punctuation()) {
            esc_into(s[i + 1], out);
            i += 2;
            continue;
        }
        if c == '`' && !no_backtick {
            match find(s, i + 1, '`') {
                Some(j) if j > i + 1 => {
                    out.push_str("<code>");
                    out.push_str(&esc(&s[i + 1..j]));
                    out.push_str("</code>");
                    i = j + 1;
                    continue;
                }
                None => no_backtick = true,
                _ => {}
            }
        }
        if links && c == '[' && !no_rbracket && !no_rparen {
            match find(s, i + 1, ']') {
                Some(k) if k > i + 1 && at(s, k + 1) == Some('(') => {
                    let mut m = k + 2;
                    let mut depth = 0;
                    let mut saw_rparen = false;
                    while m < s.len() && !is_space(at(s, m)) {
                        match s[m] {
                            '(' => depth += 1,
                            ')' if depth == 0 => {
                                saw_rparen = true;
                                break;
                            }
                            ')' => {
                                saw_rparen = true;
                                depth -= 1;
                            }
                            _ => {}
                        }
                        m += 1;
                    }
                    if m == s.len() && !saw_rparen {
                        no_rparen = true;
                    }
                    let url_len = m - (k + 2);
                    if at(s, m) == Some(')')
                        && LINK_SCHEMES.iter().any(|p| starts_at_lower(s, k + 2, p) && url_len > p.len())
                    {
                        out.push_str("<a href=\"");
                        out.push_str(&esc(&s[k + 2..m]));
                        out.push_str("\">");
                        inline_chars(&s[i + 1..k], false, out);
                        out.push_str("</a>");
                        i = m + 1;
                        // Consuming a link URL can consume a backtick/escape, so reset delim cache.
                        no_close = [false; 5];
                        continue;
                    }
                }
                None => no_rbracket = true,
                _ => {}
            }
        }
        if links
            && (c == 'h' || c == 'H')
            && !is_word(before(s, i))
            && (starts_at_lower(s, i, "https://") || starts_at_lower(s, i, "http://"))
        {
            let scheme = if starts_at_lower(s, i, "https://") { 8 } else { 7 };
            let j = url_end(s, i);
            if j > i + scheme {
                let url = esc(&s[i..j]);
                out.push_str("<a href=\"");
                out.push_str(&url);
                out.push_str("\">");
                out.push_str(&url);
                out.push_str("</a>");
                i = j;
                no_close = [false; 5];
                continue;
            }
        }
        if matches!(c, '*' | '_' | '~') {
            for (idx, &(m, tag)) in DELIMS.iter().enumerate() {
                if !starts_at(s, i, m) {
                    continue;
                }
                let n = m.len();
                if no_close[idx] {
                    out.push_str(m);
                    i += n;
                    continue 'scan;
                }
                match closing(s, i, m) {
                    CloseResult::Found(j) => {
                        out.push('<');
                        out.push_str(tag);
                        out.push('>');
                        inline_chars(&s[i + n..j], links, out);
                        out.push_str("</");
                        out.push_str(tag);
                        out.push('>');
                        i = j + n;
                    }
                    CloseResult::OpenerRejected => {
                        // An unmatched run is literal as a whole, so `**` never opens as two `*`.
                        out.push_str(m);
                        i += n;
                    }
                    CloseResult::NotFoundAfterScan => {
                        no_close[idx] = true;
                        out.push_str(m);
                        i += n;
                    }
                }
                continue 'scan;
            }
        }
        esc_into(c, out);
        i += 1;
    }
}

/// One line of markdown inline syntax → HTML.
pub fn markdown_inline(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::with_capacity(line.len());
    inline_chars(&chars, true, &mut out);
    out
}

fn trim_spaces(s: &str) -> &str {
    s.trim_matches([' ', '\t'])
}

fn is_blank(l: &str) -> bool {
    trim_spaces(l).is_empty()
}

fn is_fence(l: &str) -> bool {
    l.starts_with("```")
}

fn heading(l: &str) -> Option<(usize, &str)> {
    let level = l.chars().take_while(|&c| c == '#').count();
    if !(1..=3).contains(&level) {
        return None;
    }
    let rest = l[level..].strip_prefix(' ')?;
    let text = trim_spaces(rest);
    (!text.is_empty()).then_some((level, text))
}

fn bullet(l: &str) -> Option<&str> {
    let mut cs = l.chars();
    matches!(cs.next(), Some('-' | '*' | '+')).then_some(())?;
    l[1..].strip_prefix(' ')
}

/// `(number, text)` of a numbered item.
fn numbered(l: &str) -> Option<(&str, &str)> {
    let digits = l.bytes().take_while(u8::is_ascii_digit).count();
    if !(1..=9).contains(&digits) {
        return None;
    }
    let rest = l[digits..].strip_prefix(['.', ')'])?.strip_prefix(' ')?;
    Some((&l[..digits], rest))
}

/// The text of a list item of the given kind.
fn list_item(l: &str, numbered_list: bool) -> Option<&str> {
    if numbered_list { numbered(l).map(|(_, t)| t) } else { bullet(l) }
}

/// Lines that end a paragraph (a numbered item only when it is `1.`).
fn starts_block(l: &str) -> bool {
    is_fence(l)
        || l.starts_with('>')
        || heading(l).is_some()
        || bullet(l).is_some()
        || numbered(l).is_some_and(|(n, _)| n == "1")
}

// Leave extra quote markers as text so pasted mail cannot exhaust the call stack.
const MAX_QUOTE_DEPTH: usize = 32;

fn blocks(lines: &[&str], depth: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        if is_blank(line) {
            i += 1;
            continue;
        }
        if is_fence(line) {
            let mut body: Vec<&str> = Vec::new();
            i += 1;
            while i < lines.len() && trim_spaces(lines[i]) != "```" {
                body.push(lines[i]);
                i += 1;
            }
            i += 1;
            let chars: Vec<char> = body.join("\n").chars().collect();
            out.push(format!("<pre><code>{}</code></pre>", esc(&chars)));
            continue;
        }
        if depth < MAX_QUOTE_DEPTH && line.starts_with('>') {
            let mut inner: Vec<&str> = Vec::new();
            while i < lines.len() && lines[i].starts_with('>') {
                let l = &lines[i][1..];
                inner.push(l.strip_prefix(' ').unwrap_or(l));
                i += 1;
            }
            out.push(format!("<blockquote>{}</blockquote>", blocks(&inner, depth + 1).join("\n")));
            continue;
        }
        if let Some((level, text)) = heading(line) {
            out.push(format!("<h{level}>{}</h{level}>", markdown_inline(text)));
            i += 1;
            continue;
        }
        let first_number = numbered(line).map(|(n, _)| n);
        if first_number.is_some() || bullet(line).is_some() {
            let is_numbered = first_number.is_some();
            let mut items: Vec<Vec<&str>> = Vec::new();
            while i < lines.len() {
                let l = lines[i];
                if let Some(t) = list_item(l, is_numbered) {
                    items.push(vec![t]);
                } else if (l.starts_with("  ") || l.starts_with('\t')) && !is_blank(l) {
                    if let Some(last) = items.last_mut() {
                        last.push(trim_spaces(l));
                    }
                } else {
                    break;
                }
                i += 1;
            }
            let li: String = items
                .iter()
                .map(|parts| {
                    format!("<li>{}</li>", parts.iter().map(|p| markdown_inline(p)).collect::<Vec<_>>().join("<br>"))
                })
                .collect();
            match first_number {
                Some(n) => {
                    let start: u32 = n.parse().unwrap_or(1);
                    if start == 1 {
                        out.push(format!("<ol>{li}</ol>"));
                    } else {
                        out.push(format!("<ol start=\"{start}\">{li}</ol>"));
                    }
                }
                None => out.push(format!("<ul>{li}</ul>")),
            }
            continue;
        }
        let mut para = vec![line];
        i += 1;
        while i < lines.len() && !is_blank(lines[i]) && !starts_block(lines[i]) {
            para.push(lines[i]);
            i += 1;
        }
        out.push(format!("<p>{}</p>", para.iter().map(|l| markdown_inline(l)).collect::<Vec<_>>().join("<br>")));
    }
    out
}

/// The composer's text → the HTML part of the message.
pub fn markdown_to_html(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalized.split('\n').collect();
    blocks(&lines, 0).join("\n")
}

#[test]
fn deep_quotes_preserve_excess_markers_as_text() {
    let html = markdown_to_html(&format!("{} hello", ">".repeat(15_000)));
    assert_eq!(html.matches("<blockquote>").count(), MAX_QUOTE_DEPTH);
    assert_eq!(html.matches("&gt;").count(), 15_000 - MAX_QUOTE_DEPTH);
    assert!(html.contains(" hello</p>"));
}
