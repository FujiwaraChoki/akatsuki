//! Runs the shared mail-model fixtures (`packages/mail-model/fixtures/*.json`, ARCHITECTURE §1.7).
//! The TypeScript side (`convex/lib/model.ts` until `packages/mail-model` exists, D-126) runs the same
//! files in `convex/test/fixtures.test.ts`.

use std::path::PathBuf;

use serde_json::{Value, json};

use super::Addr;
use super::apply_ops::{ApplyContext, Effect, Visible, apply_ops};
use super::home::{HomeContext, HomeFacts, build_home, home_entry, home_rest_category};
use super::label_key::{LabelKey, SplitKey, parse_label_key};
use super::rules::{RuleSubject, match_rule};
use crate::convex::{Rule, ThreadAction, TriageCategory};

fn fixture(name: &str) -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packages/mail-model/fixtures").join(name);
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn cases(fx: &Value) -> &Vec<Value> {
    fx["cases"].as_array().expect("cases")
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().map(|s| s.as_str().unwrap().to_owned()).collect()).unwrap_or_default()
}

/// The fixture's JSON shape of a parsed key (`ParsedLabelKey` in TypeScript).
fn parsed_json(k: &LabelKey) -> Value {
    match k {
        LabelKey::Sys(role) => json!({"kind": "sys", "role": role.as_str()}),
        LabelKey::User(id) => json!({"kind": "user", "labelId": id}),
        LabelKey::Split(SplitKey::Other) => json!({"kind": "split", "splitId": "other"}),
        LabelKey::Split(SplitKey::Split(id)) => json!({"kind": "split", "splitId": id}),
    }
}

#[test]
fn label_keys() {
    let fx = fixture("label-keys.json");
    for case in cases(&fx) {
        let input = case["input"].as_str().unwrap();
        let got = parse_label_key(input).map(|k| parsed_json(&k)).unwrap_or(Value::Null);
        assert_eq!(got, case["parsed"], "{input:?}");
        // Display round-trips every valid key.
        if let Ok(k) = parse_label_key(input) {
            assert_eq!(k.to_string(), input);
        }
    }
    assert!(cases(&fx).len() >= 30);
}

#[test]
fn apply_ops_cases() {
    let fx = fixture("apply-ops.json");
    for case in cases(&fx) {
        let name = case["name"].as_str().unwrap();
        let ctx = match case["provider"].as_str().unwrap() {
            "gmail" => ApplyContext::gmail(),
            _ => ApplyContext::folders(strings(&case["exclusiveLabelIds"])),
        };
        let actions: Vec<ThreadAction> = serde_json::from_value(case["actions"].clone()).unwrap();
        let synced = strings(&case["synced"]);
        let visible = apply_ops(&synced, &actions, &ctx);
        let expected: Visible = serde_json::from_value(case["expected"].clone()).unwrap();
        assert_eq!(visible, expected, "{name}");
        let start = apply_ops(&synced, [], &ctx);
        let effect: Effect = serde_json::from_value(case["effect"].clone()).unwrap();
        assert_eq!(Effect::between(&start, &visible), effect, "{name} effect");
    }
    assert!(cases(&fx).len() >= 20);
}

#[test]
fn rules_cases() {
    let fx = fixture("rules.json");
    for case in cases(&fx) {
        let name = case["name"].as_str().unwrap();
        let rule: Rule = serde_json::from_value(case["rule"].clone()).unwrap();
        let f = &case["facts"];
        let from = f["fromEmail"].as_str().map(|e| Addr { name: None, email: e.to_owned() });
        let participants: Vec<Addr> =
            strings(&f["participants"]).into_iter().map(|email| Addr { name: None, email }).collect();
        let label_keys = strings(&f["labelKeys"]);
        let triage_category: Option<TriageCategory> =
            f.get("triage").filter(|t| !t.is_null()).map(|t| serde_json::from_value(t["category"].clone()).unwrap());
        let needs_reply = f.get("triage").and_then(|t| t["needsReply"].as_bool());
        let vip = f["vip"].as_bool().unwrap();
        let subject = RuleSubject {
            last_from: from.as_ref(),
            participants: &participants,
            label_keys: &label_keys,
            triage_category,
            needs_reply,
            is_bulk: f["isBulk"].as_bool().unwrap(),
            list_id: f["listId"].as_str(),
            subject: f["subject"].as_str().unwrap(),
            account_id: f["accountId"].as_str().unwrap(),
        };
        let got = match_rule(&rule, &subject, &|_| vip);
        assert_eq!(got, case["expected"].as_bool().unwrap(), "{name}");
    }
    assert!(cases(&fx).len() >= 30);
}

/// A thread of `home.json`, owned (the fixture's JSON shape of `HomeFacts`).
struct HomeThread {
    label_keys: Vec<String>,
    last_from: Option<String>,
    last_message_at: i64,
    unread_count: u32,
    is_bulk: bool,
    triage: Option<(TriageCategory, bool)>,
    snoozed_until: Option<i64>,
    returned_at: Option<i64>,
}

impl HomeThread {
    fn from_json(v: &Value) -> Self {
        Self {
            label_keys: strings(&v["labelKeys"]),
            last_from: v["lastFrom"]["email"].as_str().map(str::to_owned),
            last_message_at: v["lastMessageAt"].as_i64().unwrap(),
            unread_count: v["unreadCount"].as_u64().unwrap() as u32,
            is_bulk: v["isBulk"].as_bool().unwrap(),
            triage: v.get("triage").map(|t| {
                (
                    TriageCategory::from_name(t["category"].as_str().unwrap()).unwrap(),
                    t["needsReply"].as_bool().unwrap(),
                )
            }),
            snoozed_until: v["snoozedUntil"].as_i64(),
            returned_at: v["returnedAt"].as_i64(),
        }
    }

    fn facts(&self) -> HomeFacts<'_> {
        HomeFacts {
            label_keys: &self.label_keys,
            last_from: self.last_from.as_deref(),
            last_message_at: self.last_message_at,
            unread_count: self.unread_count,
            is_bulk: self.is_bulk,
            triage: self.triage,
            snoozed_until: self.snoozed_until,
            returned_at: self.returned_at,
        }
    }
}

#[test]
fn home_cases() {
    let fx = fixture("home.json");
    let ctx = HomeContext {
        day_start: fx["ctx"]["dayStart"].as_i64().unwrap(),
        my_emails: strings(&fx["ctx"]["myEmails"]).into_iter().collect(),
        vips: strings(&fx["ctx"]["vips"]).into_iter().collect(),
    };
    for case in cases(&fx) {
        let name = case["name"].as_str().unwrap();
        let t = HomeThread::from_json(&case["thread"]);
        let got = home_entry(&t.facts(), &ctx).map(|e| serde_json::to_value(e).unwrap()).unwrap_or(Value::Null);
        assert_eq!(got, case["expected"], "{name}");
        if case["expected"].is_null() {
            let rest = home_rest_category(&t.facts(), &ctx).map(|c| json!(c)).unwrap_or(Value::Null);
            assert_eq!(rest, case.get("rest").cloned().unwrap_or(Value::Null), "{name} (rest)");
        }
    }
    assert!(cases(&fx).len() >= 20);

    let threads: Vec<HomeThread> =
        fx["build"]["threads"].as_array().unwrap().iter().map(HomeThread::from_json).collect();
    let ids: Vec<&str> = fx["build"]["threads"].as_array().unwrap().iter().map(|t| t["id"].as_str().unwrap()).collect();
    let facts: Vec<HomeFacts<'_>> = threads.iter().map(HomeThread::facts).collect();
    let (items, rest) = build_home(&facts, &ctx);
    let order: Vec<&str> = items.iter().map(|(i, _)| ids[*i]).collect();
    let sections: Vec<Value> = items.iter().map(|(_, e)| serde_json::to_value(e.section).unwrap()).collect();
    assert_eq!(json!(order), fx["build"]["expected"]["order"]);
    assert_eq!(json!(sections), fx["build"]["expected"]["sections"]);
    assert_eq!(json!(rest), fx["build"]["expected"]["rest"]);
}

#[test]
fn markdown_cases() {
    let fx = fixture("markdown.json");
    assert!(cases(&fx).len() >= 40);
    for c in cases(&fx) {
        let name = c["name"].as_str().unwrap();
        let got = super::markdown::markdown_to_html(c["md"].as_str().unwrap());
        assert_eq!(got, c["html"].as_str().unwrap(), "{name}");
    }
}

#[test]
fn home_why_cases() {
    let fx = fixture("home.json");
    let now = fx["why"]["now"].as_i64().unwrap();
    for c in fx["why"]["cases"].as_array().unwrap() {
        let reason: super::home::HomeReason = serde_json::from_value(c["reason"].clone()).unwrap();
        let got = super::home::home_why(reason, c["at"].as_i64().unwrap(), now);
        assert_eq!(got, c["expected"].as_str().unwrap());
    }
}

#[test]
fn verification_codes() {
    let fx = fixture("verification-codes.json");
    for case in cases(&fx) {
        let name = case["name"].as_str().unwrap();
        let got = super::codes::find_verification_code(
            case["subject"].as_str(),
            case["text"].as_str(),
            case["html"].as_str(),
        );
        assert_eq!(got.as_deref(), case["expected"].as_str(), "{name}");
    }
    assert!(cases(&fx).len() >= 20);
}
