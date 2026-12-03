//! Sender avatars (DECISIONS D-140): `POST /v1/avatars` answers, for up to 50 sender addresses, a signed
//! image URL or `null`; `GET /v1/av/{token}` serves the PNG. The service itself is `crate::avatars`.
//!
//! Order per address: the contact photo from the first of the user's accounts that has one (only with
//! `prefs.contactPhotos` on and the account's extra scopes granted), then the sender domain's logo (BIMI,
//! then the favicon; never for consumer mail domains), else `null` (the client draws initials).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use akatsuki_core::convex::GrantedScope;
use akatsuki_core::convex::worker::{UserContext, UserContextArgs};
use akatsuki_core::ids::AccountId;
use akatsuki_core::time::{SECOND_MS, now_ms};
use akatsuki_core::wire::ErrorCode;
use akatsuki_core::wire::worker::{AVATARS_MAX_EMAILS, Avatar, AvatarKind, AvatarsRequest, AvatarsResponse};
use akatsuki_providers::contacts::{ContactPhoto, ContactSources};
use axum::extract::{Path, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use futures::StreamExt as _;
use futures::stream::FuturesUnordered;

use super::{Services, convex_api_error, public_base, services};
use crate::avatars::{
    CacheKey, Claims, NO_PHOTO_TTL, PHOTO_TTL, Source, TokenKeys, domains, photo_png, url_expiry, user_hash,
};
use crate::http::{ApiError, ApiJson, AppState, CurrentUser};

/// Time a whole `POST /v1/avatars` may take; addresses not resolved by then are `null` (not cached).
pub const REQUEST_BUDGET: Duration = Duration::from_secs(15);
/// Time one provider contact lookup may take.
pub const PHOTO_LOOKUP_TIMEOUT: Duration = Duration::from_secs(8);

fn keys(state: &AppState) -> Result<TokenKeys, ApiError> {
    state.config.img_proxy_key.as_ref().map(|k| TokenKeys::derive(&k.0)).ok_or_else(|| {
        ApiError::with_message(ErrorCode::ProviderUnavailable, "IMG_PROXY_KEY is not configured on this server.")
    })
}

/// The pref and granted scopes, at most [`crate::avatars::CONTEXT_TTL`] old.
async fn context(svc: &Services, user_id: &str) -> Result<UserContext, ApiError> {
    if let Some(c) = svc.avatars.cached_context(user_id) {
        return Ok(c);
    }
    let c = svc
        .api
        .user_context(&UserContextArgs { user_id: user_id.to_owned() })
        .await
        .map_err(|e| convex_api_error(&e))?;
    svc.avatars.remember_context(user_id, &c);
    Ok(c)
}

fn sources_of(scopes: &[GrantedScope]) -> ContactSources {
    ContactSources {
        contacts: scopes.contains(&GrantedScope::Contacts),
        other_contacts: scopes.contains(&GrantedScope::OtherContacts),
        directory: scopes.contains(&GrantedScope::Directory),
    }
}

/// Accounts whose contacts may be searched for this user, in the user's order.
fn photo_accounts(ctx: &UserContext) -> Vec<(AccountId, ContactSources)> {
    if !ctx.prefs.contact_photos {
        return vec![];
    }
    ctx.account_ids.iter().map(|a| (a.clone(), sources_of(ctx.scopes_of(a)))).filter(|(_, s)| s.any()).collect()
}

/// One account's photo of one address (cached [`PHOTO_TTL`], "no photo" [`NO_PHOTO_TTL`]; failures are not
/// cached).
async fn account_photo(
    svc: &Services,
    user_id: &str,
    account: &AccountId,
    sources: ContactSources,
    email: &str,
) -> Option<Arc<Vec<u8>>> {
    // Only the account's own actor holds its tokens; another user's account never matches (checked before
    // the cache, so a cached photo is never served across users either).
    let handle = svc.registry.get(account).filter(|h| h.user_id() == user_id)?;
    let key = CacheKey::Photo(account.as_str().to_owned(), email.to_owned());
    if let Some(hit) = svc.avatars.cache.get(&key) {
        return hit;
    }
    let _permit = svc.avatars.gate.acquire().await.ok()?;
    let found = tokio::time::timeout(PHOTO_LOOKUP_TIMEOUT, handle.provider.contact_photo(email, sources)).await;
    // Each uncached lookup logs its outcome (never the address).
    let outcome = |o: &str| tracing::info!(account = %account.as_str(), outcome = o, "contact photo");
    let had_photo = matches!(found, Ok(Ok(Some(_))));
    let png = match found {
        Ok(Ok(Some(ContactPhoto::Bytes(b)))) => photo_png(b).await,
        Ok(Ok(Some(ContactPhoto::Url(url)))) => {
            // Google's photo host, through the SSRF-guarded client (no token is sent).
            let f = match svc.fetcher.get(&url, "image/*", crate::avatars::IMAGE_MAX_BYTES).await {
                Ok(f) => f,
                Err(_) => {
                    outcome("fetch_failed");
                    return None;
                }
            };
            if f.status != 200 {
                tracing::info!(account = %account.as_str(), outcome = "fetch_failed", status = f.status, "contact photo");
                return None;
            }
            photo_png(f.body).await
        }
        Ok(Ok(None)) => {
            outcome("no_match");
            None
        }
        // Rate limits, outages and timeouts: answer without a photo now, ask again next time.
        _ => {
            outcome("error");
            return None;
        }
    };
    if png.is_some() {
        outcome("found");
    } else if had_photo {
        outcome("decode_failed");
    }
    svc.avatars.cache.put(key, png.clone(), if png.is_some() { PHOTO_TTL } else { NO_PHOTO_TTL });
    png
}

/// The first account (in the user's order) that has a photo of `email`.
async fn photo(
    svc: &Services,
    user_id: &str,
    accounts: &[(AccountId, ContactSources)],
    email: &str,
) -> Option<AccountId> {
    for (account, sources) in accounts {
        if account_photo(svc, user_id, account, *sources, email).await.is_some() {
            return Some(account.clone());
        }
    }
    None
}

/// `POST /v1/avatars`.
pub async fn lookup(
    State(state): State<AppState>,
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    ApiJson(body): ApiJson<AvatarsRequest>,
) -> Result<Response, ApiError> {
    if body.emails.len() > AVATARS_MAX_EMAILS {
        return Err(ApiError::with_message(ErrorCode::InvalidArgument, "Ask for at most 50 addresses at once."));
    }
    let svc = services(&state.services)?;
    let keys = keys(&state)?;
    let base = public_base(&state.config)?.trim_end_matches('/').to_owned();
    // One context read (cached briefly) serves the entitlement check and the photo settings.
    let ctx = context(svc, &user.user_id).await?;
    if !ctx.entitlement.hosted_sync {
        return Err(ApiError::new(ErrorCode::NotEntitled));
    }
    // Requested keys as sent (trimmed, lowercase); invalid addresses answer `null`.
    let requested: Vec<(String, Option<String>)> = body
        .emails
        .iter()
        .map(|e| {
            let key = e.trim().to_lowercase();
            let valid = domains::normalize_email(&key);
            (key, valid)
        })
        .collect();
    let unique: Vec<String> = {
        let mut seen = HashSet::new();
        requested.iter().filter_map(|(_, v)| v.clone()).filter(|e| seen.insert(e.clone())).collect()
    };
    svc.limits.avatars(&user.user_id, u32::try_from(unique.len()).unwrap_or(u32::MAX))?;
    let accounts = photo_accounts(&ctx);
    let h = user_hash(&user.user_id);
    let exp = url_expiry(now_ms());
    let deadline = tokio::time::Instant::now() + REQUEST_BUDGET;

    // Photos first (per address), then logos (per domain) for the addresses without one.
    let mut found: HashMap<String, Source> = HashMap::new();
    if !accounts.is_empty() {
        let mut tasks: FuturesUnordered<_> = unique
            .iter()
            .map(|email| {
                let accounts = &accounts;
                let user_id = user.user_id.as_str();
                async move { (email.clone(), photo(svc, user_id, accounts, email).await) }
            })
            .collect();
        while let Ok(Some((email, account))) = tokio::time::timeout_at(deadline, tasks.next()).await {
            if let Some(a) = account {
                found.insert(
                    email.clone(),
                    Source::Photo { u: user.user_id.clone(), a: a.as_str().to_owned(), e: email },
                );
            }
        }
    }
    let domains_needed: Vec<String> = {
        let mut seen = HashSet::new();
        unique
            .iter()
            .filter(|e| !found.contains_key(*e))
            .filter_map(|e| domains::email_domain(e))
            .filter(|d| !domains::is_consumer(d))
            .filter(|d| seen.insert(d.clone()))
            .collect()
    };
    let mut logos: HashSet<String> = HashSet::new();
    {
        let mut tasks: FuturesUnordered<_> = domains_needed
            .iter()
            .map(|d| async move { (d.clone(), svc.avatars.logo(&svc.fetcher, d).await.is_some()) })
            .collect();
        while let Ok(Some((d, ok))) = tokio::time::timeout_at(deadline, tasks.next()).await {
            if ok {
                logos.insert(d);
            }
        }
    }
    for email in &unique {
        if found.contains_key(email) {
            continue;
        }
        if let Some(d) = domains::email_domain(email).filter(|d| logos.contains(d)) {
            found.insert(email.clone(), Source::Logo { d });
        }
    }

    // Outcome counts only (never addresses), so a missing photo can be told apart from a skipped lookup.
    let photos = found.values().filter(|s| matches!(s, Source::Photo { .. })).count();
    tracing::info!(
        user = %user.user_id,
        asked = unique.len(),
        photo_accounts = accounts.len(),
        photos,
        logos = found.len() - photos,
        "avatars"
    );
    let mut avatars: BTreeMap<String, Option<Avatar>> = BTreeMap::new();
    for (key, valid) in requested {
        let avatar = valid.and_then(|e| found.get(&e)).and_then(|src| {
            let kind = match src {
                Source::Photo { .. } => AvatarKind::Photo,
                Source::Logo { .. } => AvatarKind::Logo,
            };
            let token = keys.seal(&Claims { v: 1, h: h.clone(), src: src.clone(), exp })?;
            Some(Avatar { kind, url: format!("{base}/v1/av/{token}") })
        });
        avatars.insert(key, avatar);
    }
    Ok(Json(AvatarsResponse { avatars }).into_response())
}

/// `GET /v1/av/{token}`: the PNG a token names, while it is valid, the pref still allows it (photos), and
/// the picture can be produced. No auth header: the token is the capability.
pub async fn image(State(state): State<AppState>, Path(token): Path<String>) -> Result<Response, ApiError> {
    let not_found = || ApiError::new(ErrorCode::NotFound);
    let keys = state.config.img_proxy_key.as_ref().map(|k| TokenKeys::derive(&k.0)).ok_or_else(not_found)?;
    let now = now_ms();
    let claims = keys.open(&token, now).ok_or_else(not_found)?;
    let svc = services(&state.services)?;
    if !svc.img_allowed(&format!("av:{}", claims.h)) {
        return Err(ApiError::new(ErrorCode::RateLimited).retry_after(10_000));
    }
    let png = match &claims.src {
        Source::Logo { d } => {
            if domains::is_consumer(d) {
                return Err(not_found());
            }
            svc.avatars.logo(&svc.fetcher, d).await
        }
        Source::Photo { u, a, e } => {
            // Turning the pref off (or losing the grant, or removing the account) stops photos at once,
            // even for URLs already handed out.
            let ctx = context(svc, u).await.map_err(|_| not_found())?;
            let account = AccountId::from(a.as_str());
            let Some((_, sources)) = photo_accounts(&ctx).into_iter().find(|(id, _)| *id == account) else {
                return Err(not_found());
            };
            account_photo(svc, u, &account, sources, e).await
        }
    };
    let png = png.ok_or_else(not_found)?;
    let max_age = ((claims.exp - now) / SECOND_MS).clamp(0, 7 * 86_400);
    let mut resp = (StatusCode::OK, png.as_ref().clone()).into_response();
    let h = resp.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("image/png"));
    if let Ok(v) = HeaderValue::from_str(&format!("private, max-age={max_age}")) {
        h.insert(header::CACHE_CONTROL, v);
    }
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    Ok(resp)
}
