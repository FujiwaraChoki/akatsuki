//! A minimal DNS TXT client for BIMI lookups (D-140): one UDP question to the resolvers in
//! `/etc/resolv.conf`, a random query id and source port, and a strict reply check (id, flags, the question
//! echoed). Only the answer section's TXT records are read; a truncated reply counts as "no record" (BIMI
//! records are short). The worker has no DNS library; this keeps the dependency tree as it is.

use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use async_trait::async_trait;

/// Per-resolver timeout.
pub const DNS_TIMEOUT: Duration = Duration::from_secs(2);
/// Resolvers tried at most.
pub const MAX_RESOLVERS: usize = 2;
const TYPE_TXT: u16 = 16;
const CLASS_IN: u16 = 1;

/// TXT lookups (the production resolver, or a stub in tests).
#[async_trait]
pub trait TxtResolver: Send + Sync {
    /// The TXT records at `name` (each record's strings joined), empty when there are none.
    async fn txt(&self, name: &str) -> Result<Vec<String>, DnsError>;
}

/// Why a lookup failed (never contains the name).
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum DnsError {
    /// No resolver configured or reachable, or no usable answer in time.
    #[error("dns unavailable")]
    Unavailable,
    /// The name is not a valid DNS name.
    #[error("bad name")]
    BadName,
}

/// Encodes a TXT question.
pub fn build_query(id: u16, name: &str) -> Result<Vec<u8>, DnsError> {
    let mut q = Vec::with_capacity(name.len() + 18);
    q.extend_from_slice(&id.to_be_bytes());
    q.extend_from_slice(&[0x01, 0x00]); // RD
    q.extend_from_slice(&[0, 1, 0, 0, 0, 0, 0, 0]); // QDCOUNT 1
    let name = name.trim_end_matches('.');
    if name.is_empty() || name.len() > 253 {
        return Err(DnsError::BadName);
    }
    for label in name.split('.') {
        if label.is_empty()
            || label.len() > 63
            || !label.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err(DnsError::BadName);
        }
        q.push(label.len() as u8);
        q.extend_from_slice(label.as_bytes());
    }
    q.push(0);
    q.extend_from_slice(&TYPE_TXT.to_be_bytes());
    q.extend_from_slice(&CLASS_IN.to_be_bytes());
    Ok(q)
}

/// Skips a (possibly compressed) name; returns the offset after it.
fn skip_name(msg: &[u8], mut at: usize) -> Option<usize> {
    for _ in 0..128 {
        let len = *msg.get(at)?;
        match len {
            0 => return Some(at + 1),
            l if l & 0xc0 == 0xc0 => {
                msg.get(at + 1)?;
                return Some(at + 2);
            }
            l if l & 0xc0 == 0 => at += 1 + usize::from(l),
            _ => return None,
        }
    }
    None
}

fn u16_at(msg: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*msg.get(at)?, *msg.get(at + 1)?]))
}

/// Parses a reply to `query`: `Ok(records)` for NOERROR/NXDOMAIN, `Err` for anything unexpected.
pub fn parse_reply(query: &[u8], reply: &[u8]) -> Result<Vec<String>, DnsError> {
    let bad = DnsError::Unavailable;
    if reply.len() < 12 || query.len() < 12 || reply[..2] != query[..2] {
        return Err(bad);
    }
    let flags = u16_at(reply, 2).ok_or(bad)?;
    let is_reply = flags & 0x8000 != 0;
    let truncated = flags & 0x0200 != 0;
    let rcode = flags & 0x000f;
    if !is_reply || truncated {
        return Err(bad);
    }
    // The question must be echoed byte for byte (case-insensitively for the name).
    if u16_at(reply, 4) != Some(1) {
        return Err(bad);
    }
    let q_end = query.len();
    if reply.len() < q_end || !reply[12..q_end].eq_ignore_ascii_case(&query[12..q_end]) {
        return Err(bad);
    }
    match rcode {
        0 => {}
        3 => return Ok(vec![]), // NXDOMAIN
        _ => return Err(bad),
    }
    let answers = u16_at(reply, 6).ok_or(bad)?;
    let mut at = q_end;
    let mut out = Vec::new();
    for _ in 0..answers.min(32) {
        at = skip_name(reply, at).ok_or(bad)?;
        let rtype = u16_at(reply, at).ok_or(bad)?;
        let class = u16_at(reply, at + 2).ok_or(bad)?;
        let rdlen = usize::from(u16_at(reply, at + 8).ok_or(bad)?);
        let start = at + 10;
        let end = start + rdlen;
        let rdata = reply.get(start..end).ok_or(bad)?;
        if rtype == TYPE_TXT && class == CLASS_IN {
            let mut s = Vec::new();
            let mut i = 0;
            while i < rdata.len() {
                let l = usize::from(rdata[i]);
                s.extend_from_slice(rdata.get(i + 1..i + 1 + l).ok_or(bad)?);
                i += 1 + l;
            }
            out.push(String::from_utf8_lossy(&s).into_owned());
        }
        at = end;
    }
    Ok(out)
}

/// `nameserver` lines of a resolv.conf.
pub fn nameservers(resolv_conf: &str) -> Vec<SocketAddr> {
    resolv_conf
        .lines()
        .filter_map(|l| l.trim().strip_prefix("nameserver"))
        .filter_map(|rest| rest.split_whitespace().next())
        .filter_map(|ip| ip.split('%').next()?.parse::<IpAddr>().ok())
        .map(|ip| SocketAddr::new(ip, 53))
        .take(MAX_RESOLVERS)
        .collect()
}

/// The system's resolvers over UDP.
#[derive(Debug, Clone)]
pub struct SystemTxtResolver {
    servers: Vec<SocketAddr>,
}

impl SystemTxtResolver {
    /// The resolvers of `/etc/resolv.conf` (none when it cannot be read: lookups then fail).
    pub fn from_system() -> Self {
        let conf = std::fs::read_to_string("/etc/resolv.conf").unwrap_or_default();
        Self { servers: nameservers(&conf) }
    }

    /// Fixed resolvers (tests).
    pub fn with_servers(servers: Vec<SocketAddr>) -> Self {
        Self { servers }
    }
}

#[async_trait]
impl TxtResolver for SystemTxtResolver {
    async fn txt(&self, name: &str) -> Result<Vec<String>, DnsError> {
        let id = u16::from_be_bytes(crate::crypto::random_bytes::<2>().map_err(|_| DnsError::Unavailable)?);
        let query = build_query(id, name)?;
        for server in &self.servers {
            let bind: SocketAddr = if server.is_ipv4() { ([0, 0, 0, 0], 0).into() } else { ([0u16; 8], 0).into() };
            let Ok(sock) = tokio::net::UdpSocket::bind(bind).await else { continue };
            if sock.connect(server).await.is_err() || sock.send(&query).await.is_err() {
                continue;
            }
            let mut buf = vec![0u8; 4096];
            let exchange = async {
                // Ignore stray datagrams until one parses as the reply to this query.
                loop {
                    let n = sock.recv(&mut buf).await.map_err(|_| DnsError::Unavailable)?;
                    if let Ok(records) = parse_reply(&query, &buf[..n]) {
                        return Ok::<_, DnsError>(records);
                    }
                }
            };
            if let Ok(Ok(records)) = tokio::time::timeout(DNS_TIMEOUT, exchange).await {
                return Ok(records);
            }
        }
        Err(DnsError::Unavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(query: &[u8], rcode: u8, answers: &[(&[u8], u16, &[&str])]) -> Vec<u8> {
        let mut r = query.to_vec();
        r[2] = 0x81;
        r[3] = 0x80 | rcode;
        r[6..8].copy_from_slice(&(answers.len() as u16).to_be_bytes());
        for (name, rtype, strings) in answers {
            r.extend_from_slice(name);
            r.extend_from_slice(&rtype.to_be_bytes());
            r.extend_from_slice(&CLASS_IN.to_be_bytes());
            r.extend_from_slice(&300u32.to_be_bytes());
            let mut rdata = Vec::new();
            for s in *strings {
                rdata.push(s.len() as u8);
                rdata.extend_from_slice(s.as_bytes());
            }
            r.extend_from_slice(&(rdata.len() as u16).to_be_bytes());
            r.extend_from_slice(&rdata);
        }
        r
    }

    #[test]
    fn builds_and_parses_txt() {
        let q = build_query(0xbeef, "default._bimi.example.org").unwrap();
        assert_eq!(&q[..2], &[0xbe, 0xef]);
        assert_eq!(q[12], 7);
        assert_eq!(&q[13..20], b"default");
        // A compressed owner name (pointer to the question), a CNAME, and a TXT split in two strings.
        let r = reply(
            &q,
            0,
            &[(&[0xc0, 0x0c], 5, &["x"]), (&[0xc0, 0x0c], TYPE_TXT, &["v=BIMI1; l=https://example.org/", "logo.svg"])],
        );
        assert_eq!(parse_reply(&q, &r).unwrap(), vec!["v=BIMI1; l=https://example.org/logo.svg".to_owned()]);
        assert_eq!(parse_reply(&q, &reply(&q, 3, &[])).unwrap(), Vec::<String>::new());
        // Wrong id, SERVFAIL, truncation, a different question: all refused.
        let mut wrong = r.clone();
        wrong[0] ^= 1;
        assert!(parse_reply(&q, &wrong).is_err());
        assert!(parse_reply(&q, &reply(&q, 2, &[])).is_err());
        let mut tc = r.clone();
        tc[2] |= 0x02;
        assert!(parse_reply(&q, &tc).is_err());
        let other = build_query(0xbeef, "default._bimi.evil.org").unwrap();
        assert!(parse_reply(&q, &reply(&other, 0, &[])).is_err());
        // Garbage and truncated records never panic.
        assert!(parse_reply(&q, &r[..r.len() - 3]).is_err());
        assert!(parse_reply(&q, &[0u8; 5]).is_err());
        assert_eq!(build_query(1, "bad name.org"), Err(DnsError::BadName));
        assert_eq!(build_query(1, &format!("{}.org", "a".repeat(64))), Err(DnsError::BadName));
    }

    #[test]
    fn reads_nameservers() {
        let conf = "# generated\nnameserver 127.0.0.11\nnameserver fe80::1%eth0\nsearch lan\nnameserver 9.9.9.9\n";
        let s = nameservers(conf);
        assert_eq!(s.len(), 2);
        assert_eq!(s[0], "127.0.0.11:53".parse().unwrap());
        assert!(s[1].ip().is_ipv6());
    }

    #[tokio::test]
    async fn queries_a_udp_resolver() {
        let server = tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let addr = server.local_addr().unwrap();
        tokio::spawn(async move {
            let mut buf = [0u8; 512];
            let (n, from) = server.recv_from(&mut buf).await.unwrap();
            let q = buf[..n].to_vec();
            // A stray datagram first (wrong id), then the answer.
            let mut stray = reply(&q, 0, &[]);
            stray[0] ^= 0xff;
            server.send_to(&stray, from).await.unwrap();
            server.send_to(&reply(&q, 0, &[(&[0xc0, 0x0c], TYPE_TXT, &["v=BIMI1; l="])]), from).await.unwrap();
        });
        let r = SystemTxtResolver::with_servers(vec![addr]);
        assert_eq!(r.txt("default._bimi.example.org").await.unwrap(), vec!["v=BIMI1; l=".to_owned()]);
        assert_eq!(SystemTxtResolver::with_servers(vec![]).txt("x.org").await, Err(DnsError::Unavailable));
    }
}
