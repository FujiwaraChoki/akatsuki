//! A minimal incremental Server-Sent Events parser for provider streams.

/// One SSE event.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SseEvent {
    /// `event:` field, if any.
    pub event: Option<String>,
    /// `data:` lines joined with `\n`.
    pub data: String,
}

#[derive(Debug, Default)]
struct SseState {
    event: Option<String>,
    data: Vec<String>,
}

impl SseState {
    fn line(&mut self, line: &str) -> Option<SseEvent> {
        if line.is_empty() {
            return self.dispatch();
        }
        if line.starts_with(':') {
            return None;
        }
        let (field, value) = match line.split_once(':') {
            Some((f, v)) => (f, v.strip_prefix(' ').unwrap_or(v)),
            None => (line, ""),
        };
        match field {
            "event" => self.event = Some(value.to_owned()),
            "data" => self.data.push(value.to_owned()),
            _ => {}
        }
        None
    }

    fn dispatch(&mut self) -> Option<SseEvent> {
        if self.data.is_empty() {
            self.event = None;
            return None;
        }
        Some(SseEvent { event: self.event.take(), data: std::mem::take(&mut self.data).join("\n") })
    }
}

/// Feed bytes in any chunking; complete events come out.
#[derive(Debug, Default)]
pub struct SseParser {
    buf: Vec<u8>,
    pos: usize,
    state: SseState,
}

impl SseParser {
    /// A new parser.
    pub fn new() -> Self {
        Self::default()
    }

    /// Feeds a chunk.
    pub fn feed(&mut self, chunk: &[u8]) -> Vec<SseEvent> {
        if self.pos == self.buf.len() && self.pos > 0 {
            self.buf.clear();
            self.pos = 0;
        }
        self.buf.extend_from_slice(chunk);
        let mut out = Vec::new();
        while let Some(rel) = self.buf[self.pos..].iter().position(|b| *b == b'\n' || *b == b'\r') {
            let line_start = self.pos;
            let line_end = self.pos + rel;
            if self.buf[line_end] == b'\r' && line_end + 1 == self.buf.len() {
                break; // maybe the first half of \r\n
            }
            let t = self.buf[line_end];
            self.pos = line_end + 1;
            if t == b'\r' && self.buf.get(self.pos) == Some(&b'\n') {
                self.pos += 1;
            }
            let line = String::from_utf8_lossy(&self.buf[line_start..line_end]);
            if let Some(e) = self.state.line(&line) {
                out.push(e);
            }
        }
        if self.pos == self.buf.len() {
            self.buf.clear();
            self.pos = 0;
        } else if self.pos >= 4096 && self.pos * 2 >= self.buf.len() {
            self.buf.drain(..self.pos);
            self.pos = 0;
        }
        out
    }

    /// Flushes a final unterminated event.
    pub fn finish(&mut self) -> Option<SseEvent> {
        if self.pos < self.buf.len() {
            let start = self.pos;
            self.pos = self.buf.len();
            let res = {
                let rest = String::from_utf8_lossy(&self.buf[start..]);
                self.state.line(&rest)
            };
            self.buf.clear();
            self.pos = 0;
            if let Some(e) = res {
                return Some(e);
            }
        }
        self.state.dispatch()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn byte_at_a_time() {
        let input = b"event: a\r\ndata: 1\r\n\r\n: ping\ndata: {\"x\":\ndata: 2}\n\ndata: tail";
        let mut p = SseParser::new();
        let mut out = Vec::new();
        for b in input {
            out.extend(p.feed(std::slice::from_ref(b)));
        }
        out.extend(p.finish());
        assert_eq!(
            out,
            vec![
                SseEvent { event: Some("a".into()), data: "1".into() },
                SseEvent { event: None, data: "{\"x\":\n2}".into() },
                SseEvent { event: None, data: "tail".into() },
            ]
        );
    }
}
