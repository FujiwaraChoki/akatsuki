//! The Home brief (`brief` feature): its prompt variables and the mapping of its (possibly partial,
//! while streaming) answer back to threads. Rust twin of `briefAge`, `briefVars` and `briefResult` in
//! `packages/ai/src/features.ts`; the tests mirror `packages/ai/test/brief.test.ts`.

use std::collections::BTreeMap;

use jiff::Timestamp;
use jiff::tz::TimeZone;
use serde_json::{Map, Value};

use crate::AiError;
use crate::transcript::{TRIAGE_BATCH_MAX, TriageItem, render_triage_items};

/// Home brief items: at most this many, in screen order (the rest are left out of the brief).
pub const BRIEF_ITEMS_MAX: usize = TRIAGE_BATCH_MAX;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

/// One Home item as the brief takes it: headers and snippet, why it is on Home, and when.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct BriefItem {
    /// Headers and snippet (never body text).
    pub item: TriageItem,
    /// Why it is on Home: the snake_case `HomeReason` (`asked`, `vip`, …).
    pub reason: String,
    /// When the newest message arrived (or, for `returned`, when it came back), ms.
    pub at: i64,
}

/// "today", "yesterday", "N days ago": whole 24-hour periods between `at` and `now` (a time after
/// `now` counts as today).
pub fn brief_age(at: i64, now: i64) -> String {
    let days = (now - at).div_euclid(DAY_MS).max(0);
    match days {
        0 => "today".to_owned(),
        1 => "yesterday".to_owned(),
        n => format!("{n} days ago"),
    }
}

/// `YYYY-MM-DD` of `now_ms` in `timezone` (UTC when the zone is unknown).
fn day_in(now_ms: i64, timezone: &str) -> String {
    let zone = TimeZone::get(timezone).unwrap_or(TimeZone::UTC);
    Timestamp::from_millisecond(now_ms)
        .map(|ts| ts.to_zoned(zone).strftime("%Y-%m-%d").to_string())
        .unwrap_or_default()
}

/// `brief` vars: `items` is [`render_triage_items`] of the first [`BRIEF_ITEMS_MAX`] items, `reasons` one
/// line per item (`key: reason, age`), `today` in the user's zone. Also returns key → thread id.
pub fn brief_vars(
    items: &[BriefItem],
    user_name: &str,
    timezone: &str,
    now_ms: i64,
) -> Result<(Map<String, Value>, Vec<(String, String)>), AiError> {
    let items = &items[..items.len().min(BRIEF_ITEMS_MAX)];
    let triage: Vec<TriageItem> = items.iter().map(|i| i.item.clone()).collect();
    let (text, keys) = render_triage_items(&triage)?;
    let reasons = items
        .iter()
        .enumerate()
        .map(|(i, it)| format!("{}: {}, {}", i + 1, it.reason, brief_age(it.at, now_ms)))
        .collect::<Vec<_>>()
        .join("\n");
    let mut vars = Map::new();
    vars.insert("userName".into(), Value::String(user_name.to_owned()));
    vars.insert("today".into(), Value::String(day_in(now_ms, timezone)));
    vars.insert("reasons".into(), Value::String(reasons));
    vars.insert("items".into(), Value::String(text));
    Ok((vars, keys))
}

/// One piece of the brief; `thread_id` is set on names that link to an item.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BriefSegment {
    /// Text (segments join with no separator).
    pub text: String,
    /// The item it names, if any.
    pub thread_id: Option<String>,
}

/// The brief mapped back to threads.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Brief {
    /// The brief, as segments.
    pub segments: Vec<BriefSegment>,
    /// One line per item, by thread id.
    pub what: BTreeMap<String, String>,
}

impl Brief {
    /// The brief as plain text.
    pub fn text(&self) -> String {
        self.segments.iter().map(|s| s.text.as_str()).collect()
    }
}

/// Maps a (possibly partial, while streaming) brief object back to thread ids. Segments without text
/// are skipped and unknown keys unlink; items with unknown keys, without a `what`, or repeating a key
/// are dropped.
pub fn brief_result(keys: &[(String, String)], output: &Value) -> Brief {
    let thread = |k: &Value| k.as_str().and_then(|k| keys.iter().find(|(key, _)| key == k)).map(|(_, t)| t.clone());
    let mut out = Brief::default();
    for seg in output.get("brief").and_then(Value::as_array).into_iter().flatten() {
        let Some(text) = seg.get("text").and_then(Value::as_str).filter(|t| !t.is_empty()) else { continue };
        let thread_id = seg.get("key").and_then(thread);
        out.segments.push(BriefSegment { text: text.to_owned(), thread_id });
    }
    for it in output.get("items").and_then(Value::as_array).into_iter().flatten() {
        let (Some(id), Some(what)) = (it.get("key").and_then(thread), it.get("what").and_then(Value::as_str)) else {
            continue;
        };
        out.what.entry(id).or_insert_with(|| what.to_owned());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transcript::RenderAddr;
    use serde_json::json;

    const DAY: i64 = DAY_MS;

    fn now() -> i64 {
        "2026-12-02T10:00:00Z".parse::<Timestamp>().unwrap().as_millisecond()
    }

    fn item(thread_id: &str, reason: &str, at: i64) -> BriefItem {
        BriefItem {
            item: TriageItem {
                thread_id: thread_id.into(),
                from: Some(RenderAddr { name: Some("Mia Example".into()), email: "mia@example.com".into() }),
                to: vec![RenderAddr { name: None, email: "sam@example.org".into() }],
                subject: format!("Subject {thread_id}"),
                snippet: "Could you confirm by Friday?".into(),
                list_id: None,
                is_bulk: false,
                has_attachments: false,
            },
            reason: reason.into(),
            at,
        }
    }

    #[test]
    fn ages_in_whole_days() {
        let now = now();
        assert_eq!(brief_age(now - 5 * 3_600_000, now), "today");
        assert_eq!(brief_age(now - DAY - 1, now), "yesterday");
        assert_eq!(brief_age(now - 4 * DAY, now), "4 days ago");
        assert_eq!(brief_age(now + 1000, now), "today");
    }

    #[test]
    fn renders_triage_items_with_one_reason_line_per_key() {
        let now = now();
        let (vars, keys) =
            brief_vars(&[item("t1", "asked", now - 2 * DAY), item("t2", "vip", now)], "Sam", "UTC", now).unwrap();
        assert_eq!(vars["today"], "2026-12-02");
        assert_eq!(vars["reasons"], "1: asked, 2 days ago\n2: vip, today");
        assert!(vars["items"].as_str().unwrap().contains("key: 2\nfrom: Mia Example <mia@example.com>"));
        assert_eq!(vars["userName"], "Sam");
        assert_eq!(keys, vec![("1".to_owned(), "t1".to_owned()), ("2".to_owned(), "t2".to_owned())]);
    }

    #[test]
    fn keeps_only_the_first_items_and_dates_in_the_users_zone() {
        let now = now();
        let many: Vec<BriefItem> = (0..30).map(|i| item(&format!("t{i}"), "unanswered", now)).collect();
        let (vars, keys) = brief_vars(&many, "Sam", "Pacific/Kiritimati", now).unwrap();
        assert_eq!(keys.len(), BRIEF_ITEMS_MAX);
        assert_eq!(vars["reasons"].as_str().unwrap().lines().count(), BRIEF_ITEMS_MAX);
        assert_eq!(vars["today"], "2026-12-03", "UTC+14 is already tomorrow");
    }

    #[test]
    fn maps_keys_back_to_threads_and_tolerates_partial_objects() {
        let keys = vec![("1".to_owned(), "t1".to_owned()), ("2".to_owned(), "t2".to_owned())];
        let b = brief_result(
            &keys,
            &json!({
                "brief": [
                    {"text": "Two people are waiting on you. ", "key": null},
                    {"text": "Mia", "key": "1"},
                    null,
                    {"text": "x", "key": "9"}
                ],
                "items": [
                    {"key": "2", "what": "Kofi asks about Saturday."},
                    {"key": "2", "what": "dup"},
                    {"key": "1"},
                    {"key": "7", "what": "?"}
                ]
            }),
        );
        assert_eq!(
            b.segments,
            vec![
                BriefSegment { text: "Two people are waiting on you. ".into(), thread_id: None },
                BriefSegment { text: "Mia".into(), thread_id: Some("t1".into()) },
                BriefSegment { text: "x".into(), thread_id: None },
            ]
        );
        assert_eq!(b.what, BTreeMap::from([("t2".to_owned(), "Kofi asks about Saturday.".to_owned())]));
        assert_eq!(b.text(), "Two people are waiting on you. Miax");
        assert_eq!(brief_result(&keys, &Value::Null), Brief::default());
        assert_eq!(brief_result(&keys, &json!({"brief": [{"text": "Fo"}]})).segments.len(), 1, "a streamed prefix");
    }
}
