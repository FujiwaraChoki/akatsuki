//! Home (D-140, design "B · Briefing v3"): a serif greeting with the dawn dot, the date in mono, the AI
//! brief (names link to their conversation) or a local count sentence, then "Waiting on you", "Important"
//! and "Back today". Each conversation leads with what it wants from the user (the brief's line, else the
//! snippet), with who and why as one quiet line above and the subject as a caption. `r` writes an inline
//! reply with the real composer state ("Open in composer" moves it to the full composer), `e` is done,
//! `h` snoozes until tomorrow morning; handled items fold into "Handled" and `z` undoes.

use gpui::{
    AnyElement, Context, Focusable, FontWeight, HighlightStyle, InteractiveText, ScrollStrategy, SharedString,
    StyledText, UnderlineStyle, Window, div, prelude::*, px,
};
use jiff::Timestamp;

use akatsuki_ai::AaspEvent;
use akatsuki_ai::brief::brief_result;
use akatsuki_core::convex::AiFeature;
use akatsuki_core::time::now_ms;
use akatsuki_shortcuts::ids as sc;

use super::widgets::{crumb, keys};
use super::workspace::Workspace;
use crate::keys::caps;
use crate::theme::{fonts, styles};
use crate::vm::compose::{ComposeKind, Draft};
use crate::vm::home::{
    self, BriefState, HandledVerb, HomeItem, count_sentence, first_name, greeting, initials, rest_parts, section_title,
};
use crate::vm::mail::Folder;
use crate::vm::time;

/// The column (the mockup's 640 px plus its side padding).
const COLUMN_W: f32 = 704.;
/// Avatar size.
const AVATAR: f32 = 36.;

impl Workspace {
    // ───────────── state ─────────────

    /// Recomputes Home from the mirror (every refresh: the sidebar shows its count everywhere).
    pub(crate) fn refresh_home(&mut self, store: &akatsuki_core::store::Store) {
        let now = now_ms();
        let day = home::day_start(now, &self.tz);
        let mut mine: Vec<String> = store.accounts().unwrap_or_default().into_iter().map(|a| a.email).collect();
        mine.extend(self.identities.iter().cloned());
        let ctx = home::context(day, mine);
        let view = home::load(store, ctx, &self.splits, self.vm.account.as_deref()).unwrap_or_default();
        self.home.set_view(view, day);
        self.vm.home_ids = self.home.ids();
    }

    fn today(&self) -> String {
        Timestamp::now().to_zoned(self.tz.clone()).strftime("%Y-%m-%d").to_string()
    }

    /// Starts the brief when Home shows items it does not cover yet (AI on). Cached per day and inputs.
    pub(crate) fn maybe_brief(&mut self) {
        if self.vm.folder != Folder::Home || !self.signed_in() {
            return;
        }
        if !self.backend.brief_ready() {
            self.home.brief = None;
            return;
        }
        let today = self.today();
        if !self.home.needs_brief(&today) {
            return;
        }
        let items: Vec<_> = self
            .home
            .view
            .items
            .iter()
            .take(akatsuki_ai::brief::BRIEF_ITEMS_MAX)
            .map(|i| i.brief_item(&self.backend.newest_recipients(&i.thread_id)))
            .collect();
        let ids = self.home.ids();
        let egress = self.backend.ai_egress(AiFeature::Brief);
        let state = match self.backend.run_brief(&items, &self.user_name(), &self.tz_name) {
            Ok((request, keys)) => {
                BriefState { request: Some(request), day: today, ids, keys, egress, ..Default::default() }
            }
            Err(_) => BriefState { day: today, ids, failed: true, egress, ..Default::default() },
        };
        self.home.brief = Some(state);
    }

    /// Brief stream events; `false` when the request is not the brief's.
    pub(crate) fn on_home_ai(&mut self, request: u64, event: &AaspEvent) -> bool {
        let Some(b) = self.home.brief.as_mut().filter(|b| b.request == Some(request)) else { return false };
        match event {
            AaspEvent::Partial { object } => b.brief = brief_result(&b.keys, object),
            AaspEvent::Done(d) => {
                if let Some(o) = &d.object {
                    b.brief = brief_result(&b.keys, o);
                }
                b.request = None;
                b.failed = b.brief.segments.is_empty();
            }
            AaspEvent::Error(_) => {
                b.request = None;
                b.failed = true;
            }
            AaspEvent::Meta(_) | AaspEvent::Delta { .. } => {}
        }
        true
    }

    /// The thread whose inline reply is drawn on Home, if the open draft is one.
    pub(crate) fn inline_reply_thread(&self) -> Option<String> {
        let c = self.compose.as_ref().filter(|c| c.inline)?;
        if self.vm.folder != Folder::Home || self.vm.open.is_some() {
            return None;
        }
        let ComposeKind::Reply { thread_id, .. } = &c.draft.kind else { return None };
        self.home.item(thread_id).map(|_| thread_id.clone())
    }

    /// Moves the cursor to a thread on Home.
    pub(crate) fn home_select(&mut self, thread_id: &str, cx: &mut Context<'_, Self>) {
        if let Some(ix) = self.vm.ids.iter().position(|i| i == thread_id) {
            self.vm.cursor = ix;
            self.vm.selected.clear();
            self.scroll_home_to_cursor();
        }
        cx.notify();
    }

    pub(crate) fn scroll_home_to_cursor(&mut self) {
        if let Some(&child) = self.home_children.get(self.vm.cursor) {
            self.home_scroll.scroll_to_item(child);
        }
    }

    /// `r` on Home: a reply to the conversation, written in place under it.
    pub(crate) fn home_reply(&mut self, thread_id: &str, window: &mut Window, cx: &mut Context<'_, Self>) {
        let draft = {
            let store = self.backend.store.lock().unwrap_or_else(|e| e.into_inner());
            let mine: Vec<String> = store.accounts().unwrap_or_default().into_iter().map(|a| a.email).collect();
            Draft::reply(uuid::Uuid::now_v7().to_string(), &store, thread_id, false, &mine, None, "")
        };
        let Ok(Some(draft)) = draft else { return };
        self.open_compose(draft, window, cx);
        if let Some(c) = &mut self.compose {
            c.inline = true;
            window.focus(&c.body.focus_handle(cx));
        }
        cx.notify();
    }

    /// `h` on Home: snoozed until tomorrow morning (the "Tomorrow" preset), folded into Handled.
    pub(crate) fn home_snooze(&mut self, ids: Vec<String>, cx: &mut Context<'_, Self>) {
        let now = now_ms();
        let Some(p) = time::presets(now, &self.tz).into_iter().find(|p| p.label == "Tomorrow") else { return };
        self.home.handle(&ids, HandledVerb::Snoozed, now);
        let label = format!("Snoozed until tomorrow {}", time::short_time(p.at, &self.tz));
        self.backend.snooze_with(ids, p.at, &label);
        self.refresh(cx);
    }

    /// "Open in composer": the inline reply becomes the regular composer, text and all.
    pub(crate) fn expand_compose(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) {
        if let Some(c) = &mut self.compose {
            c.inline = false;
            window.focus(&c.body.focus_handle(cx));
        }
        cx.notify();
    }

    // ───────────── drawing ─────────────

    /// The Home page.
    pub(crate) fn render_home(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        let km = self.settings.keymap.keymap();
        let now = now_ms();
        let zoned = Timestamp::now().to_zoned(self.tz.clone());
        let name = self.me.as_ref().and_then(|m| m.name.clone().or_else(|| m.profile.name.clone())).unwrap_or_default();
        let first = first_name(&name);
        let hello = if first.is_empty() {
            greeting(zoned.hour()).to_owned()
        } else {
            format!("{}, {first}", greeting(zoned.hour()))
        };
        let column = |el: AnyElement| {
            div().w_full().flex().justify_center().child(div().w_full().max_w(px(COLUMN_W)).px(px(32.)).child(el))
        };
        let mut children: Vec<AnyElement> = Vec::new();
        let mut rows: Vec<usize> = Vec::new();

        // Greeting (the screen's one serif), date in mono.
        children.push(
            column(
                div()
                    .pt(px(56.))
                    .child(
                        div()
                            .flex()
                            .items_end()
                            .gap(px(4.))
                            .font_family(fonts::SERIF)
                            .text_size(px(46.))
                            .line_height(px(50.))
                            .text_color(t.fg)
                            .child(hello)
                            .child(super::widgets::dot(&t, 8.).mb(px(12.))),
                    )
                    .child(
                        div()
                            .mt(px(12.))
                            .font_family(fonts::MONO)
                            .text_size(px(styles::META.size))
                            .text_color(t.muted)
                            .child(zoned.strftime("%A %-d %B").to_string()),
                    )
                    .into_any_element(),
            )
            .into_any_element(),
        );

        // The brief, or the local sentence.
        children.push(column(self.render_brief(cx)).into_any_element());

        let selected = self.vm.ids.get(self.vm.cursor).cloned();
        let list_has_keys = self.overlay == super::workspace::Overlay::None && !self.compose_has_focus(window, cx);
        let inline = self.inline_reply_thread();
        let mut ix = 0usize;
        let sections: Vec<(akatsuki_core::model::home::HomeSection, Vec<HomeItem>)> =
            self.home.sections().into_iter().map(|(s, items)| (s, items.into_iter().cloned().collect())).collect();
        for (section, items) in sections {
            children.push(
                column(
                    div()
                        .mt(px(48.))
                        .mb(px(6.))
                        .flex()
                        .items_center()
                        .gap(px(8.))
                        .text_size(px(13.))
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(t.secondary)
                        .child(section_title(section))
                        .child(
                            div()
                                .font_family(fonts::MONO)
                                .text_size(px(styles::CAPTION.size))
                                .font_weight(FontWeight::NORMAL)
                                .text_color(t.muted)
                                .child(items.len().to_string()),
                        )
                        .child(div().flex_1().h(px(1.)).bg(t.line))
                        .into_any_element(),
                )
                .into_any_element(),
            );
            let mut prev_selected = false;
            for (n, item) in items.iter().enumerate() {
                let is_sel = selected.as_deref() == Some(item.thread_id.as_str());
                // The hairline between conversations hides next to the selected one.
                if n > 0 {
                    let hide = is_sel || prev_selected;
                    children.push(
                        column(div().h(px(1.)).ml(px(AVATAR + 14.)).when(!hide, |d| d.bg(t.line)).into_any_element())
                            .into_any_element(),
                    );
                }
                prev_selected = is_sel;
                rows.push(children.len());
                let replying = inline.as_deref() == Some(item.thread_id.as_str());
                children.push(
                    column(self.render_home_item(item, ix, is_sel, list_has_keys, replying, now, window, cx))
                        .into_any_element(),
                );
                ix += 1;
            }
        }
        if self.home.view.items.is_empty() {
            children.push(
                column(
                    div()
                        .mt(px(48.))
                        .text_size(px(styles::BODY.size))
                        .text_color(t.tertiary)
                        .child("Nothing here needs you. New mail that does will show up here.")
                        .into_any_element(),
                )
                .into_any_element(),
            );
        }
        if let Some(h) = self.render_handled(now, cx) {
            children.push(column(h).into_any_element());
        }
        children.push(column(self.render_rest(cx)).into_any_element());
        // The quiet key line.
        let hint = |ids: &[&str], text: &str| {
            let mut row = div().flex().items_center().gap(px(5.));
            for id in ids {
                row = row.child(keys(&t, &caps(id, km)));
            }
            row.child(text.to_owned())
        };
        children.push(
            column(
                div()
                    .mt(px(18.))
                    .pb(px(120.))
                    .flex()
                    .flex_wrap()
                    .gap_x(px(16.))
                    .gap_y(px(6.))
                    .text_size(px(styles::META.size))
                    .text_color(t.muted)
                    .child(hint(&[sc::NAV_NEXT, sc::NAV_PREV], "move"))
                    .child(hint(&[sc::THREAD_REPLY], "write"))
                    .child(hint(&[sc::THREAD_ARCHIVE], "done"))
                    .child(hint(&[sc::THREAD_SNOOZE], "tomorrow"))
                    .child(hint(&[sc::UNDO], "undo"))
                    .child(hint(&[sc::NAV_OPEN], "open the conversation"))
                    .into_any_element(),
            )
            .into_any_element(),
        );
        self.home_children = rows;
        div()
            .id("home")
            .size_full()
            .bg(t.bg)
            .overflow_y_scroll()
            .track_scroll(&self.home_scroll)
            .children(children)
            .into_any_element()
    }

    /// The AI brief with linked names and its provenance, or the local count sentence.
    fn render_brief(&mut self, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        let base = div().mt(px(22.)).text_size(px(16.)).line_height(px(16. * 1.65)).text_color(t.secondary);
        let Some(brief) = self.home.brief_segments().cloned() else {
            let writing = self.home.brief.as_ref().is_some_and(|b| b.request.is_some());
            return div()
                .child(base.child(count_sentence(&self.home.view.items)))
                .when(writing, |d| {
                    d.child(div().mt(px(10.)).text_size(px(11.5)).text_color(t.tertiary).child("Writing your brief…"))
                })
                .into_any_element();
        };
        let mut text = String::new();
        let mut highlights = Vec::new();
        let mut ranges = Vec::new();
        let mut targets = Vec::new();
        let on_home: Vec<String> = self.home.ids();
        for seg in &brief.segments {
            let start = text.len();
            text.push_str(&seg.text);
            if let Some(id) = seg.thread_id.as_ref().filter(|id| on_home.contains(id)) {
                let range = start..text.len();
                highlights.push((
                    range.clone(),
                    HighlightStyle {
                        color: Some(t.fg),
                        underline: Some(UnderlineStyle { thickness: px(1.), color: Some(t.line_strong), wavy: false }),
                        ..Default::default()
                    },
                ));
                ranges.push(range);
                targets.push(id.clone());
            }
        }
        let styled = StyledText::new(SharedString::from(text)).with_highlights(highlights);
        let this = cx.entity().downgrade();
        let body: AnyElement = if ranges.is_empty() {
            div().child(styled).into_any_element()
        } else {
            InteractiveText::new("home-brief", styled)
                .on_click(ranges, move |ix, _window, cx| {
                    if let Some(id) = targets.get(ix) {
                        let id = id.clone();
                        let _ = this.update(cx, |ws, cx| ws.home_select(&id, cx));
                    }
                })
                .into_any_element()
        };
        let egress = self.home.brief.as_ref().and_then(|b| b.egress.clone());
        let prov = match egress {
            Some(e) => format!("Written by AI from the headers and snippets of new mail · {e}"),
            None => "Written by AI from the headers and snippets of new mail".to_owned(),
        };
        div()
            .child(base.child(body))
            .child(div().mt(px(10.)).text_size(px(11.5)).text_color(t.tertiary).child(prov))
            .into_any_element()
    }

    /// One conversation.
    #[allow(clippy::too_many_arguments)]
    fn render_home_item(
        &mut self,
        item: &HomeItem,
        ix: usize,
        is_sel: bool,
        list_has_keys: bool,
        replying: bool,
        now: i64,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) -> AnyElement {
        let t = self.theme;
        let km = self.settings.keymap.keymap();
        let what = self.home.what(&item.thread_id).map(str::to_owned).unwrap_or_else(|| {
            let s = super::reading::one_line(&item.snippet);
            if s.is_empty() { "(no preview)".to_owned() } else { s }
        });
        let subject = if item.subject.trim().is_empty() { "(no subject)".to_owned() } else { item.subject.clone() };
        let row_bg = if is_sel { if list_has_keys { t.surface_strong } else { t.surface } } else { t.bg };
        let avatar = div()
            .relative()
            .flex_none()
            .size(px(AVATAR))
            .mt(px(1.))
            .child(
                div()
                    .size(px(AVATAR))
                    .rounded_full()
                    .flex()
                    .items_center()
                    .justify_center()
                    .border_1()
                    .border_color(t.line)
                    .bg(if is_sel { t.bg } else { t.surface_strong })
                    .text_size(px(13.))
                    .font_weight(FontWeight::MEDIUM)
                    .text_color(t.secondary)
                    // TODO(avatars): photos and logos from the worker's `POST /v1/avatars` once the desktop
                    // loads remote images; initials until then (never tinted, D-480).
                    .child(initials(item)),
            )
            .when(item.unread, |d| {
                d.child(
                    div()
                        .absolute()
                        .right(px(-2.))
                        .bottom(px(-2.))
                        .size(px(13.))
                        .rounded_full()
                        .bg(row_bg)
                        .flex()
                        .items_center()
                        .justify_center()
                        .child(div().size(px(9.)).rounded_full().bg(t.fg)),
                )
            });
        let hint = |id: &str, text: &str| {
            div().flex().items_center().gap(px(5.)).child(keys(&t, &caps(id, km))).child(text.to_owned())
        };
        let meta = div()
            .flex()
            .items_center()
            .gap(px(8.))
            .text_size(px(13.))
            .text_color(t.tertiary)
            .child(
                div()
                    .min_w(px(0.))
                    .truncate()
                    .text_size(px(14.))
                    .text_color(t.fg)
                    .font_weight(if item.unread { FontWeight::SEMIBOLD } else { FontWeight::MEDIUM })
                    .child(item.name()),
            )
            .child(div().flex_none().child(item.why(now)))
            .child(div().flex_1())
            .when(is_sel && !replying, |d| {
                d.child(
                    div()
                        .flex_none()
                        .flex()
                        .gap(px(12.))
                        .text_size(px(styles::META.size))
                        .text_color(t.muted)
                        .child(hint(sc::THREAD_REPLY, "Write"))
                        .child(hint(sc::THREAD_ARCHIVE, "Done"))
                        .child(hint(sc::THREAD_SNOOZE, "Tomorrow")),
                )
            });
        let body = div()
            .flex_1()
            .min_w(px(0.))
            .child(meta)
            .child(
                div()
                    .mt(px(5.))
                    .max_w(px(560.))
                    .text_size(px(15.))
                    .line_height(px(15. * 1.55))
                    .text_color(t.fg)
                    .child(what),
            )
            .child(div().mt(px(4.)).text_size(px(12.5)).text_color(t.tertiary).truncate().child(subject))
            .when(replying, |d| d.child(self.render_inline_reply(item, window, cx)));
        let id = item.thread_id.clone();
        let surface = t.surface;
        div()
            .id(("home-item", ix))
            .mx(px(-18.))
            .px(px(18.))
            .pt(px(16.))
            .pb(px(17.))
            .rounded(px(akatsuki_tokens::radius::LG))
            .flex()
            .gap(px(14.))
            .bg(row_bg)
            .when(!is_sel, |d| d.hover(move |s| s.bg(surface)))
            .child(avatar)
            .child(body)
            .on_click(cx.listener(move |this, e: &gpui::ClickEvent, window, cx| {
                // Click selects; a second click (or a double click) opens the conversation.
                let already = this.vm.ids.get(this.vm.cursor) == Some(&id);
                this.home_select(&id, cx);
                if already || e.click_count() > 1 {
                    this.run(sc::NAV_OPEN, window, cx);
                }
            }))
            .into_any_element()
    }

    /// The inline reply: the open draft's body field, addressed "To {name}", with Send and "Open in
    /// composer".
    fn render_inline_reply(&self, item: &HomeItem, window: &mut Window, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        let km = self.settings.keymap.keymap();
        let Some(c) = self.compose.as_ref() else { return div().into_any_element() };
        let focused = c.body.focus_handle(cx).is_focused(window);
        let ink_kbd = |k: String| super::widgets::kbd(&t, k).bg(t.fg).border_color(t.secondary).text_color(t.bg);
        div()
            .id("home-reply")
            .mt(px(12.))
            .rounded(px(akatsuki_tokens::radius::LG))
            .border_1()
            .border_color(if focused { t.fg } else { t.line_strong })
            .bg(t.bg)
            .overflow_hidden()
            .on_click(|_, _, cx| cx.stop_propagation())
            .child(
                div()
                    .flex()
                    .gap(px(8.))
                    .px(px(14.))
                    .pt(px(10.))
                    .text_size(px(styles::META.size))
                    .text_color(t.muted)
                    .child("To")
                    .child(div().font_weight(FontWeight::MEDIUM).text_color(t.secondary).child(item.name())),
            )
            .child(
                div()
                    .px(px(14.))
                    .pt(px(8.))
                    .pb(px(4.))
                    .min_h(px(84.))
                    .text_size(px(14.))
                    .line_height(px(14. * 1.55))
                    .child(c.body.clone()),
            )
            .when_some(c.error.clone(), |d, e| {
                d.child(
                    div()
                        .px(px(14.))
                        .text_size(px(styles::META.size))
                        .text_color(t.accent_text)
                        .child(format!("! {e}")),
                )
            })
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(6.))
                    .px(px(10.))
                    .pt(px(8.))
                    .pb(px(10.))
                    .child(
                        super::widgets::pill(&t, "home-send", "Send", super::widgets::Kind::Ink)
                            .h(px(30.))
                            .pr(px(6.))
                            .child(
                                div().flex().gap(px(3.)).children(caps(sc::COMPOSE_SEND, km).into_iter().map(ink_kbd)),
                            )
                            .on_click(cx.listener(|this, _, window, cx| this.run(sc::COMPOSE_SEND, window, cx))),
                    )
                    .child(
                        super::widgets::pill(&t, "home-expand", "Open in composer", super::widgets::Kind::Secondary)
                            .h(px(30.))
                            .pr(px(6.))
                            .child(keys(&t, &caps(sc::COMPOSE_EXPAND, km)))
                            .on_click(cx.listener(|this, _, window, cx| this.run(sc::COMPOSE_EXPAND, window, cx))),
                    )
                    .child(div().flex_1())
                    .child(crumb(&t, "Markdown"))
                    .child(keys(&t, &caps(sc::COMPOSE_CLOSE, km))),
            )
            .into_any_element()
    }

    /// "Handled N": what was done here, with Undo while the last action can still be undone.
    fn render_handled(&self, now: i64, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let t = self.theme;
        let km = self.settings.keymap.keymap();
        let last = self.home.handled.first()?;
        let undoable = now - last.at <= crate::backend::UNDO_WINDOW_MS && last.verb != HandledVerb::Replied;
        let fg = t.fg;
        Some(
            div()
                .mt(px(44.))
                .flex()
                .items_center()
                .gap(px(8.))
                .text_size(px(styles::META.size))
                .text_color(t.tertiary)
                .child(div().font_weight(FontWeight::MEDIUM).child("Handled"))
                .child(
                    div()
                        .font_family(fonts::MONO)
                        .text_size(px(styles::CAPTION.size))
                        .text_color(t.muted)
                        .child(self.home.handled.len().to_string()),
                )
                .child(div().min_w(px(0.)).truncate().text_color(t.muted).child(format!(
                    "{} {} · {}",
                    last.item.name(),
                    last.verb.label(),
                    last.item.subject
                )))
                .child(div().flex_1())
                .when(undoable, |d| {
                    d.child(
                        div()
                            .id("home-undo")
                            .flex()
                            .items_center()
                            .gap(px(5.))
                            .cursor_pointer()
                            .text_color(t.secondary)
                            .hover(move |s| s.text_color(fg))
                            .child(div().underline().child("Undo"))
                            .child(keys(&t, &caps(sc::UNDO, km)))
                            .on_click(cx.listener(|this, _, window, cx| this.run(sc::UNDO, window, cx))),
                    )
                })
                .into_any_element(),
        )
    }

    /// "Also today 4 updates · 2 newsletters": today's other unread mail by category (links to the inbox).
    fn render_rest(&self, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        let parts = rest_parts(&self.home.view.rest);
        let secondary = t.fg;
        div()
            .mt(px(44.))
            .pt(px(14.))
            .border_t_1()
            .border_color(t.line)
            .flex()
            .flex_wrap()
            .items_center()
            .gap_x(px(14.))
            .gap_y(px(6.))
            .text_size(px(13.))
            .text_color(t.tertiary)
            .map(|d| {
                if parts.is_empty() {
                    return d.child("Nothing else new today");
                }
                d.child("Also today").child(
                    div()
                        .id("home-rest")
                        .cursor_pointer()
                        .text_color(t.secondary)
                        .underline()
                        .hover(move |s| s.text_color(secondary))
                        .child(parts.join(" · "))
                        .on_click(cx.listener(|this, _, window, cx| this.run(sc::GO_INBOX, window, cx))),
                )
            })
            .into_any_element()
    }

    /// Keeps the cursor row in view after a key moved it.
    pub(crate) fn home_after_command(&mut self) {
        if self.vm.folder == Folder::Home && self.vm.open.is_none() {
            self.scroll_home_to_cursor();
        } else {
            self.list_scroll.scroll_to_item(self.vm.cursor, ScrollStrategy::Center);
        }
    }
}
