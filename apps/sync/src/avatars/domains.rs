//! Sender addresses and domains for avatars (D-140): parsing, the consumer-mail exclusion list and the
//! organisational domain.
//!
//! Company logos are shown only for organisational domains. A person writing from a consumer mailbox
//! (gmail.com, outlook.com, icloud.com, …) gets initials, never the mail provider's logo, and relay
//! services (Apple's private relay, DuckDuckGo, SimpleLogin) are treated the same way.

/// Consumer mail and relay domains: no logo lookup for these, ever.
pub const CONSUMER_DOMAINS: &[&str] = &[
    // Google, Microsoft, Apple, Yahoo, AOL.
    "gmail.com",
    "googlemail.com",
    "outlook.com",
    "outlook.de",
    "outlook.fr",
    "outlook.es",
    "outlook.it",
    "outlook.jp",
    "hotmail.com",
    "hotmail.co.uk",
    "hotmail.de",
    "hotmail.fr",
    "hotmail.es",
    "hotmail.it",
    "live.com",
    "live.co.uk",
    "live.de",
    "live.fr",
    "live.nl",
    "msn.com",
    "passport.com",
    "icloud.com",
    "me.com",
    "mac.com",
    "privaterelay.appleid.com",
    "yahoo.com",
    "yahoo.co.uk",
    "yahoo.co.jp",
    "yahoo.de",
    "yahoo.fr",
    "yahoo.es",
    "yahoo.it",
    "yahoo.ca",
    "yahoo.com.au",
    "yahoo.com.br",
    "yahoo.co.in",
    "ymail.com",
    "rocketmail.com",
    "aol.com",
    "aim.com",
    // Privacy-first and independent mail.
    "proton.me",
    "protonmail.com",
    "protonmail.ch",
    "pm.me",
    "tutanota.com",
    "tutanota.de",
    "tutamail.com",
    "tuta.io",
    "tuta.com",
    "fastmail.com",
    "fastmail.fm",
    "hey.com",
    "mailbox.org",
    "posteo.de",
    "posteo.net",
    "runbox.com",
    "zohomail.com",
    "duck.com",
    "simplelogin.com",
    "simplelogin.fr",
    "slmail.me",
    "anonaddy.com",
    "anonaddy.me",
    "addy.io",
    "mailfence.com",
    "disroot.org",
    "riseup.net",
    // Regional webmail.
    "gmx.de",
    "gmx.net",
    "gmx.com",
    "gmx.at",
    "gmx.ch",
    "web.de",
    "mail.com",
    "t-online.de",
    "freenet.de",
    "bluewin.ch",
    "orange.fr",
    "wanadoo.fr",
    "free.fr",
    "sfr.fr",
    "laposte.net",
    "libero.it",
    "virgilio.it",
    "tiscali.it",
    "seznam.cz",
    "wp.pl",
    "o2.pl",
    "interia.pl",
    "onet.pl",
    "yandex.ru",
    "yandex.com",
    "ya.ru",
    "mail.ru",
    "inbox.ru",
    "list.ru",
    "bk.ru",
    "rambler.ru",
    "ukr.net",
    "qq.com",
    "foxmail.com",
    "163.com",
    "126.com",
    "yeah.net",
    "sina.com",
    "sohu.com",
    "aliyun.com",
    "naver.com",
    "hanmail.net",
    "daum.net",
    "kakao.com",
    "rediffmail.com",
    "comcast.net",
    "verizon.net",
    "att.net",
    "sbcglobal.net",
    "bellsouth.net",
    "cox.net",
    "charter.net",
    "earthlink.net",
    "optonline.net",
    "btinternet.com",
    "sky.com",
    "virginmedia.com",
    "talktalk.net",
    "ntlworld.com",
    "shaw.ca",
    "rogers.com",
    "sympatico.ca",
    "bigpond.com",
    "optusnet.com.au",
    "xtra.co.nz",
    "uol.com.br",
    "bol.com.br",
    "terra.com.br",
    "inbox.com",
    "inbox.lv",
];

/// Second-level labels under which registrations happen one level down (`example.co.uk`). A short list,
/// not the Public Suffix List: a miss only means a favicon is looked up one level too high or low.
const MULTI_LABEL_SUFFIXES: &[&str] = &[
    "co.uk", "org.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk", "me.uk", "com.au", "net.au", "org.au", "edu.au",
    "gov.au", "co.nz", "org.nz", "co.jp", "ne.jp", "or.jp", "ac.jp", "co.kr", "or.kr", "com.br", "net.br", "org.br",
    "com.cn", "net.cn", "org.cn", "com.mx", "co.in", "net.in", "org.in", "co.za", "org.za", "com.tr", "com.sg",
    "com.hk", "com.tw", "co.il", "org.il", "com.ar", "com.co", "com.my", "co.id", "co.th", "com.ph", "com.vn",
    "com.pk", "com.ng", "co.ke", "com.eg", "com.sa", "com.ua", "com.pl", "co.at", "or.at",
];

/// The domain of an address, lowercase ASCII (IDNs in punycode), or `None` when it is not a plausible
/// public hostname (no dot, an IP literal, bad labels).
pub fn email_domain(email: &str) -> Option<String> {
    let email = email.trim();
    if email.len() > 320 {
        return None;
    }
    let (local, domain) = email.rsplit_once('@')?;
    if local.is_empty() || domain.starts_with('[') {
        return None;
    }
    let domain = domain.trim_end_matches('.');
    let host = match url::Host::parse(domain).ok()? {
        url::Host::Domain(d) => d.to_ascii_lowercase(),
        _ => return None,
    };
    let labels: Vec<&str> = host.split('.').collect();
    let ok = host.len() <= 253
        && labels.len() >= 2
        && labels.iter().all(|l| {
            !l.is_empty()
                && l.len() <= 63
                && !l.starts_with('-')
                && !l.ends_with('-')
                && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
        && !labels.last().is_some_and(|tld| tld.bytes().all(|b| b.is_ascii_digit()));
    ok.then_some(host)
}

/// The registrable ("organisational") domain: `news.mail.example.co.uk` → `example.co.uk`.
pub fn org_domain(domain: &str) -> String {
    let labels: Vec<&str> = domain.split('.').collect();
    if labels.len() <= 2 {
        return domain.to_owned();
    }
    let last_two = labels[labels.len() - 2..].join(".");
    let keep = if MULTI_LABEL_SUFFIXES.contains(&last_two.as_str()) { 3 } else { 2 };
    labels[labels.len().saturating_sub(keep)..].join(".")
}

/// Whether a domain (or the organisation it belongs to) is a consumer mail or relay domain.
pub fn is_consumer(domain: &str) -> bool {
    let org = org_domain(domain);
    // Exact domain, organisational domain, or subdomain of a consumer domain
    // (`privaterelay.appleid.com` is listed, `*.icloud.com` too).
    CONSUMER_DOMAINS.iter().any(|c| {
        *c == domain
            || *c == org
            || (domain.len() > c.len() && domain.ends_with(c) && domain.as_bytes()[domain.len() - c.len() - 1] == b'.')
    })
}

/// Normalises a requested address (trimmed, lowercase); `None` when it cannot be a sender address.
pub fn normalize_email(email: &str) -> Option<String> {
    let e = email.trim().to_lowercase();
    email_domain(&e)?;
    Some(e)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_domains() {
        assert_eq!(email_domain("Ada@Example.ORG").as_deref(), Some("example.org"));
        assert_eq!(email_domain("ada@mail.example.org.").as_deref(), Some("mail.example.org"));
        assert_eq!(email_domain("a@bücher.de").as_deref(), Some("xn--bcher-kva.de"));
        for bad in [
            "no-at-sign",
            "@example.org",
            "a@localhost",
            "a@[127.0.0.1]",
            "a@127.0.0.1",
            "a@10.0.0.1",
            "a@exa_mple.org",
            "a@-x.org",
            "a@x..org",
            "a@example.123",
            "",
        ] {
            assert_eq!(email_domain(bad), None, "{bad}");
        }
        assert_eq!(email_domain(&format!("a@{}.org", "x".repeat(64))), None);
        assert_eq!(normalize_email("  Ada@Example.org "), Some("ada@example.org".into()));
        assert_eq!(normalize_email("nope"), None);
    }

    #[test]
    fn organisational_domains() {
        assert_eq!(org_domain("example.org"), "example.org");
        assert_eq!(org_domain("news.mail.example.org"), "example.org");
        assert_eq!(org_domain("shop.example.co.uk"), "example.co.uk");
        assert_eq!(org_domain("example.co.uk"), "example.co.uk");
        assert_eq!(org_domain("org"), "org");
    }

    #[test]
    fn consumer_domains_never_get_a_logo() {
        for d in [
            "gmail.com",
            "googlemail.com",
            "outlook.com",
            "hotmail.co.uk",
            "icloud.com",
            "me.com",
            "yahoo.com",
            "yahoo.co.jp",
            "proton.me",
            "pm.me",
            "privaterelay.appleid.com",
            "duck.com",
            "gmx.de",
        ] {
            assert!(is_consumer(d), "{d}");
        }
        // Subdomains of consumer domains too.
        assert!(is_consumer("mx.icloud.com"));
        for d in ["example.org", "stripe.com", "mail.github.com", "shop.example.co.uk", "googlegroups.example"] {
            assert!(!is_consumer(d), "{d}");
        }
        // The list is lowercase and has no duplicates.
        let mut seen = std::collections::HashSet::new();
        for d in CONSUMER_DOMAINS {
            assert_eq!(*d, d.to_ascii_lowercase());
            assert!(seen.insert(*d), "duplicate {d}");
        }
    }
}
