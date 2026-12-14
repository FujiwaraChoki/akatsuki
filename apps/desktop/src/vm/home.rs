//! Home (D-140): the inbox conversations that need the user today, computed on this device from the
//! mirror with the shared rules in `akatsuki_core::model::home` (the web asks Convex `mail.home`, which
//! runs the TypeScript twin). This module adds what the desktop needs around them: the rows as drawn,
//! the local count sentence when AI is off, the "Also today" line, items handled from Home (folded into
//! "Handled" until undone) and the AI brief's state. Pure logic over the mirror; tested without a window.

use std::collections::{BTreeMap, HashSet};

use akatsuki_ai::brief::{Brief, BriefItem};
use akatsuki_ai::transcript::{RenderAddr, TriageItem};
use akatsuki_core::convex::client::SplitView;
use akatsuki_core::convex::schema::{Rule, RuleCond, RuleMatch};
use akatsuki_core::model::Addr;
use akatsuki_core::model::home::{
    HOME_WINDOW_MS, HomeContext, HomeFacts, HomeReason, HomeSection, build_home, home_why,
};
use akatsuki_core::store::{ListQuery, Store, StoreError};
use jiff::Timestamp;
use jiff::tz::TimeZone;

/// Inbox threads Home looks at, newest first (`HOME_SCAN` in `convex/mail.ts`).
pub const HOME_SCAN: usize = 400;

/// One conversation on Home, as drawn.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HomeItem {
    /// Thread.
    pub thread_id: String,
    /// Account.
    pub account_id: String,
    /// Section.
    pub section: HomeSection,
    /// Why it is here.
    pub reason: HomeReason,
    /// The time the why line counts from: the newest message, or when it came back.
    pub at: i64,
    /// Newest message time.
    pub last_message_at: i64,
    /// Newest sender.
    pub from: Option<Addr>,
    /// Unread.
    pub unread: bool,
    /// Subject.
    pub subject: String,
    /// Snippet of the newest message.
    pub snippet: String,
    /// `List-Id`.
    pub list_id: Option<String>,
    /// Bulk mail.
    pub is_bulk: bool,
    /// Attachments.
    pub has_attachments: bool,
}

impl HomeItem {
    /// The sender's display name (address when it has none).
    pub fn name(&self) -> String {
        match &self.from {
            Some(a) => a.name.as_deref().map(str::trim).filter(|n| !n.is_empty()).unwrap_or(&a.email).to_owned(),
            None => "(no sender)".to_owned(),
        }
    }

    /// The quiet line next to the name ("asked you 2 days ago").
    pub fn why(&self, now: i64) -> String {
        home_why(self.reason, self.at, now)
    }

    /// The headers and snippet the brief sees (never body text). `to` comes from the newest message.
    pub fn brief_item(&self, to: &[Addr]) -> BriefItem {
        BriefItem {
            item: TriageItem {
                thread_id: self.thread_id.clone(),
                from: self.from.as_ref().map(RenderAddr::from),
                to: to.iter().map(RenderAddr::from).collect(),
                subject: self.subject.clone(),
                snippet: self.snippet.clone(),
                list_id: self.list_id.clone(),
                is_bulk: self.is_bulk,
                has_attachments: self.has_attachments,
            },
            reason: reason_name(self.reason).to_owned(),
            at: self.at,
        }
    }
}

/// The snake_case wire name of a reason (`HomeReason` in `packages/mail-model`).
pub fn reason_name(r: HomeReason) -> &'static str {
    match r {
        HomeReason::Asked => "asked",
        HomeReason::Unanswered => "unanswered",
        HomeReason::Vip => "vip",
        HomeReason::Important => "important",
        HomeReason::ProviderImportant => "provider_important",
        HomeReason::Returned => "returned",
    }
}

/// A section's heading.
pub fn section_title(s: HomeSection) -> &'static str {
    match s {
        HomeSection::Reply => "Waiting on you",
        HomeSection::Important => "Important",
        HomeSection::Today => "Back today",
    }
}

/// Home: the items in screen order and today's other unread mail by triage category.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct HomeView {
    /// Items, by section then the shared order.
    pub items: Vec<HomeItem>,
    /// `rest` counts by triage category (`other` when not triaged).
    pub rest: BTreeMap<String, u32>,
}

/// Start of the local day of `now` in `tz` (ms).
pub fn day_start(now: i64, tz: &TimeZone) -> i64 {
    Timestamp::from_millisecond(now)
        .ok()
        .and_then(|ts| ts.to_zoned(tz.clone()).start_of_day().ok())
        .map_or(now, |z| z.timestamp().as_millisecond())
}

/// Splits whose rule only matches VIP senders (`vip = true` with `all`, or only VIP conditions with
/// `any`). Their threads' senders are VIPs.
fn vip_rule(rule: &Rule) -> bool {
    let vip = |c: &RuleCond| matches!(c, RuleCond::Vip { eq: true });
    match rule.r#match {
        RuleMatch::All => rule.conds.iter().any(vip),
        RuleMatch::Any => !rule.conds.is_empty() && rule.conds.iter().all(vip),
    }
}

/// The user's side of Home: their own addresses (accounts and send-as identities) and VIP senders.
///
/// The desktop has no list of `senderPrefs`; until it has one, VIPs are the senders of inbox threads the
/// server put in a VIP-only split (the default "VIP" split is `vip = true`), added in [`load`].
pub fn context(day_start: i64, my_emails: impl IntoIterator<Item = String>) -> HomeContext {
    HomeContext {
        day_start,
        my_emails: my_emails.into_iter().map(|e| e.trim().to_lowercase()).filter(|e| !e.is_empty()).collect(),
        vips: HashSet::new(),
    }
}

/// Builds Home from the mirror: the newest [`HOME_SCAN`] inbox threads of `account` (or every account)
/// through `build_home`. Visible state (this device's pending actions) counts, so an archived thread
/// leaves at once. Keep the conversation being read eligible for unread-only sections until the reader
/// closes. Otherwise marking it read on open would advance the reader and mark the next thread read too.
pub fn load(
    store: &Store,
    mut ctx: HomeContext,
    splits: &[SplitView],
    account: Option<&str>,
    reading: Option<&str>,
) -> Result<HomeView, StoreError> {
    let mut ids = store.list_ids(&ListQuery {
        label_key: Some("sys:inbox".into()),
        account_id: account.map(str::to_owned),
        unread_only: false,
    })?;
    ids.truncate(HOME_SCAN);
    let vip_splits: HashSet<&str> = splits.iter().filter(|s| vip_rule(&s.rule)).map(|s| s.label_key.as_str()).collect();
    let horizon = ctx.day_start - HOME_WINDOW_MS;
    let mut rows = Vec::new();
    'chunks: for chunk in ids.chunks(64) {
        for (s, t) in store.summaries_with_mirrors(chunk)? {
            // `sortAt` is max(lastMessageAt, returnedAt): past the window nothing further down can count.
            if s.sort_at < horizon {
                break 'chunks;
            }
            if t.split.as_deref().is_some_and(|k| vip_splits.contains(k))
                && let Some(f) = &t.last_from
            {
                ctx.vips.insert(f.email.to_lowercase());
            }
            rows.push((s, t));
        }
    }
    let facts: Vec<HomeFacts<'_>> = rows
        .iter()
        .map(|(s, t)| HomeFacts {
            label_keys: &s.label_keys,
            last_from: t.last_from.as_ref().map(|a| a.email.as_str()),
            last_message_at: t.last_message_at,
            unread_count: if s.unread || reading == Some(s.id.as_str()) { t.unread_count.max(1) } else { 0 },
            is_bulk: t.is_bulk,
            triage: t.triage.as_ref().map(|x| (x.category, x.needs_reply)),
            snoozed_until: t.snoozed_until,
            returned_at: t.returned_at,
        })
        .collect();
    let (entries, rest) = build_home(&facts, &ctx);
    let items = entries
        .into_iter()
        .map(|(i, e)| {
            let (s, t) = &rows[i];
            HomeItem {
                thread_id: s.id.clone(),
                account_id: s.account_id.clone(),
                section: e.section,
                reason: e.reason,
                at: if e.reason == HomeReason::Returned {
                    t.returned_at.unwrap_or(t.last_message_at)
                } else {
                    t.last_message_at
                },
                last_message_at: t.last_message_at,
                from: t.last_from.clone(),
                unread: s.unread,
                subject: t.subject.clone(),
                snippet: t.snippet.clone(),
                list_id: t.list_id.clone(),
                is_bulk: t.is_bulk,
                has_attachments: t.has_attachments,
            }
        })
        .collect();
    Ok(HomeView { items, rest })
}

/// "Good morning", "Good afternoon" or "Good evening" for a local hour.
pub fn greeting(hour: i8) -> &'static str {
    match hour {
        h if h < 12 => "Good morning",
        h if h < 18 => "Good afternoon",
        _ => "Good evening",
    }
}

/// The first word of a name.
pub fn first_name(name: &str) -> String {
    name.split_whitespace().next().unwrap_or("").to_owned()
}

fn count_of(items: &[HomeItem], section: HomeSection) -> usize {
    items.iter().filter(|i| i.section == section).count()
}

/// The sentence shown instead of the AI brief: "3 people are waiting on you. 2 important."
pub fn count_sentence(items: &[HomeItem]) -> String {
    if items.is_empty() {
        return "Nothing needs you right now.".to_owned();
    }
    let mut out = match count_of(items, HomeSection::Reply) {
        0 => "Nobody is waiting on you.".to_owned(),
        1 => "1 person is waiting on you.".to_owned(),
        n => format!("{n} people are waiting on you."),
    };
    let important = count_of(items, HomeSection::Important);
    if important > 0 {
        out.push_str(&format!(" {important} important."));
    }
    let back = count_of(items, HomeSection::Today);
    if back > 0 {
        out.push_str(&format!(" {back} back today."));
    }
    out
}

/// "4 updates", "1 newsletter", "2 other": the "Also today" parts, most first (then by name).
pub fn rest_parts(rest: &BTreeMap<String, u32>) -> Vec<String> {
    let mut parts: Vec<(&String, &u32)> = rest.iter().filter(|(_, n)| **n > 0).collect();
    parts.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
    parts
        .into_iter()
        .map(|(c, n)| {
            let (one, many) = match c.as_str() {
                "updates" => ("update", "updates"),
                "newsletters" => ("newsletter", "newsletters"),
                "promotions" => ("promotion", "promotions"),
                "receipts" => ("receipt", "receipts"),
                "notifications" => ("notification", "notifications"),
                "calendar" => ("calendar invite", "calendar invites"),
                "personal" => ("personal", "personal"),
                "important" => ("important", "important"),
                _ => ("other", "other"),
            };
            format!("{n} {}", if *n == 1 { one } else { many })
        })
        .collect()
}

/// What the user did to an item from Home.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HandledVerb {
    /// `e`: archived.
    Done,
    /// `h`: snoozed until tomorrow morning.
    Snoozed,
    /// Sent a reply from the inline box.
    Replied,
}

impl HandledVerb {
    /// How the Handled line names it.
    pub fn label(self) -> &'static str {
        match self {
            Self::Done => "done",
            Self::Snoozed => "snoozed until tomorrow",
            Self::Replied => "replied",
        }
    }
}

/// An item folded into "Handled".
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Handled {
    /// The item as it was.
    pub item: HomeItem,
    /// What happened.
    pub verb: HandledVerb,
    /// When (ms).
    pub at: i64,
}

/// The AI brief for a set of items.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct BriefState {
    /// The running request (`None` once done or failed).
    pub request: Option<u64>,
    /// The day it was written for (`YYYY-MM-DD`).
    pub day: String,
    /// Threads it covers.
    pub ids: Vec<String>,
    /// Key → thread id.
    pub keys: Vec<(String, String)>,
    /// The answer so far.
    pub brief: Brief,
    /// It failed (the local sentence and snippets show instead).
    pub failed: bool,
    /// The egress line of its route.
    pub egress: Option<String>,
}

/// Home's state in the workspace.
#[derive(Clone, Debug, Default)]
pub struct HomeVm {
    /// What is on Home now (handled items left out).
    pub view: HomeView,
    /// Handled from Home, newest first.
    pub handled: Vec<Handled>,
    /// The AI brief, when AI is on.
    pub brief: Option<BriefState>,
    /// The day the state is for.
    pub day_start: i64,
}

impl HomeVm {
    /// Replaces the view. A new day starts over. Items archived or snoozed from Home leave "Handled" when
    /// they are back on Home (undone here or elsewhere); replied ones stay folded until newer mail arrives.
    pub fn set_view(&mut self, mut view: HomeView, day_start: i64) {
        if day_start != self.day_start {
            self.day_start = day_start;
            self.handled.clear();
            self.brief = None;
        }
        self.handled.retain(|h| match view.items.iter().find(|i| i.thread_id == h.item.thread_id) {
            None => true,
            Some(i) => h.verb == HandledVerb::Replied && i.last_message_at <= h.at,
        });
        let folded: HashSet<&str> = self.handled.iter().map(|h| h.item.thread_id.as_str()).collect();
        view.items.retain(|i| !folded.contains(i.thread_id.as_str()));
        self.view = view;
    }

    /// Thread ids in screen order.
    pub fn ids(&self) -> Vec<String> {
        self.view.items.iter().map(|i| i.thread_id.clone()).collect()
    }

    /// The item of a thread.
    pub fn item(&self, thread_id: &str) -> Option<&HomeItem> {
        self.view.items.iter().find(|i| i.thread_id == thread_id)
    }

    /// Folds items into "Handled".
    pub fn handle(&mut self, thread_ids: &[String], verb: HandledVerb, now: i64) {
        for id in thread_ids {
            if let Some(pos) = self.view.items.iter().position(|i| &i.thread_id == id) {
                let item = self.view.items.remove(pos);
                self.handled.insert(0, Handled { item, verb, at: now });
            }
        }
    }

    /// A reply sent from Home was undone: the item comes back (on the next view).
    pub fn unhandle(&mut self, thread_id: &str) {
        self.handled.retain(|h| h.item.thread_id != thread_id);
    }

    /// Items handled in the current account, newest first. Switching accounts leaves the history intact.
    pub fn handled_for<'a>(&'a self, account: Option<&'a str>) -> impl Iterator<Item = &'a Handled> {
        self.handled.iter().filter(move |h| account.is_none_or(|a| h.item.account_id == a))
    }

    /// Sections in screen order with their items; empty sections are left out.
    pub fn sections(&self) -> Vec<(HomeSection, Vec<&HomeItem>)> {
        let mut out: Vec<(HomeSection, Vec<&HomeItem>)> = Vec::new();
        for item in &self.view.items {
            match out.last_mut() {
                Some((s, list)) if *s == item.section => list.push(item),
                _ => out.push((item.section, vec![item])),
            }
        }
        out
    }

    /// Whether the brief should be (re)written: there are items, and some are not covered by the brief
    /// of today (handled items only unlink their names, they do not cost another run).
    pub fn needs_brief(&self, today: &str) -> bool {
        if self.view.items.is_empty() {
            return false;
        }
        match &self.brief {
            None => true,
            Some(b) => b.day != today || self.view.items.iter().any(|i| !b.ids.contains(&i.thread_id)),
        }
    }

    /// The AI's one line for an item, when the brief has one.
    pub fn what(&self, thread_id: &str) -> Option<&str> {
        let b = self.brief.as_ref().filter(|b| !b.failed)?;
        b.brief.what.get(thread_id).map(String::as_str)
    }

    /// The brief's segments to draw, or `None` when the local sentence shows (AI off, failed, or no text
    /// yet).
    pub fn brief_segments(&self) -> Option<&Brief> {
        self.brief.as_ref().filter(|b| !b.failed && !b.brief.segments.is_empty()).map(|b| &b.brief)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::demo;
    use akatsuki_core::time::{DAY_MS, now_ms};

    fn seeded() -> Store {
        let mut store = Store::open_in_memory().unwrap();
        demo::seed_store(&mut store).unwrap();
        store
    }

    fn home(store: &Store, now: i64) -> HomeView {
        let tz = TimeZone::UTC;
        let ctx = context(day_start(now, &tz), [demo::ME.to_owned(), "ME@outlook-demo.example".to_owned()]);
        load(store, ctx, &demo::splits(), None, None).unwrap()
    }

    fn ids(v: &HomeView) -> Vec<&str> {
        v.items.iter().map(|i| i.thread_id.as_str()).collect()
    }

    #[test]
    fn marking_an_open_conversation_read_does_not_advance_through_home() {
        use crate::vm::mail::{ActionKind, Folder, MailVm, plan};
        use akatsuki_shortcuts::ids as sc;

        let mut store = seeded();
        let now = now_ms();
        let ctx = context(day_start(now, &TimeZone::UTC), [demo::ME.to_owned()]);
        let mut vm = MailVm::home();
        vm.home_ids = ids(&home(&store, now)).into_iter().map(str::to_owned).collect();
        vm.refresh(&store).unwrap();
        vm.cursor = vm.ids.iter().position(|id| id == "t-review").unwrap();
        vm.handle(sc::NAV_OPEN, &store).unwrap();
        for p in plan(ActionKind::MarkRead, &vm.targets(), &Folder::Home, &store).unwrap() {
            store.add_overlay("read", &p.thread_ids, &p.action).unwrap();
        }
        let view = load(&store, ctx.clone(), &demo::splits(), None, vm.open.as_deref()).unwrap();
        vm.home_ids = ids(&view).into_iter().map(str::to_owned).collect();
        vm.refresh(&store).unwrap();
        assert_eq!(vm.open.as_deref(), Some("t-review"));
        assert!(!view.items.iter().find(|i| i.thread_id == "t-review").unwrap().unread);
        assert!(!ids(&home(&store, now)).contains(&"t-review"), "leaves Home once closed");
        for p in plan(ActionKind::Archive, &vm.targets(), &Folder::Home, &store).unwrap() {
            store.add_overlay("archive", &p.thread_ids, &p.action).unwrap();
        }
        let view = load(&store, ctx, &demo::splits(), None, vm.open.as_deref()).unwrap();
        assert!(!ids(&view).contains(&"t-review"), "archive still removes the open item");
    }

    #[test]
    fn sections_reasons_and_order_follow_the_shared_rules() {
        let store = seeded();
        let now = now_ms();
        let v = home(&store, now);
        // Sections never go backwards.
        assert!(v.items.windows(2).all(|w| w[0].section <= w[1].section), "{:?}", ids(&v));
        let item = |id: &str| v.items.iter().find(|i| i.thread_id == id).unwrap_or_else(|| panic!("{id} on Home"));
        // Triage asked for a reply.
        assert_eq!((item("t-board").section, item("t-board").reason), (HomeSection::Reply, HomeReason::Asked));
        // A VIP-split sender with nothing unread is still important.
        assert_eq!(item("t-contract").reason, HomeReason::Vip);
        // Unread, direct, untriaged.
        assert_eq!(item("t-review").reason, HomeReason::Unanswered);
        // Came back from a snooze today.
        assert_eq!((item("t-lunch").section, item("t-lunch").reason), (HomeSection::Today, HomeReason::Returned));
        // Bulk, written by me last, snoozed or outside the inbox: never on Home.
        for id in ["t-dawn", "t-coffee", "t-passport", "t-spam", "t-invoice-old"] {
            assert!(!ids(&v).contains(&id), "{id}");
        }
        // Waiting on you: oldest first.
        let reply: Vec<&HomeItem> = v.items.iter().filter(|i| i.section == HomeSection::Reply).collect();
        assert!(reply.windows(2).all(|w| w[0].last_message_at <= w[1].last_message_at));
        // Important: newest first.
        let important: Vec<&HomeItem> = v.items.iter().filter(|i| i.section == HomeSection::Important).collect();
        assert!(important.windows(2).all(|w| w[0].last_message_at >= w[1].last_message_at));
    }

    #[test]
    fn why_lines_and_names() {
        let store = seeded();
        let now = now_ms();
        let v = home(&store, now);
        let board = v.items.iter().find(|i| i.thread_id == "t-board").unwrap();
        assert_eq!(board.why(now), "asked you just now");
        assert_eq!(board.name(), "Mira Okafor");
        assert_eq!(first_name(&board.name()), "Mira");
        let lunch = v.items.iter().find(|i| i.thread_id == "t-lunch").unwrap();
        assert_eq!(lunch.why(now), "back just now", "counts from when it came back, not from its mail");
        assert!(lunch.at > lunch.last_message_at);
        let contract = v.items.iter().find(|i| i.thread_id == "t-contract").unwrap();
        assert_eq!(contract.why(now), "VIP");
        assert_eq!(reason_name(HomeReason::ProviderImportant), "provider_important");
        let b = board.brief_item(&[Addr::new(None::<&str>, demo::ME)]);
        assert_eq!((b.reason.as_str(), b.item.thread_id.as_str()), ("asked", "t-board"));
        assert_eq!(b.item.to[0].email, demo::ME);
    }

    #[test]
    fn mail_older_than_the_window_leaves_home() {
        let store = seeded();
        // Two weeks on, only what came back that day would count; nothing did.
        let v = home(&store, now_ms() + 20 * DAY_MS);
        assert!(v.items.is_empty(), "{:?}", ids(&v));
        assert!(v.rest.is_empty());
    }

    #[test]
    fn the_local_sentence_counts_sections() {
        let item = |section| HomeItem {
            thread_id: String::new(),
            account_id: String::new(),
            section,
            reason: HomeReason::Asked,
            at: 0,
            last_message_at: 0,
            from: None,
            unread: false,
            subject: String::new(),
            snippet: String::new(),
            list_id: None,
            is_bulk: false,
            has_attachments: false,
        };
        assert_eq!(count_sentence(&[]), "Nothing needs you right now.");
        let three = [HomeSection::Reply, HomeSection::Reply, HomeSection::Reply, HomeSection::Important];
        let items: Vec<HomeItem> = three.into_iter().chain([HomeSection::Important]).map(item).collect();
        assert_eq!(count_sentence(&items), "3 people are waiting on you. 2 important.");
        assert_eq!(count_sentence(&[item(HomeSection::Reply)]), "1 person is waiting on you.");
        assert_eq!(count_sentence(&[item(HomeSection::Today)]), "Nobody is waiting on you. 1 back today.");
        assert_eq!(greeting(7), "Good morning");
        assert_eq!(greeting(12), "Good afternoon");
        assert_eq!(greeting(21), "Good evening");
    }

    #[test]
    fn also_today_counts_by_category() {
        let rest = BTreeMap::from([
            ("other".to_owned(), 1),
            ("updates".to_owned(), 4),
            ("newsletters".to_owned(), 4),
            ("receipts".to_owned(), 0),
        ]);
        assert_eq!(rest_parts(&rest), vec!["4 newsletters", "4 updates", "1 other"]);
        assert_eq!(rest_parts(&BTreeMap::from([("receipts".to_owned(), 1)])), vec!["1 receipt"]);
    }

    #[test]
    fn handled_items_fold_away_and_come_back_when_undone() {
        let mut store = seeded();
        let now = now_ms();
        let day = day_start(now, &TimeZone::UTC);
        let mut vm = HomeVm::default();
        vm.set_view(home(&store, now), day);
        let first = vm.ids()[0].clone();
        let before = vm.view.items.len();
        assert_eq!(vm.sections()[0].0, HomeSection::Reply);

        // `e`: archived; the item folds into Handled at once and stays there while it is gone.
        vm.handle(std::slice::from_ref(&first), HandledVerb::Done, now);
        assert_eq!(vm.view.items.len(), before - 1);
        assert_eq!(vm.handled[0].verb, HandledVerb::Done);
        assert_eq!(vm.handled_for(None).count(), 1);
        assert_eq!(vm.handled_for(Some(&vm.handled[0].item.account_id)).count(), 1);
        assert_eq!(vm.handled_for(Some("other-mailbox")).count(), 0);
        let plans = crate::vm::mail::plan(
            crate::vm::mail::ActionKind::Archive,
            std::slice::from_ref(&first),
            &crate::vm::mail::Folder::Home,
            &store,
        )
        .unwrap();
        for p in &plans {
            store.add_overlay("op-e", &p.thread_ids, &p.action).unwrap();
        }
        vm.set_view(home(&store, now), day);
        assert!(!vm.ids().contains(&first));
        assert_eq!(vm.handled.len(), 1);

        // `z`: the archive is undone; the thread is back and leaves Handled.
        store.add_undo("op-e", "op-z").unwrap();
        vm.set_view(home(&store, now), day);
        assert_eq!(vm.ids()[0], first);
        assert!(vm.handled.is_empty());

        // A reply sent from Home folds the item until newer mail arrives; undoing the send brings it back.
        vm.handle(std::slice::from_ref(&first), HandledVerb::Replied, now);
        vm.set_view(home(&store, now), day);
        assert!(!vm.ids().contains(&first), "still in the inbox, but handled");
        vm.unhandle(&first);
        vm.set_view(home(&store, now), day);
        assert!(vm.ids().contains(&first));

        // A new day starts over.
        vm.handle(std::slice::from_ref(&first), HandledVerb::Replied, now);
        vm.set_view(home(&store, now), day + DAY_MS);
        assert!(vm.handled.is_empty());
    }

    #[test]
    fn the_brief_runs_again_only_for_new_items_or_a_new_day() {
        let store = seeded();
        let now = now_ms();
        let mut vm = HomeVm::default();
        vm.set_view(home(&store, now), day_start(now, &TimeZone::UTC));
        assert!(vm.needs_brief("2026-12-02"));
        vm.brief = Some(BriefState { day: "2026-12-02".into(), ids: vm.ids(), ..BriefState::default() });
        assert!(!vm.needs_brief("2026-12-02"));
        assert!(vm.needs_brief("2026-12-03"));
        let first = vm.ids()[0].clone();
        vm.handle(std::slice::from_ref(&first), HandledVerb::Done, now);
        assert!(!vm.needs_brief("2026-12-02"), "handling an item does not rewrite the brief");
        // No text yet, or a failure: the local sentence shows.
        assert!(vm.brief_segments().is_none());
        assert_eq!(vm.what(&first), None);
        let b = vm.brief.as_mut().unwrap();
        b.brief.segments.push(akatsuki_ai::brief::BriefSegment { text: "Mira".into(), thread_id: Some(first.clone()) });
        b.brief.what.insert(first.clone(), "Mira asks for the deck.".into());
        assert!(vm.brief_segments().is_some());
        assert_eq!(vm.what(&first), Some("Mira asks for the deck."));
        vm.brief.as_mut().unwrap().failed = true;
        assert!(vm.brief_segments().is_none());
        assert_eq!(vm.what(&first), None);
    }

    #[test]
    fn vip_rules_and_day_start() {
        let vip = |m, conds| Rule { r#match: m, conds };
        assert!(vip_rule(&vip(RuleMatch::All, vec![RuleCond::Vip { eq: true }, RuleCond::IsBulk { eq: false }])));
        assert!(vip_rule(&vip(RuleMatch::Any, vec![RuleCond::Vip { eq: true }])));
        assert!(!vip_rule(&vip(RuleMatch::Any, vec![RuleCond::Vip { eq: true }, RuleCond::IsBulk { eq: false }])));
        assert!(!vip_rule(&vip(RuleMatch::Any, vec![])));
        let tz = TimeZone::get("Europe/Zurich").unwrap();
        let noon = "2026-12-02T11:00:00Z".parse::<Timestamp>().unwrap().as_millisecond();
        let midnight = "2026-12-01T23:00:00Z".parse::<Timestamp>().unwrap().as_millisecond();
        assert_eq!(day_start(noon, &tz), midnight);
        let ctx = context(midnight, [" Me@Example.com ".to_owned(), String::new()]);
        assert_eq!(ctx.my_emails, HashSet::from(["me@example.com".to_owned()]));
    }
}
