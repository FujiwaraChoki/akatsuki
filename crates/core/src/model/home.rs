//! Home (D-140): which inbox conversations need the user, and why. TypeScript twin:
//! `packages/mail-model/src/home.ts`; both run `packages/mail-model/fixtures/home.json`.
//!
//! First match wins, for an inbox thread that is not snoozed:
//! - `today`/`returned`: `returned_at` ≥ `day_start` (a snooze or reminder brought it back today);
//! - not on Home: the newest message is from the user;
//! - not on Home: the newest message is older than [`HOME_WINDOW_MS`] before `day_start`;
//! - `reply`/`asked`: triage says it needs a reply;
//! - `important`/`vip`: the sender is a VIP (address or `@domain`);
//! - triaged: `important`/`important` when the category is important and it is unread, else not on Home;
//! - `important`/`provider_important`: unread with `sys:important` (not triaged);
//! - `reply`/`unanswered`: unread, not bulk, with a sender (not triaged).

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::convex::{ThreadRow, TriageCategory};
use crate::time::UnixMs;

/// Conversations older than this (by their newest message) leave Home, except ones that came back today.
pub const HOME_WINDOW_MS: UnixMs = 14 * 24 * 60 * 60 * 1000;

/// A Home section, in screen order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HomeSection {
    /// "Waiting on you".
    Reply,
    /// "Important".
    Important,
    /// "Back today".
    Today,
}

/// Why a thread is on Home.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HomeReason {
    /// Triage: a person asked the user something.
    Asked,
    /// Not triaged: unread, direct, from a person.
    Unanswered,
    /// The sender is a VIP.
    Vip,
    /// Triage category `important`, unread.
    Important,
    /// The provider's own important flag, unread, not triaged.
    ProviderImportant,
    /// A snooze or reminder brought it back today.
    Returned,
}

/// Why a thread is on Home and where it goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HomeEntry {
    /// Section.
    pub section: HomeSection,
    /// Reason.
    pub reason: HomeReason,
}

/// What Home sees of a thread (a subset of [`ThreadRow`]).
#[derive(Clone, Copy, Debug)]
pub struct HomeFacts<'a> {
    /// Visible label keys.
    pub label_keys: &'a [String],
    /// Newest sender's address.
    pub last_from: Option<&'a str>,
    /// Newest message time.
    pub last_message_at: UnixMs,
    /// Unread messages.
    pub unread_count: u32,
    /// Bulk mail.
    pub is_bulk: bool,
    /// Triage category and needs-reply, when triaged.
    pub triage: Option<(TriageCategory, bool)>,
    /// Snoozed until.
    pub snoozed_until: Option<UnixMs>,
    /// Came back from a snooze or reminder at.
    pub returned_at: Option<UnixMs>,
}

impl<'a> From<&'a ThreadRow> for HomeFacts<'a> {
    fn from(t: &'a ThreadRow) -> Self {
        Self {
            label_keys: &t.label_keys,
            last_from: t.last_from.as_ref().map(|a| a.email.as_str()),
            last_message_at: t.last_message_at,
            unread_count: t.unread_count,
            is_bulk: t.is_bulk,
            triage: t.triage.as_ref().map(|x| (x.category, x.needs_reply)),
            snoozed_until: t.snoozed_until,
            returned_at: t.returned_at,
        }
    }
}

/// The user's side of the decision.
#[derive(Clone, Debug, Default)]
pub struct HomeContext {
    /// Start of the user's local day (ms).
    pub day_start: UnixMs,
    /// The user's own addresses, lowercased.
    pub my_emails: HashSet<String>,
    /// VIP senders: lowercased addresses and `@domain` entries.
    pub vips: HashSet<String>,
}

fn has(keys: &[String], key: &str) -> bool {
    keys.iter().any(|k| k == key)
}

fn snoozed(t: &HomeFacts<'_>) -> bool {
    t.snoozed_until.is_some() || has(t.label_keys, "sys:snoozed")
}

fn from_me(from: Option<&str>, ctx: &HomeContext) -> bool {
    from.is_some_and(|f| ctx.my_emails.contains(f))
}

/// The sender (address or `@domain`, exact domain) is a VIP.
pub fn is_vip(email: Option<&str>, vips: &HashSet<String>) -> bool {
    let Some(e) = email else { return false };
    let e = e.to_lowercase();
    let domain = e.rsplit_once('@').map_or("", |(_, d)| d);
    vips.contains(&e) || vips.contains(&format!("@{domain}"))
}

/// Why a thread is on Home, or `None` when it is not.
pub fn home_entry(t: &HomeFacts<'_>, ctx: &HomeContext) -> Option<HomeEntry> {
    let entry = |section, reason| Some(HomeEntry { section, reason });
    if !has(t.label_keys, "sys:inbox") || snoozed(t) {
        return None;
    }
    if t.returned_at.is_some_and(|r| r >= ctx.day_start) {
        return entry(HomeSection::Today, HomeReason::Returned);
    }
    let from = t.last_from.map(str::to_lowercase);
    if from_me(from.as_deref(), ctx) || t.last_message_at < ctx.day_start - HOME_WINDOW_MS {
        return None;
    }
    let unread = t.unread_count > 0;
    if t.triage.is_some_and(|(_, needs_reply)| needs_reply) {
        return entry(HomeSection::Reply, HomeReason::Asked);
    }
    if is_vip(from.as_deref(), &ctx.vips) {
        return entry(HomeSection::Important, HomeReason::Vip);
    }
    if let Some((category, _)) = t.triage {
        return (category == TriageCategory::Important && unread)
            .then_some(HomeEntry { section: HomeSection::Important, reason: HomeReason::Important });
    }
    if unread && has(t.label_keys, "sys:important") {
        return entry(HomeSection::Important, HomeReason::ProviderImportant);
    }
    if unread && !t.is_bulk && from.is_some() {
        return entry(HomeSection::Reply, HomeReason::Unanswered);
    }
    None
}

/// The `rest` bucket of a thread that is not on Home: its triage category name (`"other"` when not
/// triaged) when it is unread inbox mail from today that the user did not write last.
pub fn home_rest_category(t: &HomeFacts<'_>, ctx: &HomeContext) -> Option<&'static str> {
    if !has(t.label_keys, "sys:inbox") || t.unread_count == 0 || t.last_message_at < ctx.day_start || snoozed(t) {
        return None;
    }
    if from_me(t.last_from.map(str::to_lowercase).as_deref(), ctx) {
        return None;
    }
    Some(t.triage.map_or("other", |(c, _)| c.as_str()))
}

/// Home over a set of inbox threads: `(index into threads, entry)` in screen order, and the `rest` counts.
/// Within a section: reply oldest first, important newest first, today by when it came back, newest first;
/// ties keep the input order.
pub fn build_home(threads: &[HomeFacts<'_>], ctx: &HomeContext) -> (Vec<(usize, HomeEntry)>, BTreeMap<String, u32>) {
    let mut items = Vec::new();
    let mut rest = BTreeMap::new();
    for (i, t) in threads.iter().enumerate() {
        if let Some(e) = home_entry(t, ctx) {
            items.push((i, e));
        } else if let Some(c) = home_rest_category(t, ctx) {
            *rest.entry(c.to_owned()).or_insert(0) += 1;
        }
    }
    let key = |(i, e): &(usize, HomeEntry)| {
        let t = &threads[*i];
        let k = match e.section {
            HomeSection::Reply => t.last_message_at,
            HomeSection::Important => -t.last_message_at,
            HomeSection::Today => -t.returned_at.unwrap_or(0),
        };
        (e.section, k, *i)
    };
    items.sort_by_key(key);
    (items, rest)
}

const HOUR_MS: UnixMs = 60 * 60 * 1000;

/// "just now", "1 hour ago", "5 hours ago", "yesterday", "3 days ago" (TypeScript `homeAgo`).
pub fn home_ago(at: UnixMs, now: UnixMs) -> String {
    let d = (now - at).max(0);
    if d < HOUR_MS {
        return "just now".to_owned();
    }
    if d < 24 * HOUR_MS {
        let h = d / HOUR_MS;
        return if h == 1 { "1 hour ago".to_owned() } else { format!("{h} hours ago") };
    }
    let days = d / (24 * HOUR_MS);
    if days == 1 { "yesterday".to_owned() } else { format!("{days} days ago") }
}

/// The quiet line next to the sender on Home (same on every platform). `at` is the newest message's
/// time, or for `returned` the time it came back.
pub fn home_why(reason: HomeReason, at: UnixMs, now: UnixMs) -> String {
    match reason {
        HomeReason::Asked => format!("asked you {}", home_ago(at, now)),
        HomeReason::Unanswered => format!("wrote {}", home_ago(at, now)),
        HomeReason::Vip => "VIP".to_owned(),
        HomeReason::Important => "important".to_owned(),
        HomeReason::ProviderImportant => "marked important".to_owned(),
        HomeReason::Returned => format!("back {}", home_ago(at, now)),
    }
}
