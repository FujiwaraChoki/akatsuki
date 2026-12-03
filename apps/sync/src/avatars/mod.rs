//! Sender avatars (DECISIONS D-140): contact photos from the user's own provider (opt-in, incremental
//! consent) and company logos (BIMI, then the favicon) for organisational domains, served as small PNGs at
//! signed, expiring capability URLs (`GET /v1/av/{token}`). Handlers live in `crate::api::avatars`.
//!
//! - **Tokens** are sealed, not just signed: XChaCha20-Poly1305 under a key derived from `IMG_PROXY_KEY`
//!   (HKDF, its own label, so it is a separate key; rotating `IMG_PROXY_KEY` revokes both). A token names
//!   what to serve (a domain's logo, or one account's photo of one address) and when it expires; the
//!   address and the user id inside are encrypted, so URLs and access logs show neither. The nonce is
//!   derived from the claims, so the same picture keeps the same URL for a UTC day (browser cache hits).
//! - **Lifetime**: a URL is valid for 7 to 8 days ([`URL_TTL_DAYS`]); clients re-ask after a day.
//! - **Cache**: finished PNGs (and "nothing found") stay in this process's memory only: logos
//!   [`LOGO_TTL`], photos [`PHOTO_TTL`] ("no photo" [`NO_PHOTO_TTL`]), at most [`CACHE_MAX_ENTRIES`] entries and [`CACHE_MAX_BYTES`]. Nothing
//!   is written to disk or Convex. A restart empties it.
//! - **Third parties** see only the worker: the DNS query for `default._bimi.<domain>` and the HTTP fetch of
//!   the domain's logo or favicon, through the SSRF-guarded client (§14.4). Contact lookups go to the user's
//!   own provider with the account's token, then (Google) to Google's photo host.

pub mod dns;
pub mod domains;
pub mod raster;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use akatsuki_core::convex::worker::UserContext;
use akatsuki_core::time::{DAY_MS, UnixMs};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::fetch::SafeFetcher;
use dns::TxtResolver;
use raster::Fit;

/// Days an avatar URL stays valid beyond the current UTC day.
pub const URL_TTL_DAYS: i64 = 7;
/// How long a logo (or "this domain has none") is kept.
pub const LOGO_TTL: Duration = Duration::from_secs(24 * 3600);
/// How long a contact photo is kept.
pub const PHOTO_TTL: Duration = Duration::from_secs(6 * 3600);
/// How long "no photo" is kept: short, so a contact saved (or a grant given) since shows up soon.
pub const NO_PHOTO_TTL: Duration = Duration::from_secs(10 * 60);
/// Cache entries kept at most.
pub const CACHE_MAX_ENTRIES: usize = 20_000;
/// PNG bytes kept at most.
pub const CACHE_MAX_BYTES: usize = 64 * 1024 * 1024;
/// How long the pref and the granted scopes are trusted (turning the pref off takes effect within this).
pub const CONTEXT_TTL: Duration = Duration::from_secs(10);
/// Largest favicon or photo fetched.
pub const IMAGE_MAX_BYTES: usize = 2 * 1024 * 1024;
const TOKEN_AAD: &[u8] = b"akatsuki:avatar:v1";

/// What a token serves.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "k")]
pub enum Source {
    /// The logo of a sender domain.
    #[serde(rename = "l")]
    Logo {
        /// Domain (lowercase ASCII).
        d: String,
    },
    /// One account's contact photo of one address.
    #[serde(rename = "p")]
    Photo {
        /// User id.
        u: String,
        /// Account id.
        a: String,
        /// Address.
        e: String,
    },
}

/// A token's claims.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Claims {
    /// Format version.
    pub v: u8,
    /// `hex(sha256(userId))[..16]`, the rate-limit key (as in the image proxy).
    pub h: String,
    /// What to serve.
    #[serde(flatten)]
    pub src: Source,
    /// Expiry (ms).
    pub exp: UnixMs,
}

/// The two keys derived from `IMG_PROXY_KEY`.
#[derive(Clone)]
pub struct TokenKeys {
    enc: [u8; 32],
    nonce: [u8; 32],
}

impl std::fmt::Debug for TokenKeys {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("TokenKeys(<redacted>)")
    }
}

impl TokenKeys {
    /// Keys for avatar URLs, separate from the image proxy's own HMAC key.
    pub fn derive(img_proxy_key: &[u8; 32]) -> Self {
        Self {
            enc: crate::crypto::hkdf32(img_proxy_key, b"akatsuki:avatar-url:v1:enc"),
            nonce: crate::crypto::hkdf32(img_proxy_key, b"akatsuki:avatar-url:v1:nonce"),
        }
    }

    /// `base64url(nonce ‖ XChaCha20-Poly1305(claims))`; the nonce is an HMAC of the claims.
    pub fn seal(&self, claims: &Claims) -> Option<String> {
        let json = serde_json::to_vec(claims).ok()?;
        let tag = crate::crypto::hmac_tag(&self.nonce, &json);
        let nonce: [u8; 24] = tag[..24].try_into().ok()?;
        let ct = XChaCha20Poly1305::new((&self.enc).into())
            .encrypt(&XNonce::from(nonce), Payload { msg: &json, aad: TOKEN_AAD })
            .ok()?;
        let mut raw = tag[..24].to_vec();
        raw.extend_from_slice(&ct);
        Some(URL_SAFE_NO_PAD.encode(raw))
    }

    /// Opens a token that has not expired at `now`.
    pub fn open(&self, token: &str, now: UnixMs) -> Option<Claims> {
        if token.len() > 2048 {
            return None;
        }
        let raw = URL_SAFE_NO_PAD.decode(token).ok()?;
        if raw.len() < 24 + 16 {
            return None;
        }
        let (nonce, ct) = raw.split_at(24);
        let json = crate::crypto::open(&self.enc, TOKEN_AAD, nonce, ct).ok()?;
        let claims: Claims = serde_json::from_slice(&json).ok()?;
        (claims.v == 1 && claims.exp >= now).then_some(claims)
    }
}

/// `hex(sha256(userId))[..16]`.
pub fn user_hash(user_id: &str) -> String {
    hex::encode(&Sha256::digest(user_id.as_bytes())[..8])
}

/// The expiry of a URL minted at `now`: the end of the UTC day plus [`URL_TTL_DAYS`].
pub fn url_expiry(now: UnixMs) -> UnixMs {
    (now.div_euclid(DAY_MS) + 1 + URL_TTL_DAYS) * DAY_MS
}

/// What the cache is keyed by.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum CacheKey {
    /// A domain's logo.
    Logo(String),
    /// (account, address).
    Photo(String, String),
}

struct Entry {
    png: Option<Arc<Vec<u8>>>,
    until: Instant,
}

#[derive(Default)]
struct CacheMap {
    map: HashMap<CacheKey, Entry>,
    bytes: usize,
}

impl CacheMap {
    fn remove(&mut self, k: &CacheKey) {
        if let Some(e) = self.map.remove(k) {
            self.bytes -= e.png.as_ref().map_or(0, |p| p.len());
        }
    }
}

/// Finished PNGs and negative results, in memory.
#[derive(Default)]
pub struct AvatarCache {
    inner: Mutex<CacheMap>,
}

impl std::fmt::Debug for AvatarCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AvatarCache").finish_non_exhaustive()
    }
}

impl AvatarCache {
    /// `Some(result)` when a fresh entry exists (`result` is `None` for "nothing found").
    pub fn get(&self, key: &CacheKey) -> Option<Option<Arc<Vec<u8>>>> {
        let c = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        c.map.get(key).filter(|e| e.until > Instant::now()).map(|e| e.png.clone())
    }

    /// Stores a result for `ttl`, evicting expired and then the soonest-expiring entries over the caps.
    pub fn put(&self, key: CacheKey, png: Option<Arc<Vec<u8>>>, ttl: Duration) {
        let now = Instant::now();
        let mut c = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        c.remove(&key);
        c.bytes += png.as_ref().map_or(0, |p| p.len());
        c.map.insert(key, Entry { png, until: now + ttl });
        if c.map.len() > CACHE_MAX_ENTRIES || c.bytes > CACHE_MAX_BYTES {
            let expired: Vec<CacheKey> = c.map.iter().filter(|(_, e)| e.until <= now).map(|(k, _)| k.clone()).collect();
            for k in &expired {
                c.remove(k);
            }
            while c.map.len() > CACHE_MAX_ENTRIES || c.bytes > CACHE_MAX_BYTES {
                let Some(k) = c.map.iter().min_by_key(|(_, e)| e.until).map(|(k, _)| k.clone()) else { break };
                c.remove(&k);
            }
        }
    }

    /// Entries held (tests, metrics).
    pub fn len(&self) -> usize {
        self.inner.lock().unwrap_or_else(|e| e.into_inner()).map.len()
    }

    /// Whether the cache is empty.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// The parts of a BIMI record the worker uses.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Bimi {
    /// A logo URL (`l=`, https only).
    Logo(String),
    /// A valid record without a usable logo (declined, or not https).
    NoLogo,
}

/// Parses the TXT records at `default._bimi.<domain>`. Exactly one record starting with `v=BIMI1` counts
/// (BIMI treats several as none). Evidence (`a=`, the VMC) is not checked: see the note in DECISIONS D-140.
pub fn parse_bimi(records: &[String]) -> Option<Bimi> {
    let bimi: Vec<&String> = records.iter().filter(|r| r.trim_start().starts_with("v=BIMI1")).collect();
    let [record] = bimi.as_slice() else { return None };
    let mut tags = record.split(';').map(str::trim).filter(|t| !t.is_empty());
    if tags.next()?.replace(' ', "") != "v=BIMI1" {
        return None;
    }
    for tag in tags {
        let Some((k, v)) = tag.split_once('=') else { continue };
        if k.trim().eq_ignore_ascii_case("l") {
            let first = v.split(',').next().unwrap_or_default().trim();
            return Some(match url::Url::parse(first) {
                Ok(u) if u.scheme() == "https" && u.host_str().is_some() => Bimi::Logo(u.into()),
                _ => Bimi::NoLogo,
            });
        }
    }
    Some(Bimi::NoLogo)
}

/// Maps an outbound logo URL before it is fetched: the identity in production, a mock server in tests.
pub type UrlMap = Arc<dyn Fn(&str) -> String + Send + Sync>;

/// External parts of the avatar service.
#[derive(Clone)]
pub struct AvatarDeps {
    /// TXT lookups (BIMI).
    pub txt: Arc<dyn TxtResolver>,
    /// Outbound URL mapping (identity in production).
    pub url_map: UrlMap,
}

impl std::fmt::Debug for AvatarDeps {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AvatarDeps").finish_non_exhaustive()
    }
}

impl AvatarDeps {
    /// The system resolver and `https://<domain>`.
    pub fn production() -> Self {
        Self { txt: Arc::new(dns::SystemTxtResolver::from_system()), url_map: Arc::new(str::to_owned) }
    }
}

/// The avatar service: dependencies, the PNG cache, a short-lived context cache and the lookup gate.
pub struct Avatars {
    /// External parts.
    pub deps: AvatarDeps,
    /// PNG cache.
    pub cache: AvatarCache,
    contexts: Mutex<HashMap<String, (UserContext, Instant)>>,
    /// Outbound lookups at once, for the whole process.
    pub gate: tokio::sync::Semaphore,
}

impl std::fmt::Debug for Avatars {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Avatars").finish_non_exhaustive()
    }
}

/// Outbound lookups running at once in the process.
pub const LOOKUPS_IN_FLIGHT: usize = 16;

impl Default for Avatars {
    fn default() -> Self {
        Self::new(AvatarDeps::production())
    }
}

impl Avatars {
    /// A service over `deps`.
    pub fn new(deps: AvatarDeps) -> Self {
        Self {
            deps,
            cache: AvatarCache::default(),
            contexts: Mutex::new(HashMap::new()),
            gate: tokio::sync::Semaphore::new(LOOKUPS_IN_FLIGHT),
        }
    }

    /// A context read within [`CONTEXT_TTL`].
    pub fn cached_context(&self, user_id: &str) -> Option<UserContext> {
        let m = self.contexts.lock().unwrap_or_else(|e| e.into_inner());
        m.get(user_id).filter(|(_, at)| at.elapsed() < CONTEXT_TTL).map(|(c, _)| c.clone())
    }

    /// Remembers a context.
    pub fn remember_context(&self, user_id: &str, c: &UserContext) {
        let mut m = self.contexts.lock().unwrap_or_else(|e| e.into_inner());
        if m.len() > 10_000 {
            m.retain(|_, (_, at)| at.elapsed() < CONTEXT_TTL);
        }
        m.insert(user_id.to_owned(), (c.clone(), Instant::now()));
    }

    /// Drops a user's cached context (their accounts or grants changed).
    pub fn forget_context(&self, user_id: &str) {
        self.contexts.lock().unwrap_or_else(|e| e.into_inner()).remove(user_id);
    }

    /// The logo of a sender domain as a PNG: the BIMI logo of the domain (or, without a record, of its
    /// organisational domain), else the organisational domain's touch icon or favicon. `None` for consumer
    /// domains, always. Cached for [`LOGO_TTL`], found or not; transient failures are cached too (a domain
    /// is asked at most once a day).
    pub async fn logo(&self, fetcher: &SafeFetcher, domain: &str) -> Option<Arc<Vec<u8>>> {
        if domains::is_consumer(domain) {
            return None;
        }
        let key = CacheKey::Logo(domain.to_owned());
        if let Some(hit) = self.cache.get(&key) {
            return hit;
        }
        let png = {
            let _permit = self.gate.acquire().await.ok()?;
            self.find_logo(fetcher, domain).await.map(Arc::new)
        };
        self.cache.put(key, png.clone(), LOGO_TTL);
        png
    }

    async fn find_logo(&self, fetcher: &SafeFetcher, domain: &str) -> Option<Vec<u8>> {
        let org = domains::org_domain(domain);
        let mut names = vec![domain.to_owned()];
        if org != domain {
            names.push(org.clone());
        }
        for name in &names {
            let Ok(records) = self.deps.txt.txt(&format!("default._bimi.{name}")).await else { continue };
            match parse_bimi(&records) {
                Some(Bimi::Logo(url)) => {
                    let url = (self.deps.url_map)(&url);
                    if let Ok(f) = fetcher.get(&url, "image/svg+xml", raster::SVG_MAX_BYTES).await
                        && f.status == 200
                        && let Some(png) =
                            tokio::task::spawn_blocking(move || raster::svg_to_png(&f.body)).await.ok().flatten()
                    {
                        return Some(png);
                    }
                    break;
                }
                Some(Bimi::NoLogo) => break,
                None => {}
            }
        }
        for path in ["/apple-touch-icon.png", "/favicon.ico"] {
            let url = (self.deps.url_map)(&format!("https://{org}{path}"));
            let Ok(f) = fetcher.get(&url, "image/*", IMAGE_MAX_BYTES).await else { continue };
            if f.status != 200 {
                continue;
            }
            if let Some(png) =
                tokio::task::spawn_blocking(move || raster::raster_to_png(&f.body, Fit::Contain)).await.ok().flatten()
            {
                return Some(png);
            }
        }
        None
    }
}

/// Shrinks a fetched contact photo off the async threads.
pub async fn photo_png(bytes: Vec<u8>) -> Option<Arc<Vec<u8>>> {
    tokio::task::spawn_blocking(move || raster::raster_to_png(&bytes, Fit::Cover)).await.ok().flatten().map(Arc::new)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use async_trait::async_trait;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    /// TXT records by name; counts lookups.
    #[derive(Default)]
    pub(crate) struct StubTxt {
        pub records: HashMap<String, Vec<String>>,
        pub asked: Mutex<Vec<String>>,
    }

    #[async_trait]
    impl TxtResolver for StubTxt {
        async fn txt(&self, name: &str) -> Result<Vec<String>, dns::DnsError> {
            self.asked.lock().unwrap().push(name.to_owned());
            Ok(self.records.get(name).cloned().unwrap_or_default())
        }
    }

    /// `https://host/path` → `{mock}/site/host/path`.
    pub(crate) fn deps(txt: Arc<StubTxt>, server: &MockServer) -> AvatarDeps {
        let base = format!("{}/site/", server.uri());
        AvatarDeps { txt, url_map: Arc::new(move |u: &str| u.replacen("https://", &base, 1)) }
    }

    #[test]
    fn tokens_are_sealed_bound_and_expire() {
        let keys = TokenKeys::derive(&[9; 32]);
        let c = Claims {
            v: 1,
            h: user_hash("user-marker-1234"),
            src: Source::Photo {
                u: "user-marker-1234".into(),
                a: "acc00001".into(),
                e: "secret.sender@example.org".into(),
            },
            exp: 10_000,
        };
        let t = keys.seal(&c).unwrap();
        // Neither the address nor the user id can be read from the URL.
        let raw = String::from_utf8_lossy(&URL_SAFE_NO_PAD.decode(&t).unwrap()).into_owned();
        assert!(!t.contains("secret") && !raw.contains("secret.sender") && !raw.contains("user-marker"));
        assert_eq!(keys.open(&t, 9_999), Some(c.clone()));
        assert_eq!(keys.open(&t, 10_001), None, "expired");
        // Deterministic: the same claims give the same URL (browser cache), other claims another.
        assert_eq!(keys.seal(&c).unwrap(), t);
        let logo = Claims { src: Source::Logo { d: "example.org".into() }, ..c.clone() };
        assert_ne!(keys.seal(&logo).unwrap(), t);
        // Another key, a flipped byte, garbage: refused.
        assert_eq!(TokenKeys::derive(&[8; 32]).open(&t, 0), None);
        let mut bytes = URL_SAFE_NO_PAD.decode(&t).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 1;
        assert_eq!(keys.open(&URL_SAFE_NO_PAD.encode(bytes), 0), None);
        assert_eq!(keys.open("garbage", 0), None);
        assert_eq!(keys.open(&"A".repeat(4000), 0), None);
        // The avatar key is not the image proxy key: an image-proxy HMAC cannot be replayed here.
        assert_ne!(TokenKeys::derive(&[9; 32]).enc, [9; 32]);
        assert!(!format!("{keys:?}").contains('9'));
    }

    #[test]
    fn urls_live_seven_to_eight_days_and_change_daily() {
        let now = 1_790_000_000_000;
        let exp = url_expiry(now);
        assert!(exp - now >= URL_TTL_DAYS * DAY_MS && exp - now <= (URL_TTL_DAYS + 1) * DAY_MS);
        assert_eq!(url_expiry(now + 1000), exp, "stable within the day");
        assert_eq!(url_expiry(exp - 8 * DAY_MS + DAY_MS), exp + DAY_MS);
    }

    #[test]
    fn bimi_records() {
        let r = |s: &[&str]| s.iter().map(|x| (*x).to_owned()).collect::<Vec<_>>();
        assert_eq!(
            parse_bimi(&r(&["v=BIMI1; l=https://example.org/bimi/logo.svg; a=https://example.org/vmc.pem"])),
            Some(Bimi::Logo("https://example.org/bimi/logo.svg".into()))
        );
        assert_eq!(
            parse_bimi(&r(&["v=BIMI1;l=https://cdn.example/l.svg"])),
            Some(Bimi::Logo("https://cdn.example/l.svg".into()))
        );
        assert_eq!(parse_bimi(&r(&["v=BIMI1; l=; a=;"])), Some(Bimi::NoLogo), "declined");
        assert_eq!(parse_bimi(&r(&["v=BIMI1; l=http://example.org/logo.svg"])), Some(Bimi::NoLogo), "https only");
        assert_eq!(parse_bimi(&r(&["v=BIMI1; l=javascript:alert(1)"])), Some(Bimi::NoLogo));
        assert_eq!(parse_bimi(&r(&["v=spf1 -all"])), None);
        assert_eq!(parse_bimi(&r(&[])), None);
        assert_eq!(
            parse_bimi(&r(&["v=BIMI1; l=https://a/x.svg", "v=BIMI1; l=https://b/y.svg"])),
            None,
            "two records are none"
        );
        assert_eq!(parse_bimi(&r(&["v=BIMI10; l=https://a/x.svg"])), None);
    }

    #[test]
    fn cache_expires_and_stays_bounded() {
        let c = AvatarCache::default();
        let k = CacheKey::Logo("example.org".into());
        assert_eq!(c.get(&k), None);
        c.put(k.clone(), None, Duration::from_secs(60));
        assert_eq!(c.get(&k), Some(None), "a negative result is cached");
        c.put(k.clone(), Some(Arc::new(vec![1])), Duration::ZERO);
        assert_eq!(c.get(&k), None, "expired");
        for i in 0..(CACHE_MAX_ENTRIES + 10) {
            c.put(CacheKey::Logo(format!("d{i}.org")), None, Duration::from_secs(60 + i as u64));
        }
        assert!(c.len() <= CACHE_MAX_ENTRIES);
        // The newest entry survives eviction.
        assert!(c.get(&CacheKey::Logo(format!("d{}.org", CACHE_MAX_ENTRIES + 9))).is_some());
    }

    #[tokio::test]
    async fn bimi_logo_first_then_favicon_never_for_consumer_domains() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/site/cdn.brand.example/bimi/brand.svg"))
            .respond_with(ResponseTemplate::new(200).set_body_string(raster::tests::LOGO_SVG))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/site/plain.example/favicon.ico"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(raster::tests::png(64, 64)))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/site/tiny.example/favicon.ico"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(raster::tests::png(16, 16)))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/site/brokenbimi.example/favicon.ico"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(raster::tests::png(64, 64)))
            .mount(&server)
            .await;
        Mock::given(method("GET")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        let mut stub = StubTxt::default();
        // The record sits on the organisational domain; the mail comes from a subdomain.
        stub.records.insert(
            "default._bimi.brand.example".into(),
            vec!["v=spf1 -all".into(), "v=BIMI1; l=https://cdn.brand.example/bimi/brand.svg".into()],
        );
        // A record whose SVG is missing falls back to the favicon.
        stub.records.insert(
            "default._bimi.brokenbimi.example".into(),
            vec!["v=BIMI1; l=https://cdn.brand.example/nope.svg".into()],
        );
        let stub = Arc::new(stub);
        let avatars = Avatars::new(deps(stub.clone(), &server));
        let fetcher = SafeFetcher::allowing_loopback();

        let logo = avatars.logo(&fetcher, "news.brand.example").await.unwrap();
        let img = image::load_from_memory(&logo).unwrap().to_rgba8();
        assert_eq!(img.dimensions(), (96, 96));
        assert_eq!(img.get_pixel(2, 2).0, [0x1a, 0x73, 0xe8, 255], "the BIMI logo, rasterized");
        assert_eq!(
            stub.asked.lock().unwrap().as_slice(),
            ["default._bimi.news.brand.example", "default._bimi.brand.example"]
        );
        // Cached: no second lookup, no second fetch (the mock expects one).
        assert_eq!(avatars.logo(&fetcher, "news.brand.example").await, Some(logo));
        assert_eq!(stub.asked.lock().unwrap().len(), 2);

        // Favicon fallback without BIMI; a 16 px favicon is not used.
        let png = avatars.logo(&fetcher, "plain.example").await.unwrap();
        assert!(png.starts_with(&[0x89, b'P', b'N', b'G']));
        assert!(avatars.logo(&fetcher, "tiny.example").await.is_none());
        assert!(avatars.logo(&fetcher, "brokenbimi.example").await.is_some());
        assert!(avatars.logo(&fetcher, "nothing.example").await.is_none());

        // Consumer domains: no DNS, no fetch.
        let before = stub.asked.lock().unwrap().len();
        for d in ["gmail.com", "outlook.com", "icloud.com", "proton.me", "yahoo.co.uk"] {
            assert!(avatars.logo(&fetcher, d).await.is_none());
        }
        assert_eq!(stub.asked.lock().unwrap().len(), before);
        server.verify().await;
    }
}
