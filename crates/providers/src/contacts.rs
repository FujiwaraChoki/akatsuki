//! Contact photos for sender avatars (DECISIONS D-140): read-only lookups in the user's own address book.
//!
//! - Google, People API: `people:searchContacts` (saved contacts, `contacts.readonly`) and `otherContacts:search`
//!   (people the user has emailed, `contacts.other.readonly`). Google answers with a photo URL; generated
//!   letter tiles (`default: true`) are skipped, since the client draws its own initials. The URL is
//!   returned, not fetched: the worker fetches it through its SSRF-guarded client.
//! - Microsoft Graph: `/me/contacts` filtered by address then `/me/contacts/{id}/photo/$value` (`Contacts.Read`),
//!   and `/users/{address}/photo/$value` for people in the user's organisation (`User.ReadBasic.All`, work and
//!   school accounts). Graph answers with the image bytes.
//!
//! A lookup never changes the account's state: a missing or withdrawn permission (401 after a fresh token,
//! 403) is "no photo", not `reauth_required`, because mail access is unaffected. Addresses are never logged.

use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::header::{ACCEPT, AUTHORIZATION};
use serde::Deserialize;
use tokio::sync::Mutex;

use crate::{LimitScope, ProviderError, TokenSource};

/// Google People API host (a mock server in tests).
pub const PEOPLE_API_BASE: &str = "https://people.googleapis.com";
/// Largest photo read from Graph.
pub const PHOTO_MAX_BYTES: usize = 4 * 1024 * 1024;
/// Per-request timeout of a lookup.
pub const LOOKUP_TIMEOUT: Duration = Duration::from_secs(8);
/// How often Google's search cache is refreshed with a warmup request. Its search only sees contacts added
/// since the last warmup, so a single warmup per process missed every contact saved afterwards.
pub const WARMUP_EVERY: Duration = Duration::from_secs(5 * 60);
/// Pause before searching once more when a search straight after a warmup found nothing (the warmup may not
/// have reached Google's search cache yet).
pub const WARMUP_SETTLE: Duration = Duration::from_secs(2);

/// Which address books an account may search (from `mailAccounts.grantedScopes`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct ContactSources {
    /// Saved contacts (Google `contacts.readonly`, Graph `Contacts.Read`).
    pub contacts: bool,
    /// People the user has emailed (Google `contacts.other.readonly`).
    pub other_contacts: bool,
    /// The user's organisation (Graph `User.ReadBasic.All`).
    pub directory: bool,
}

impl ContactSources {
    /// Whether any source is allowed.
    pub fn any(self) -> bool {
        self.contacts || self.other_contacts || self.directory
    }
}

/// A photo found for an address.
#[derive(Clone, PartialEq, Eq)]
pub enum ContactPhoto {
    /// A URL to fetch (Google); fetched by the caller through its SSRF-guarded client.
    Url(String),
    /// The image bytes (Graph).
    Bytes(Vec<u8>),
}

impl std::fmt::Debug for ContactPhoto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ContactPhoto::Url(_) => f.write_str("ContactPhoto::Url(..)"),
            ContactPhoto::Bytes(b) => write!(f, "ContactPhoto::Bytes({} bytes)", b.len()),
        }
    }
}

/// One authorised `GET`, retried once with a fresh token after a 401 or 403 (a token minted before an
/// incremental grant lacks the new scopes; Google answers 403 for that). A second 401 or 403 means the
/// permission is missing: `Ok(None)`. 404 is `Ok(None)` too.
async fn get(
    http: &reqwest::Client,
    tokens: &dyn TokenSource,
    url: &str,
    accept: &str,
) -> Result<Option<bytes::Bytes>, ProviderError> {
    for attempt in 0..2 {
        let token = tokens.access_token().await?;
        let resp = http
            .get(url)
            .header(AUTHORIZATION, format!("Bearer {}", token.token))
            .header(ACCEPT, accept)
            .timeout(LOOKUP_TIMEOUT)
            .send()
            .await
            .map_err(|_| ProviderError::Transient("contacts: network".into(), None))?;
        let status = resp.status().as_u16();
        match status {
            200..=299 => {
                if resp.content_length().is_some_and(|n| n > PHOTO_MAX_BYTES as u64) {
                    return Ok(None);
                }
                let body =
                    resp.bytes().await.map_err(|_| ProviderError::Transient("contacts: network".into(), None))?;
                return Ok((body.len() <= PHOTO_MAX_BYTES).then_some(body));
            }
            401 | 403 if attempt == 0 => {
                tokens.invalidate().await;
            }
            400 | 401 | 403 | 404 => return Ok(None),
            429 => {
                let ra = resp
                    .headers()
                    .get(reqwest::header::RETRY_AFTER)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.parse::<u64>().ok())
                    .map(Duration::from_secs);
                return Err(ProviderError::RateLimited { retry_after: ra, scope: LimitScope::Account });
            }
            _ => return Err(ProviderError::Transient(format!("contacts: http {status}"), None)),
        }
    }
    Ok(None)
}

#[derive(Deserialize)]
struct SearchResponse {
    #[serde(default)]
    results: Vec<SearchResult>,
}

#[derive(Deserialize)]
struct SearchResult {
    person: Option<Person>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Person {
    #[serde(default)]
    email_addresses: Vec<EmailAddress>,
    #[serde(default)]
    photos: Vec<Photo>,
}

#[derive(Deserialize)]
struct EmailAddress {
    #[serde(default)]
    value: String,
}

#[derive(Deserialize)]
struct Photo {
    #[serde(default)]
    url: String,
    /// A generated letter tile, not a picture of the person.
    #[serde(default)]
    default: bool,
    #[serde(default)]
    metadata: Option<PhotoMeta>,
}

#[derive(Deserialize)]
struct PhotoMeta {
    #[serde(default)]
    primary: bool,
}

/// The first real photo of a person whose addresses include `email` (exactly, case-insensitively),
/// together with `(total_results, matched_contacts)` counts from the single JSON parse.
fn pick_google_photo_with_stats(body: &[u8], email: &str) -> (Option<String>, usize, usize) {
    let Ok(r) = serde_json::from_slice::<SearchResponse>(body) else {
        return (None, 0, 0);
    };
    let total = r.results.len();
    let mut matched = 0usize;
    let mut photo: Option<String> = None;
    for p in r.results.into_iter().filter_map(|x| x.person) {
        if !p.email_addresses.iter().any(|e| e.value.trim().eq_ignore_ascii_case(email)) {
            continue;
        }
        matched += 1;
        if photo.is_none() {
            let mut photos: Vec<Photo> =
                p.photos.into_iter().filter(|ph| !ph.default && ph.url.starts_with("https://")).collect();
            photos.sort_by_key(|ph| !ph.metadata.as_ref().is_some_and(|m| m.primary));
            photo = photos.into_iter().next().map(|ph| ph.url);
        }
    }
    (photo, total, matched)
}

/// The first real photo of a person whose addresses include `email` (exactly, case-insensitively).
#[cfg(test)]
pub(crate) fn pick_google_photo(body: &[u8], email: &str) -> Option<String> {
    pick_google_photo_with_stats(body, email).0
}

/// Google People API lookups for one account.
pub(crate) struct PeopleClient {
    pub http: reqwest::Client,
    /// `https://people.googleapis.com` (no trailing slash).
    pub base: String,
    pub tokens: Arc<dyn TokenSource>,
    /// Google asks for an empty "warmup" search to refresh its search cache, per source; when each source
    /// was last warmed (again after [`WARMUP_EVERY`]).
    warm_contacts: Mutex<Option<Instant>>,
    warm_other: Mutex<Option<Instant>>,
    /// [`WARMUP_SETTLE`] (zero in tests).
    settle: Duration,
}

impl PeopleClient {
    pub fn new(http: reqwest::Client, base: &str, tokens: Arc<dyn TokenSource>) -> Self {
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            tokens,
            warm_contacts: Mutex::new(None),
            warm_other: Mutex::new(None),
            settle: WARMUP_SETTLE,
        }
    }

    fn search_url(&self, method: &str, query: &str) -> String {
        let mut url = format!("{}/v1/{method}?", self.base);
        url.push_str(
            &url::form_urlencoded::Serializer::new(String::new())
                .append_pair("query", query)
                .append_pair("readMask", "emailAddresses,photos")
                .append_pair("pageSize", "10")
                .finish(),
        );
        url
    }

    async fn search(
        &self,
        method: &str,
        warm: &Mutex<Option<Instant>>,
        email: &str,
    ) -> Result<Option<String>, ProviderError> {
        // A batch starts many searches together. Wait for one warmup per source, then let
        // every search started before the cache settles retry a miss at the same deadline.
        let started = Instant::now();
        let retry_at = {
            let mut at = warm.lock().await;
            if at.is_none_or(|t| t.elapsed() >= WARMUP_EVERY) {
                get(&self.http, self.tokens.as_ref(), &self.search_url(method, ""), "application/json").await?;
                *at = Some(Instant::now());
            }
            at.map(|t| t + self.settle).filter(|t| *t > started)
        };
        let url = self.search_url(method, email);
        let mut found = self.search_once(method, &url, email).await?;
        if found.is_none()
            && let Some(at) = retry_at
        {
            tokio::time::sleep_until(at.into()).await;
            found = self.search_once(method, &url, email).await?;
        }
        Ok(found)
    }

    async fn search_once(&self, method: &str, url: &str, email: &str) -> Result<Option<String>, ProviderError> {
        let Some(body) = get(&self.http, self.tokens.as_ref(), url, "application/json").await? else {
            tracing::info!(method, outcome = "denied_or_missing", "contact search");
            return Ok(None);
        };
        // Counts only, never the address: tells "no such contact" from "a contact without a real photo".
        let (photo, results, matched) = pick_google_photo_with_stats(&body, email);
        tracing::info!(method, results, matched, photo = photo.is_some(), "contact search");
        Ok(photo)
    }

    /// Saved contacts first (a photo the user chose), then people the user has emailed.
    pub async fn photo(&self, email: &str, sources: ContactSources) -> Result<Option<ContactPhoto>, ProviderError> {
        if sources.contacts
            && let Some(url) = self.search("people:searchContacts", &self.warm_contacts, email).await?
        {
            return Ok(Some(ContactPhoto::Url(url)));
        }
        if sources.other_contacts
            && let Some(url) = self.search("otherContacts:search", &self.warm_other, email).await?
        {
            return Ok(Some(ContactPhoto::Url(url)));
        }
        Ok(None)
    }
}

#[derive(Deserialize)]
struct GraphList {
    #[serde(default)]
    value: Vec<GraphContact>,
}

#[derive(Deserialize)]
struct GraphContact {
    id: String,
}

/// An OData string literal (`'it''s'`).
fn odata_str(v: &str) -> String {
    format!("'{}'", v.replace('\'', "''"))
}

/// Everything but RFC 3986 unreserved characters is escaped in a path segment.
const SEGMENT: &percent_encoding::AsciiSet =
    &percent_encoding::NON_ALPHANUMERIC.remove(b'.').remove(b'-').remove(b'_').remove(b'~');

fn path_seg(v: &str) -> String {
    percent_encoding::utf8_percent_encode(v, SEGMENT).to_string()
}

/// Microsoft Graph lookups for one account: the user's own contacts, then their organisation.
pub(crate) async fn graph_photo(
    http: &reqwest::Client,
    base: &str,
    tokens: &dyn TokenSource,
    email: &str,
    sources: ContactSources,
) -> Result<Option<ContactPhoto>, ProviderError> {
    let base = base.trim_end_matches('/');
    let image = "image/*";
    if sources.contacts {
        let filter = format!("emailAddresses/any(a:a/address eq {})", odata_str(email));
        let q = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("$filter", &filter)
            .append_pair("$select", "id")
            .append_pair("$top", "1")
            .finish();
        if let Some(body) = get(http, tokens, &format!("{base}/me/contacts?{q}"), "application/json").await?
            && let Ok(list) = serde_json::from_slice::<GraphList>(&body)
            && let Some(c) = list.value.into_iter().next()
            && let Some(bytes) =
                get(http, tokens, &format!("{base}/me/contacts/{}/photo/$value", path_seg(&c.id)), image).await?
            && !bytes.is_empty()
        {
            return Ok(Some(ContactPhoto::Bytes(bytes.to_vec())));
        }
    }
    if sources.directory
        && let Some(bytes) = get(http, tokens, &format!("{base}/users/{}/photo/$value", path_seg(email)), image).await?
        && !bytes.is_empty()
    {
        return Ok(Some(ContactPhoto::Bytes(bytes.to_vec())));
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::AccessToken;
    use async_trait::async_trait;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use wiremock::matchers::{header, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[derive(Default)]
    struct Tokens {
        invalidated: AtomicUsize,
    }

    #[async_trait]
    impl TokenSource for Tokens {
        async fn access_token(&self) -> Result<AccessToken, ProviderError> {
            Ok(AccessToken { token: "tok".into(), expires_at: i64::MAX })
        }
        async fn invalidate(&self) {
            self.invalidated.fetch_add(1, Ordering::SeqCst);
        }
    }

    fn person(email: &str, photos: serde_json::Value) -> serde_json::Value {
        json!({"person": {"emailAddresses": [{"value": email}], "photos": photos}})
    }

    #[test]
    fn google_picks_a_real_photo_of_the_exact_address() {
        let body = json!({"results": [
            person("someone-else@example.org", json!([{"url": "https://lh3.googleusercontent.com/other"}])),
            person("Ada@Example.org", json!([
                {"url": "https://lh3.googleusercontent.com/letter-a", "default": true},
                {"url": "https://lh3.googleusercontent.com/secondary"},
                {"url": "https://lh3.googleusercontent.com/primary", "metadata": {"primary": true}},
            ])),
        ]})
        .to_string();
        assert_eq!(
            pick_google_photo(body.as_bytes(), "ada@example.org").as_deref(),
            Some("https://lh3.googleusercontent.com/primary")
        );
        // Only a generated letter tile: no photo.
        let tile = json!({"results": [person("ada@example.org", json!([
            {"url": "https://lh3.googleusercontent.com/letter-a", "default": true}
        ]))]})
        .to_string();
        assert_eq!(pick_google_photo(tile.as_bytes(), "ada@example.org"), None);
        // A prefix match from the search is not the sender.
        let near = json!({"results": [person("ada@example.org.evil", json!([{"url": "https://x/y"}]))]}).to_string();
        assert_eq!(pick_google_photo(near.as_bytes(), "ada@example.org"), None);
        // Non-https URLs are dropped.
        let http = json!({"results": [person("ada@example.org", json!([{"url": "http://x/y"}]))]}).to_string();
        assert_eq!(pick_google_photo(http.as_bytes(), "ada@example.org"), None);
        assert_eq!(pick_google_photo(b"not json", "ada@example.org"), None);
    }

    #[tokio::test]
    async fn google_searches_saved_then_other_contacts_with_a_warmup() {
        let server = MockServer::start().await;
        for m in ["people:searchContacts", "otherContacts:search"] {
            Mock::given(method("GET"))
                .and(path(format!("/v1/{m}")))
                .and(query_param("query", ""))
                .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
                .expect(1)
                .mount(&server)
                .await;
        }
        Mock::given(method("GET"))
            .and(path("/v1/people:searchContacts"))
            .and(query_param("query", "bob@example.org"))
            .and(query_param("readMask", "emailAddresses,photos"))
            .and(header("authorization", "Bearer tok"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
            // Empty straight after the warmup: asked once more after the settle pause.
            .expect(2)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1/otherContacts:search"))
            .and(query_param("query", "bob@example.org"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"results": [
                person("bob@example.org", json!([{"url": "https://lh3.googleusercontent.com/bob=s100"}]))
            ]})))
            .expect(1)
            .mount(&server)
            .await;
        let mut c = PeopleClient::new(reqwest::Client::new(), &server.uri(), Arc::new(Tokens::default()));
        c.settle = Duration::ZERO;
        let all = ContactSources { contacts: true, other_contacts: true, directory: false };
        assert_eq!(
            c.photo("bob@example.org", all).await.unwrap(),
            Some(ContactPhoto::Url("https://lh3.googleusercontent.com/bob=s100".into()))
        );
        // Without the grants nothing is asked.
        assert_eq!(c.photo("bob@example.org", ContactSources::default()).await.unwrap(), None);
        server.verify().await;
    }

    #[tokio::test]
    async fn a_cold_batch_retries_every_empty_search_after_the_shared_warmup() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/people:searchContacts"))
            .and(query_param("query", ""))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
            .expect(1)
            .mount(&server)
            .await;
        for email in ["ada@example.org", "bob@example.org"] {
            Mock::given(method("GET"))
                .and(query_param("query", email))
                .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
                .up_to_n_times(1)
                .expect(1)
                .mount(&server)
                .await;
            Mock::given(method("GET"))
                .and(query_param("query", email))
                .respond_with(ResponseTemplate::new(200).set_body_json(json!({"results": [
                    person(email, json!([{"url": "https://lh3.googleusercontent.com/example"}]))
                ]})))
                .expect(1)
                .mount(&server)
                .await;
        }
        let mut c = PeopleClient::new(reqwest::Client::new(), &server.uri(), Arc::new(Tokens::default()));
        c.settle = Duration::ZERO;
        let saved = ContactSources { contacts: true, ..ContactSources::default() };
        let (ada, bob) = tokio::join!(c.photo("ada@example.org", saved), c.photo("bob@example.org", saved));
        assert!(ada.unwrap().is_some());
        assert!(bob.unwrap().is_some());
        server.verify().await;
    }

    #[tokio::test]
    async fn a_missing_permission_is_no_photo_not_reauth() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/people:searchContacts"))
            .respond_with(ResponseTemplate::new(403).set_body_json(json!({"error": {"status": "PERMISSION_DENIED"}})))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1/otherContacts:search"))
            .respond_with(ResponseTemplate::new(401))
            .mount(&server)
            .await;
        let tokens = Arc::new(Tokens::default());
        let mut c = PeopleClient::new(reqwest::Client::new(), &server.uri(), tokens.clone());
        c.settle = Duration::ZERO;
        let all = ContactSources { contacts: true, other_contacts: true, directory: false };
        assert_eq!(c.photo("bob@example.org", all).await.unwrap(), None);
        // 401 and 403 are each retried once with a fresh token (the grant may be newer than the token).
        assert!(tokens.invalidated.load(Ordering::SeqCst) >= 2);
    }

    #[tokio::test]
    async fn the_search_cache_is_warmed_again_after_a_while() {
        // Google's search only sees contacts saved before the last warmup (D-140: a contact saved after the
        // worker's first warmup was never found).
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/people:searchContacts"))
            .and(query_param("query", ""))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
            .expect(2)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1/people:searchContacts"))
            .and(query_param("query", "bob@example.org"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
            // 2 after the first warmup (empty, asked again), 1 while warm, 2 after the second warmup.
            .expect(5)
            .mount(&server)
            .await;
        let mut c = PeopleClient::new(reqwest::Client::new(), &server.uri(), Arc::new(Tokens::default()));
        c.settle = Duration::ZERO;
        let saved = ContactSources { contacts: true, ..ContactSources::default() };
        assert_eq!(c.photo("bob@example.org", saved).await.unwrap(), None);
        assert_eq!(c.photo("bob@example.org", saved).await.unwrap(), None, "warm: no second warmup");
        let stale = Instant::now().checked_sub(WARMUP_EVERY).unwrap();
        *c.warm_contacts.lock().await = Some(stale);
        assert_eq!(c.photo("bob@example.org", saved).await.unwrap(), None);
        server.verify().await;
    }

    #[tokio::test]
    async fn rate_limits_surface() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(429).insert_header("retry-after", "7"))
            .mount(&server)
            .await;
        let err = graph_photo(
            &reqwest::Client::new(),
            &server.uri(),
            &Tokens::default(),
            "x@contoso.com",
            ContactSources { directory: true, ..ContactSources::default() },
        )
        .await
        .unwrap_err();
        assert_eq!(
            err,
            ProviderError::RateLimited { retry_after: Some(Duration::from_secs(7)), scope: LimitScope::Account }
        );
        let c = PeopleClient::new(reqwest::Client::new(), &server.uri(), Arc::new(Tokens::default()));
        let saved = ContactSources { contacts: true, ..ContactSources::default() };
        assert_eq!(c.photo("ada@example.org", saved).await.unwrap_err(), err);
        assert!(c.warm_contacts.lock().await.is_none(), "a failed warmup must not mark the cache warm");
    }

    #[tokio::test]
    async fn graph_reads_personal_contacts_then_the_organisation() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1.0/me/contacts"))
            .and(query_param("$filter", "emailAddresses/any(a:a/address eq 'o''brien@contoso.com')"))
            .and(query_param("$select", "id"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"value": [{"id": "AAMk=="}]})))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1.0/me/contacts/AAMk%3D%3D/photo/$value"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(b"\xff\xd8\xffcontact".to_vec()))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1.0/me/contacts"))
            .and(query_param("$filter", "emailAddresses/any(a:a/address eq 'lee@contoso.com')"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"value": []})))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1.0/users/lee%40contoso.com/photo/$value"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(b"\x89PNGdirectory".to_vec()))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1.0/users/nobody%40contoso.com/photo/$value"))
            .respond_with(ResponseTemplate::new(404))
            .mount(&server)
            .await;
        let base = format!("{}/v1.0", server.uri());
        let http = reqwest::Client::new();
        let t = Tokens::default();
        let both = ContactSources { contacts: true, other_contacts: false, directory: true };
        assert_eq!(
            graph_photo(&http, &base, &t, "o'brien@contoso.com", both).await.unwrap(),
            Some(ContactPhoto::Bytes(b"\xff\xd8\xffcontact".to_vec()))
        );
        assert_eq!(
            graph_photo(&http, &base, &t, "lee@contoso.com", both).await.unwrap(),
            Some(ContactPhoto::Bytes(b"\x89PNGdirectory".to_vec()))
        );
        // Personal accounts have no directory grant: the organisation is never asked.
        let personal = ContactSources { contacts: false, other_contacts: false, directory: false };
        assert_eq!(graph_photo(&http, &base, &t, "lee@contoso.com", personal).await.unwrap(), None);
        let dir = ContactSources { directory: true, ..ContactSources::default() };
        assert_eq!(graph_photo(&http, &base, &t, "nobody@contoso.com", dir).await.unwrap(), None);
        assert!(!format!("{:?}", ContactPhoto::Url("https://secret".into())).contains("secret"));
    }
}
