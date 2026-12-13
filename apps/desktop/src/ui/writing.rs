//! One draft and one set of writing tools, shared by Home, the reader and the floating composer.

use akatsuki_core::{Addr, time::now_ms};
use akatsuki_shortcuts::ids as sc;
use gpui::{
    AnyElement, App, Context, Entity, ExternalPaths, Focusable, FontWeight, Window, deferred, div, prelude::*, px,
};

use super::input::TextField;
use super::widgets::{icon, raised};
use super::workspace::{ComposeState, Workspace};
use crate::vm::compose::{ComposeKind, Draft, ReplyMode, ReplyTargets, parse_recipients, reply_target};
use crate::vm::home::first_name;
use crate::vm::{mail::Folder, time};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum WritingMenu {
    Recipients,
    More,
}

struct WritingTip(&'static str);

impl Render for WritingTip {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let t = super::theme(cx);
        div().rounded(px(7.)).bg(t.fg).text_color(t.bg).text_size(px(12.)).px(px(9.)).py(px(4.)).child(self.0)
    }
}

pub(super) const REPLY_HINT: &str = "How should I reply?";

/// The empty reply bar has one field. When revising an existing draft, keep it visible
/// alongside a separate instruction. Only the message body belongs to the saved draft.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum WritingMode {
    Manual,
    ReplyPrompt,
    EditPrompt,
}

impl WritingMode {
    pub(super) fn initial(draft: &Draft, fresh: bool, ready: bool) -> Self {
        if fresh
            && ready
            && matches!(draft.kind, ComposeKind::Reply { .. })
            && draft.base_version == 0
            && draft.body.is_empty()
            && draft.attachments.is_empty()
        {
            Self::ReplyPrompt
        } else {
            Self::Manual
        }
    }
}

pub(super) fn body_hint(kind: &ComposeKind) -> &'static str {
    match kind {
        ComposeKind::New => "Write a message…",
        ComposeKind::Reply { .. } => "Write a reply…",
        ComposeKind::Forward { .. } => "Add a note…",
    }
}

pub(super) fn prompt_hint(kind: &ComposeKind) -> &'static str {
    if matches!(kind, ComposeKind::Reply { .. }) { REPLY_HINT } else { "What should I write?" }
}

pub(super) fn recipient_label(to: &[Addr], copies: usize) -> String {
    let Some(first) = to.first() else { return "Reply".into() };
    let name = first
        .name
        .as_deref()
        .map(first_name)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| first.email.split('@').next().unwrap_or_default().to_owned());
    let others = to.len() - 1 + copies;
    if others == 0 { name } else { format!("{name} +{others}") }
}

impl ComposeState {
    pub(super) fn prompting(&self) -> bool {
        self.writing != WritingMode::Manual
    }

    pub(super) fn reply_prompt(&self) -> bool {
        self.writing == WritingMode::ReplyPrompt && self.ai_edit.is_none()
    }

    pub(super) fn editor(&self) -> &Entity<TextField> {
        if self.reply_prompt() { &self.instruction } else { &self.body }
    }

    pub(super) fn typing_field(&self) -> &Entity<TextField> {
        if self.prompting() && self.ai_edit.is_none() { &self.instruction } else { &self.body }
    }

    fn conversation(&self) -> Option<&str> {
        match &self.draft.kind {
            ComposeKind::Reply { thread_id, .. } | ComposeKind::Forward { thread_id, .. } => Some(thread_id),
            ComposeKind::New => None,
        }
    }

    /// Focusing an empty bar or looking at a menu should leave no new provider draft.
    pub(super) fn untouched_reply(&self, cx: &App) -> bool {
        self.targets.is_some()
            && self.draft.base_version == 0
            && self.dirty_at.is_none()
            && self.body.read(cx).content.is_empty()
            && self.draft.attachments.is_empty()
            && self.to.read(cx).content == self.draft.to
            && self.cc.read(cx).content == self.draft.cc
            && self.bcc.read(cx).content == self.draft.bcc
            && self.subject.read(cx).content == self.draft.subject
    }

    fn recipient(&self, cx: &App) -> String {
        if matches!(self.draft.kind, ComposeKind::Forward { .. }) {
            return "Forward".into();
        }
        let count = |value: &str| parse_recipients(value).map_or(0, |v| v.len());
        let copies = count(&self.cc.read(cx).content) + count(&self.bcc.read(cx).content);
        let to = parse_recipients(&self.to.read(cx).content).unwrap_or_default();
        recipient_label(&to, copies)
    }
}

impl Workspace {
    fn conversation_visible(&self, id: &str) -> bool {
        match self.vm.open.as_deref() {
            Some(open) => open == id,
            None => self.vm.folder == Folder::Home && self.home.item(id).is_some(),
        }
    }

    pub(super) fn inline_reply_thread(&self) -> Option<&str> {
        let c = self.compose.as_ref().filter(|c| c.targets.is_some() && !c.expanded && !c.minimized)?;
        c.conversation().filter(|id| self.conversation_visible(id))
    }

    pub(super) fn floating_composer(&self) -> bool {
        self.compose.as_ref().is_some_and(|c| !c.minimized && self.inline_reply_thread().is_none())
    }

    /// Start from the open conversation, or switch a draft using its original targets.
    pub(super) fn reply(&mut self, id: &str, mode: ReplyMode, window: &mut Window, cx: &mut Context<'_, Self>) {
        if let Some(c) = self.compose.as_mut().filter(|c| c.conversation() == Some(id))
            && let Some(targets) = &mut c.targets
        {
            c.minimized = false;
            c.writing_menu = None;
            if c.ai_edit.is_some() || c.dictation.is_some() {
                return cx.notify();
            }
            let next = targets.switch(mode, &c.to.read(cx).content, &c.cc.read(cx).content, &c.bcc.read(cx).content);
            match next {
                Err(error) => {
                    c.addresses = true;
                    c.error = Some(error.to_string());
                }
                Ok(None) => self.focus_draft(window, cx),
                Ok(Some(draft)) => {
                    let crossing = c.draft.kind != draft.kind;
                    // The body, attachments, id and provider version always belong to this draft.
                    if crossing {
                        c.to.update(cx, |f, cx| f.set_text(&draft.to, cx));
                        c.bcc.update(cx, |f, cx| f.set_text("", cx));
                        if c.subject.read(cx).content == c.draft.subject {
                            c.subject.update(cx, |f, cx| f.set_text(&draft.subject, cx));
                        }
                        c.body.update(cx, |f, cx| f.set_placeholder(body_hint(&draft.kind), cx));
                        c.draft.kind = draft.kind;
                        c.draft.subject = draft.subject;
                        c.addresses = draft.to.is_empty();
                        c.draft.to = draft.to;
                        c.quote = draft.body;
                        c.writing = WritingMode::initial(
                            &c.draft,
                            c.body.read(cx).content.is_empty(),
                            self.backend.compose_ready(),
                        );
                        let hint = prompt_hint(&c.draft.kind);
                        c.instruction.update(cx, |f, cx| f.set_placeholder(hint, cx));
                    }
                    c.cc.update(cx, |f, cx| f.set_text(&draft.cc, cx));
                    c.show_cc = !draft.cc.is_empty() || !draft.bcc.is_empty();
                    c.draft.cc = draft.cc;
                    c.error = None;
                    if !c.untouched_reply(cx) {
                        c.dirty_at = Some(now_ms());
                    }
                    self.focus_draft(window, cx);
                }
            }
            return cx.notify();
        }
        if !self.conversation_visible(id) {
            self.vm.open = Some(id.to_owned());
            self.open_thread(id, cx);
        }
        let targets = {
            let store = self.store();
            let mine = store.accounts().unwrap_or_default().into_iter().map(|a| a.email).collect::<Vec<_>>();
            let messages = store.messages(id).unwrap_or_default();
            let Some((sender, _)) = reply_target(&messages, &mine) else { return };
            let quote = |m: &akatsuki_core::convex::rows::MessageMeta| {
                let text = self
                    .thread
                    .as_ref()
                    .filter(|t| t.id == id)
                    .and_then(|t| t.bodies.get(m.id.as_str()))
                    .and_then(|r| r.as_ref().ok())
                    .and_then(|r| r.text.as_deref())
                    .map(akatsuki_ai::transcript::strip_quoted);
                (text, time::full_time(m.date, &self.tz))
            };
            let key = uuid::Uuid::now_v7().to_string();
            let (text, when) = quote(sender);
            let Ok(Some(all)) = Draft::reply(key.clone(), &store, id, true, &mine, text, &when) else { return };
            let (text, when) = quote(messages.last().unwrap_or(sender));
            let Ok(Some(forward)) = Draft::forward(key, &store, id, text, &when) else { return };
            ReplyTargets::new(all, forward, mode)
        };
        match targets {
            Ok((targets, draft)) => self.start_compose(draft, Some(targets), window, cx),
            Err(error) => self.toast(error.to_string(), false, cx),
        }
    }

    /// Follow the visible field order, including the subject-first focus view.
    pub(super) fn advance_writing_focus(&self, reverse: bool, window: &mut Window, cx: &App) -> bool {
        let Some(c) = self.compose.as_ref().filter(|c| !c.minimized) else { return false };
        let floating = self.floating_composer();
        let mut fields = Vec::new();
        if c.expanded {
            fields.push(&c.subject);
        }
        if floating || c.addresses {
            fields.push(&c.to);
            if c.show_cc {
                fields.extend([&c.cc, &c.bcc]);
            }
        }
        if floating && !c.expanded {
            fields.push(&c.subject);
        }
        fields.push(c.editor());
        if c.writing == WritingMode::EditPrompt && c.ai_edit.is_none() {
            fields.push(&c.instruction);
        }
        let Some(current) = fields.iter().position(|f| f.focus_handle(cx).is_focused(window)) else { return false };
        let next = if reverse { current + fields.len() - 1 } else { current + 1 };
        window.focus(&fields[next % fields.len()].focus_handle(cx));
        true
    }

    pub(super) fn toggle_compose_size(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) {
        let Some(c) = &mut self.compose else { return };
        c.expanded = !c.expanded;
        c.minimized = false;
        c.writing_menu = None;
        let rows = if c.targets.is_some() && !c.expanded { 6 } else { 18 };
        c.body.update(cx, |f, cx| f.set_max_lines(rows, cx));
        if c.targets.is_some() && !c.expanded && !c.instruction.focus_handle(cx).is_focused(window) {
            window.focus(&c.typing_field().focus_handle(cx));
        } else if !self.compose_has_focus(window, cx) {
            self.focus_draft(window, cx);
        }
        cx.notify();
    }

    pub(super) fn focus_draft(&self, window: &mut Window, cx: &App) {
        if let Some(c) = &self.compose {
            let field = if !c.prompting() && c.to.read(cx).content.is_empty() { &c.to } else { c.typing_field() };
            window.focus(&field.focus_handle(cx));
        }
    }

    pub(super) fn minimize_compose(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) {
        let Some(c) = &mut self.compose else { return };
        if c.dictation.is_some() {
            c.error = Some("Finish dictating before minimizing.".into());
            return cx.notify();
        }
        c.minimized = true;
        c.writing_menu = None;
        window.focus(&self.focus);
        cx.notify();
    }

    pub(super) fn render_minimized_draft(&self, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let c = self.compose.as_ref().filter(|c| c.minimized)?;
        let t = self.theme;
        let title = c.subject.read(cx).content.trim();
        let title = if title.is_empty() { "New message" } else { title }.to_owned();
        Some(
            raised(&t)
                .id("restore-draft")
                .absolute()
                .right(px(18.))
                .bottom(px(16.))
                .w(px(256.))
                .h(px(44.))
                .rounded(px(15.))
                .px(px(14.))
                .flex()
                .items_center()
                .gap(px(10.))
                .occlude()
                .cursor_pointer()
                .hover(move |s| s.bg(t.surface))
                .child(icon("compose", 16., t.secondary))
                .child(
                    div()
                        .flex_1()
                        .min_w(px(0.))
                        .truncate()
                        .text_size(px(13.))
                        .font_weight(FontWeight::MEDIUM)
                        .child(title),
                )
                .child(icon("chevron-up", 15., t.secondary))
                .on_click(cx.listener(|this, _, window, cx| {
                    if let Some(c) = &mut this.compose {
                        c.minimized = false;
                    }
                    this.focus_draft(window, cx);
                    cx.notify();
                }))
                .into_any_element(),
        )
    }

    pub(super) fn dismiss_writing_menu(&mut self, cx: &mut Context<'_, Self>) -> bool {
        if self.compose.as_mut().is_some_and(|c| c.writing_menu.take().is_some()) {
            cx.notify();
            return true;
        }
        false
    }

    /// Lazily activate the bar. Merely viewing a conversation never creates or saves a draft.
    fn activate_bar(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> bool {
        if self.inline_reply_thread().is_none()
            && let Some(id) = self.vm.open.clone()
        {
            if let Some(c) = self.compose.as_mut().filter(|c| c.targets.is_some() && c.conversation() == Some(&id)) {
                c.minimized = false;
                c.expanded = false;
                c.body.update(cx, |f, cx| f.set_max_lines(6, cx));
            } else {
                self.reply(&id, ReplyMode::Sender, window, cx);
            }
        }
        self.inline_reply_thread().is_some()
    }

    fn toggle_writing_menu(&mut self, menu: WritingMenu, quick: bool, window: &mut Window, cx: &mut Context<'_, Self>) {
        if quick && !self.activate_bar(window, cx) {
            return;
        }
        if let Some(c) = &mut self.compose {
            c.writing_menu = (c.writing_menu != Some(menu)).then_some(menu);
        }
        cx.notify();
    }

    fn render_writing_menu(&self, menu: WritingMenu, quick: bool, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let c = self.compose.as_ref().filter(|c| c.writing_menu == Some(menu))?;
        let t = self.theme;
        let recipients = menu == WritingMenu::Recipients;
        let mut rows = if recipients {
            vec![
                (sc::THREAD_REPLY, "Reply"),
                (sc::THREAD_REPLY_ALL, "Reply all"),
                (sc::THREAD_FORWARD, "Forward"),
                ("addresses", if c.addresses { "Hide recipients" } else { "Edit recipients" }),
            ]
        } else if c.prompting() {
            vec![
                (sc::COMPOSE_ATTACH, "Attach file"),
                (sc::COMPOSE_EXPAND, if c.expanded { "Exit focus mode" } else { "Expand draft" }),
                (sc::COMPOSE_SNIPPET, "Insert snippet"),
            ]
        } else {
            vec![
                (sc::COMPOSE_EXPAND, if c.expanded { "Exit focus mode" } else { "Expand draft" }),
                (sc::COMPOSE_SEND_LATER, "Send later"),
                (sc::COMPOSE_DICTATE, if self.backend.is_recording() { "Stop dictation" } else { "Dictate message" }),
                (sc::COMPOSE_SNIPPET, "Insert snippet"),
                (sc::COMPOSE_REWRITE, "Rewrite with AI"),
            ]
        };
        if !recipients {
            if quick && self.vm.open.is_some() {
                rows.push((sc::AI_INSTANT_REPLY, "AI replies"));
            }
            if !c.prompting() {
                rows.push((sc::COMPOSE_CLOSE, "Save and close"));
            }
            rows.push((sc::COMPOSE_DISCARD, "Discard draft"));
        }
        let popup = raised(&t)
            .id("writing-options")
            .occlude()
            .p(px(5.))
            .w(px(180.))
            .flex()
            .flex_col()
            .text_size(px(13.))
            .text_color(t.secondary)
            .children(rows.into_iter().map(|(cmd, label)| {
                div()
                    .id(cmd)
                    .flex()
                    .h(px(31.))
                    .items_center()
                    .px(px(10.))
                    .rounded(px(7.))
                    .cursor_pointer()
                    .hover(move |s| s.bg(t.surface_strong))
                    .when(cmd == sc::COMPOSE_DISCARD, |d| d.text_color(t.accent_text))
                    .child(label)
                    .on_click(cx.listener(move |this, _, window, cx| {
                        cx.stop_propagation();
                        this.dismiss_writing_menu(cx);
                        if cmd == "addresses" {
                            if let Some(c) = &mut this.compose {
                                c.addresses = !c.addresses;
                                let field = if c.addresses { &c.to } else { c.typing_field() };
                                window.focus(&field.focus_handle(cx));
                            }
                        } else if matches!(cmd, sc::THREAD_REPLY | sc::THREAD_REPLY_ALL | sc::THREAD_FORWARD) {
                            if let Some(id) = this.inline_reply_thread().map(str::to_owned) {
                                let mode = match cmd {
                                    sc::THREAD_REPLY_ALL => ReplyMode::All,
                                    sc::THREAD_FORWARD => ReplyMode::Forward,
                                    _ => ReplyMode::Sender,
                                };
                                this.reply(&id, mode, window, cx);
                            }
                        } else {
                            this.run(cmd, window, cx);
                        }
                    }))
            }));
        let layer = div()
            .absolute()
            .bottom_0()
            .pb(px(42.))
            .when(recipients || !quick, |d| d.left_0())
            .when(!recipients && quick, |d| d.right_0())
            .on_mouse_down_out(cx.listener(|this, _, _, cx| {
                this.dismiss_writing_menu(cx);
            }))
            .child(popup);
        Some(deferred(layer).into_any_element())
    }

    pub(super) fn render_writing_actions(&self, quick: bool, prompt: bool, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        let draft = self.compose.as_ref().filter(|_| !quick || self.inline_reply_thread().is_some());
        let writing = draft.is_some_and(|c| c.ai_edit.is_some());
        let dictating = draft.is_some_and(|c| c.dictation.is_some());
        let recording = dictating && self.backend.is_recording();
        let controls = if prompt {
            let mic = if recording {
                ("mic", "Stop dictation")
            } else if dictating {
                ("close", "Cancel dictation")
            } else {
                ("mic", "Dictate prompt")
            };
            [("manual", "compose", "Write manually"), ("more", "more", "More"), (sc::COMPOSE_DICTATE, mic.0, mic.1)]
        } else {
            [
                (sc::COMPOSE_ATTACH, "paperclip", "Attach file"),
                (sc::COMPOSE_AI_WRITE, "agent", "Write with AI"),
                ("more", "more", "More"),
            ]
        };
        let mut row = div().flex().flex_none().items_center().gap(px(2.)).when(!quick, |d| d.w_full());
        for (command, name, label) in controls {
            if command == sc::COMPOSE_AI_WRITE
                && (writing || draft.is_some_and(ComposeState::prompting) || !self.backend.compose_ready())
            {
                continue;
            }
            if command == sc::COMPOSE_DICTATE && !dictating && !self.backend.prompt_dictation_ready() {
                continue;
            }
            let stop = recording && command == sc::COMPOSE_DICTATE;
            let size = match name {
                "agent" => 21.,
                "more" => 18.,
                _ => 17.,
            };
            let button = div()
                // A new control gets a fresh tooltip when the microphone changes to Stop or Cancel.
                .id(label)
                .size(px(32.))
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded_full()
                .cursor_pointer()
                .hover(move |s| s.bg(t.surface_strong))
                .tooltip(move |_, cx| cx.new(|_| WritingTip(label)).into())
                .when(stop, |d| d.child(div().size(px(12.)).rounded(px(3.)).bg(t.dawn)))
                .when(!stop, |d| d.child(icon(name, size, t.tertiary)))
                .on_click(cx.listener(move |this, _, window, cx| {
                    cx.stop_propagation();
                    if command == "more" {
                        this.toggle_writing_menu(WritingMenu::More, quick, window, cx);
                    } else if !quick || this.activate_bar(window, cx) {
                        this.dismiss_writing_menu(cx);
                        if command == "manual" {
                            this.close_ai_bar(window, cx);
                        } else if command == sc::COMPOSE_DICTATE
                            && prompt
                            && !this.compose.as_ref().is_some_and(ComposeState::reply_prompt)
                        {
                            this.focus_draft(window, cx);
                        } else {
                            this.run(command, window, cx);
                        }
                    }
                }));
            row = row.child(
                div()
                    .relative()
                    .child(button)
                    .when(command == "more", |d| d.children(self.render_writing_menu(WritingMenu::More, quick, cx))),
            );
        }
        // An instruction beside the body already has its own Write control.
        if !prompt && !writing && draft.is_some_and(ComposeState::prompting) {
            return row.into_any_element();
        }
        let (id, label) = if writing {
            ("stop-writing", "Stop writing")
        } else if prompt {
            ("draft-reply", "Draft reply")
        } else {
            ("send-draft", "Send")
        };
        let send = cx.listener(move |this, e: &gpui::ClickEvent, window, cx| {
            cx.stop_propagation();
            if e.click_count() > 1 || dictating {
                return;
            }
            if writing {
                this.stop_ai_edit(window, cx);
            } else if quick && this.inline_reply_thread().is_none() {
                if this.activate_bar(window, cx) {
                    this.focus_draft(window, cx);
                }
            } else if prompt {
                this.focus_draft(window, cx);
                this.run_ai_write(window, cx);
            } else {
                this.run(sc::COMPOSE_SEND, window, cx);
            }
        });
        let button = div()
            .id(id)
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .tooltip(move |_, cx| cx.new(|_| WritingTip(label)).into())
            .when(dictating, |d| d.opacity(0.4).cursor_default())
            .when(quick, |d| d.bg(t.fg).hover(move |s| s.bg(t.secondary)))
            .on_click(send);
        if quick {
            row.child(
                button
                    .ml(px(4.))
                    .size(px(36.))
                    .rounded_full()
                    .when(writing, |d| d.child(div().size(px(12.)).rounded(px(3.)).bg(t.bg)))
                    .when(!writing, |d| d.child(icon("arrow-up", 19., t.bg))),
            )
            .into_any_element()
        } else if prompt || writing {
            row.child(div().flex_1())
                .child(
                    button
                        .rounded_full()
                        .bg(t.fg)
                        .text_color(t.bg)
                        .text_size(px(13.))
                        .h(px(35.))
                        .px(px(16.))
                        .child(label),
                )
                .into_any_element()
        } else {
            row.child(div().flex_1())
                .child(
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .rounded_full()
                        .overflow_hidden()
                        .bg(t.fg)
                        .hover(move |s| s.bg(t.secondary))
                        .child(
                            button
                                .h(px(35.))
                                .pl(px(17.))
                                .pr(px(13.))
                                .font_weight(FontWeight::MEDIUM)
                                .text_size(px(13.))
                                .text_color(t.bg)
                                .child("Send"),
                        )
                        .child(div().w(px(1.)).h(px(15.)).bg(t.bg.opacity(0.35)))
                        .child(
                            div()
                                .id("schedule-send")
                                .flex()
                                .items_center()
                                .justify_center()
                                .size(px(35.))
                                .cursor_pointer()
                                .child(icon("chevron-down", 15., t.bg))
                                .on_click(
                                    cx.listener(|this, _, window, cx| this.run(sc::COMPOSE_SEND_LATER, window, cx)),
                                ),
                        ),
                )
                .into_any_element()
        }
    }

    pub(super) fn render_quote(&self, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let c = self.compose.as_ref().filter(|c| !c.quote.is_empty())?;
        let t = self.theme;
        let preview = c.quote.trim().lines().next().unwrap_or_default().to_owned();
        Some(
            div()
                .flex()
                .flex_none()
                .items_center()
                .gap(px(8.))
                .mb(px(8.))
                .pl(px(8.))
                .border_l_2()
                .border_color(t.line_strong)
                .text_size(px(12.))
                .text_color(t.muted)
                .child(div().min_w(px(0.)).flex_1().truncate().child(preview))
                .child(
                    div()
                        .id("remove-quote")
                        .size(px(24.))
                        .rounded_full()
                        .flex()
                        .items_center()
                        .justify_center()
                        .cursor_pointer()
                        .hover(move |s| s.bg(t.surface_strong))
                        .child(icon("close", 13., t.muted))
                        .on_click(cx.listener(|this, _, _, cx| {
                            if let Some(c) = &mut this.compose {
                                c.quote.clear();
                                c.dirty_at = Some(now_ms());
                                cx.notify();
                            }
                        })),
                )
                .into_any_element(),
        )
    }

    pub(super) fn render_quick_bar(
        &self,
        width: f32,
        recipient: &str,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) -> AnyElement {
        let t = self.theme;
        let draft = self.compose.as_ref().filter(|_| self.inline_reply_thread().is_some());
        let prompt = draft.map_or_else(|| self.backend.compose_ready(), ComposeState::reply_prompt);
        let focused = draft.is_some_and(|c| c.typing_field().focus_handle(cx).is_focused(window));
        let name = draft.map(|c| c.recipient(cx)).unwrap_or_else(|| recipient.to_owned());
        let who = div()
            .relative()
            .flex_none()
            .child(
                div()
                    .id("reply-to")
                    .flex()
                    .max_w(px(112.))
                    .h(px(32.))
                    .items_center()
                    .gap(px(5.))
                    .px(px(6.))
                    .rounded_full()
                    .cursor_pointer()
                    .text_size(px(12.5))
                    .font_weight(FontWeight::MEDIUM)
                    .text_color(t.secondary)
                    .hover(move |s| s.bg(t.surface_strong))
                    .child(icon("reply", 15., t.tertiary))
                    .child(div().min_w(px(0.)).truncate().child(name))
                    .child(icon("chevron-down", 12., t.muted))
                    .on_click(cx.listener(|this, _, window, cx| {
                        cx.stop_propagation();
                        this.toggle_writing_menu(WritingMenu::Recipients, true, window, cx);
                    })),
            )
            .children(self.render_writing_menu(WritingMenu::Recipients, true, cx));
        // Reserve the maximum width of the tools and label. Test the one-line width even when
        // expanded, so a wrap never oscillates between the two layouts.
        let inline_width = (width - 296. - if prompt { 29. } else { 0. }).max(1.);
        let stacked = inline_width < (if prompt { 130. } else { 82. })
            || draft.is_some_and(|c| c.editor().read(cx).visible_rows(px(inline_width), px(14.), window) > 1);
        let mut field = div()
            .id("reply-field")
            .min_w(px(0.))
            .min_h(px(22.))
            .flex()
            .items_center()
            .text_size(px(14.))
            .line_height(px(22.))
            .cursor(gpui::CursorStyle::IBeam)
            .when(prompt, |d| d.items_start().gap(px(7.)).child(icon("agent", 22., t.fg)))
            .on_click(cx.listener(|this, _, window, cx| {
                cx.stop_propagation();
                if this.activate_bar(window, cx)
                    && let Some(c) = &this.compose
                {
                    window.focus(&c.editor().focus_handle(cx));
                }
            }));
        field = if let Some(c) = draft {
            field.child(div().min_w(px(0.)).flex_1().child(c.editor().clone()))
        } else {
            let hint = if prompt { REPLY_HINT } else { "Write a reply…" };
            field.text_color(t.muted).child(div().min_w(px(0.)).truncate().child(hint))
        };
        let mut editor = div()
            .id("quick-bar")
            .w_full()
            .flex()
            .flex_col()
            .p(px(9.))
            .rounded(px(23.))
            .bg(t.bg)
            .border_1()
            .border_color(if focused { t.line_strong } else { t.line })
            .shadow_sm()
            .on_click(|_, _, cx| cx.stop_propagation())
            .on_drop(cx.listener(|this, paths: &ExternalPaths, window, cx| {
                if this.activate_bar(window, cx) {
                    this.attach_paths(paths.paths().to_vec(), window, cx);
                }
            }));
        if let Some(c) = draft {
            let extras = div()
                .flex()
                .flex_none()
                .flex_col()
                .px(px(6.))
                .when(c.addresses, |d| d.children(self.render_addresses(window, cx)).mb(px(6.)))
                .when(matches!(c.draft.kind, ComposeKind::Forward { .. }), |d| d.children(self.render_quote(cx)))
                .children(self.render_attachments(cx))
                .children(self.render_compose_ai(window, cx))
                .when_some(c.error.clone(), |d, error| {
                    d.child(div().py(px(6.)).text_size(px(12.)).text_color(t.accent_text).child(error))
                });
            editor = editor.child(extras);
        }
        let mut line = div().flex().items_center().gap(px(6.)).child(who);
        if stacked {
            editor = editor.child(field.mx(px(8.)).mt(px(4.)).mb(px(10.)));
            line = line.child(div().flex_1());
        } else {
            line = line.child(div().w(px(1.)).h(px(16.)).bg(t.line_strong)).child(field.flex_1().pl(px(4.)));
        }
        editor.child(line.child(self.render_writing_actions(true, prompt, cx))).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_recipient_counts_every_recipient() {
        let to = [Addr::new(Some("Nora Lee"), "nora@example.com"), Addr::new(None, "alex@example.com")];
        assert_eq!(recipient_label(&to[..1], 0), "Nora");
        assert_eq!(recipient_label(&to[1..], 0), "alex");
        assert_eq!(recipient_label(&to, 2), "Nora +3");
        assert_eq!(recipient_label(&[], 0), "Reply");
    }

    #[test]
    fn only_empty_new_replies_default_to_the_prompt() {
        use WritingMode::{Manual, ReplyPrompt};
        let mut draft = Draft::default();
        assert_eq!(WritingMode::initial(&draft, false, true), Manual);
        draft.kind = ComposeKind::Forward { thread_id: "t".into(), message_id: "m".into() };
        assert_eq!(WritingMode::initial(&draft, true, true), Manual);
        draft.kind = ComposeKind::Reply { thread_id: "t".into(), message_id: "m".into() };
        assert_eq!(WritingMode::initial(&draft, true, true), ReplyPrompt);
        assert_eq!(WritingMode::initial(&draft, true, false), Manual, "AI unavailable");
        assert_eq!(WritingMode::initial(&draft, false, true), Manual, "reopened");
        draft.base_version = 1;
        assert_eq!(WritingMode::initial(&draft, true, true), Manual, "saved");
        draft.base_version = 0;
        draft.body = "Already written".into();
        assert_eq!(WritingMode::initial(&draft, true, true), Manual, "prefilled");
    }
}
