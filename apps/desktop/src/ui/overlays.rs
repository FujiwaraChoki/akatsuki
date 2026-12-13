//! Everything that floats over the mail view (level-1 elevation, no blur, §2.7): the command
//! palette (§3.5), pickers as popovers anchored to what they act on (§3.7), the shortcut sheet
//! (§3.11), the floating composer (§3.4), the undo-send pill and toasts (§3.9).

use std::time::Duration;

use gpui::{Animation, AnimationExt, AnyElement, Context, Focusable, FontWeight, Window, div, prelude::*, px};

use akatsuki_core::time::now_ms;
use akatsuki_shortcuts::{Platform, SHORTCUTS, ids as sc};

use super::widgets::{Kind, action, avatar, field_frame, icon, kbd, keys, label, pill, raised};
use super::workspace::{Overlay, PickerKind, Workspace};
use crate::keys::{self, caps};
use crate::theme::{fonts, styles};
use crate::vm::compose::{AttachmentState, ComposeKind, file_size};

/// The floating card is inset from the window. Focus mode centres a single column.
const COMPOSE_WIDTH: f32 = 512.;
const COMPOSE_GUTTER: f32 = 21.;
const FOCUS_WIDTH: f32 = 625.;

fn card_width(window: &Window) -> f32 {
    COMPOSE_WIDTH.min(f32::from(window.viewport_size().width) - 2. * COMPOSE_GUTTER)
}

fn focus_inset(window: &Window) -> f32 {
    ((f32::from(window.viewport_size().width) - FOCUS_WIDTH) / 2.).max(COMPOSE_GUTTER)
}

/// Where a picker sits.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Anchor {
    /// Under the cursor row of the list.
    Row(f32),
    /// Above the composer's footer.
    Compose,
    /// Centred like the palette.
    Centre,
}

/// The overlay fade (§2.9: 140 ms in, nothing when motion is reduced).
fn appear<E: IntoElement + gpui::Styled + 'static>(el: E, id: &'static str, reduce: bool) -> AnyElement {
    if reduce {
        return el.into_any_element();
    }
    el.with_animation(
        id,
        Animation::new(Duration::from_millis(akatsuki_tokens::motion::duration::QUICK))
            .with_easing(gpui::ease_out_quint()),
        |el, p| el.opacity(p),
    )
    .into_any_element()
}

impl Workspace {
    /// Schedule sits above Send. The other writing tools open above the ellipsis.
    fn writing_menu_right(&self, window: &Window, width: f32) -> f32 {
        if !self.floating_composer() {
            return 32.;
        }
        let (right, content) = if self.compose.as_ref().is_some_and(|c| c.expanded) {
            let inset = focus_inset(window);
            (inset, f32::from(window.viewport_size().width) - 2. * inset)
        } else {
            (2. * COMPOSE_GUTTER, card_width(window) - 2. * COMPOSE_GUTTER)
        };
        if matches!(self.overlay, Overlay::Picker(PickerKind::SendLater)) {
            right
        } else {
            right + (content - width - 68.).max(0.)
        }
    }

    fn scrim(&self, child: AnyElement, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        div()
            .id("scrim")
            .absolute()
            .top_0()
            .left_0()
            .size_full()
            .bg(t.scrim)
            .flex()
            .flex_col()
            .items_center()
            .pt(gpui::relative(0.12))
            .on_mouse_down(gpui::MouseButton::Left, cx.listener(|this, _, window, cx| this.close_overlay(window, cx)))
            .child(child)
            .into_any_element()
    }

    /// Where the open picker anchors.
    fn anchor(&self, window: &Window) -> Anchor {
        match &self.overlay {
            Overlay::Picker(PickerKind::SendLater | PickerKind::Snippet | PickerKind::Rewrite) => Anchor::Compose,
            Overlay::Picker(
                PickerKind::Snooze(_) | PickerKind::Remind(_) | PickerKind::Label(_) | PickerKind::Move(_),
            ) if self.vm.open.is_none() || self.three_panes(window) => {
                let row_h = self.settings.density.row_height();
                let scroll = f32::from(self.list_scroll.0.borrow().base_handle.offset().y);
                let y = akatsuki_tokens::layout::TOOLBAR_HEIGHT + (self.vm.cursor as f32 + 1.) * row_h + scroll + 4.;
                let max = f32::from(window.viewport_size().height) - 360.;
                Anchor::Row(y.clamp(akatsuki_tokens::layout::TOOLBAR_HEIGHT, max.max(60.)))
            }
            _ => Anchor::Centre,
        }
    }

    fn render_palette(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        let km = self.settings.keymap.keymap();
        let rows = self.palette_rows(cx);
        let sel = self.palette_sel.min(rows.len().saturating_sub(1));
        let picker = matches!(self.overlay, Overlay::Picker(_));
        let title = match &self.overlay {
            Overlay::Picker(PickerKind::Snooze(_)) => Some("Snooze until"),
            Overlay::Picker(PickerKind::Remind(_)) => Some("Remind me if nobody replies by"),
            Overlay::Picker(PickerKind::Label(_)) => Some("Label"),
            Overlay::Picker(PickerKind::Move(_)) => Some("Move to"),
            Overlay::Picker(PickerKind::Account) => Some("Switch account"),
            Overlay::Picker(PickerKind::GoLabel) => Some("Go to label"),
            Overlay::Picker(PickerKind::Unsubscribe { foreign: true, .. }) => {
                Some("Check the address: it is not at the sender's domain")
            }
            Overlay::Picker(PickerKind::Unsubscribe { .. }) => Some("Unsubscribe by email"),
            Overlay::Picker(PickerKind::SendLater) => Some("Send later"),
            Overlay::Picker(PickerKind::Reschedule(_)) => Some("Send at"),
            Overlay::Picker(PickerKind::Snippet) => Some("Insert snippet"),
            Overlay::Picker(PickerKind::Rewrite) => Some("Rewrite with AI"),
            Overlay::Picker(PickerKind::Scheduled) => Some("Scheduled messages"),
            Overlay::Picker(PickerKind::ScheduledAction(_)) => Some("This message"),
            Overlay::Picker(PickerKind::LabelCreate) => Some("Create label"),
            Overlay::Picker(PickerKind::LabelRename) => Some("Rename label"),
            Overlay::Picker(PickerKind::LabelRenameTo { .. }) => Some("New name"),
            Overlay::Picker(PickerKind::LabelRemove | PickerKind::LabelRemoveConfirm { .. }) => Some("Delete label"),
            Overlay::Picker(PickerKind::ContinueDraft) => Some("Continue a draft"),
            Overlay::Picker(PickerKind::AiSearch) => Some("Search with AI"),
            _ => None,
        };
        let anchor = if picker { self.anchor(window) } else { Anchor::Centre };
        let row_h = if picker { 32. } else { 40. };
        let width = match (&self.overlay, anchor) {
            (Overlay::Picker(PickerKind::Account | PickerKind::Snippet), _) => 400.,
            (Overlay::Picker(PickerKind::Label(_) | PickerKind::Move(_)), _) => 320.,
            (Overlay::Picker(_), Anchor::Row(_) | Anchor::Compose) => 280.,
            _ => 560.,
        };
        // Keep the writing tools above the footer on short windows.
        let max_list_height = match anchor {
            Anchor::Compose => (f32::from(window.viewport_size().height) - 164.).clamp(64., 320.),
            _ if picker => 320.,
            _ => 380.,
        };
        let mut list = div()
            .id("palette-list")
            .max_h(px(max_list_height))
            .overflow_y_scroll()
            .track_scroll(&self.palette_scroll)
            .p(px(4.));
        let mut group = String::new();
        for (i, item) in rows.iter().enumerate() {
            if !item.group.is_empty() && item.group != group {
                group = item.group.clone();
                list = list.child(div().h(px(28.)).flex().items_end().px(px(12.)).pb(px(4.)).child(label(&t, &group)));
            }
            let active = i == sel;
            let hint_caps: Option<Vec<String>> = (!picker)
                .then(|| akatsuki_shortcuts::find(&item.id).map(|_| caps(&item.id, km)).filter(|c| !c.is_empty()))
                .flatten();
            let surface_strong = t.surface_strong;
            list = list.child(
                div()
                    .id(("palette-row", i))
                    .flex()
                    .items_center()
                    .gap(px(10.))
                    .h(px(row_h))
                    .px(px(if picker { 10. } else { 12. }))
                    .rounded(px(akatsuki_tokens::radius::MD))
                    .cursor_pointer()
                    .text_size(px(if picker { 13. } else { 14. }))
                    .text_color(if active { t.fg } else { t.secondary })
                    .when(active, move |d| d.bg(surface_strong))
                    .when(item.checked, |d| d.child(icon("check", 13., t.fg)))
                    .when(
                        matches!(self.overlay, Overlay::Picker(PickerKind::Account))
                            && item.id != crate::commands::ids::GO_ACCOUNT_PREFIX,
                        |d| d.child(avatar(&t, None, &item.label, 20.)),
                    )
                    .child(div().flex_1().min_w(px(0.)).truncate().child(item.label.clone()))
                    .when_some(item.hint.clone().filter(|_| hint_caps.is_none()), |d, h| {
                        d.child(
                            div()
                                .flex_none()
                                .font_family(if picker { fonts::MONO } else { fonts::SANS })
                                .text_size(px(styles::CAPTION.size))
                                .text_color(t.muted)
                                .child(h),
                        )
                    })
                    .when_some(hint_caps, |d, c| d.child(keys(&t, &c)))
                    .on_mouse_move(cx.listener(move |this, _, _, cx| {
                        if this.palette_sel != i {
                            this.palette_sel = i;
                            cx.notify();
                        }
                    }))
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.palette_sel = i;
                        this.run(sc::PALETTE_RUN, window, cx);
                    })),
            );
        }
        if rows.is_empty() {
            list = list.child(div().py(px(14.)).px(px(12.)).text_color(t.muted).child("No matches"));
        }
        let footer_hint = |id: &str, what: &str| {
            div().flex().items_center().gap(px(5.)).child(keys(&t, &caps(id, km))).child(what.to_owned())
        };
        let focused = self.palette_query.focus_handle(cx).is_focused(window);
        let input = if picker {
            div()
                .px(px(8.))
                .pt(px(4.))
                .child(field_frame(&t, focused).h(px(32.)).child(div().flex_1().child(self.palette_query.clone())))
        } else {
            div()
                .h(px(52.))
                .flex()
                .items_center()
                .gap(px(10.))
                .px(px(18.))
                .border_b_1()
                .border_color(t.line)
                .text_size(px(16.))
                .child(icon("search", 15., t.muted))
                .child(div().flex_1().child(self.palette_query.clone()))
        };
        let panel = raised(&t)
            .id("palette")
            .occlude()
            .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .w(px(width))
            .flex()
            .flex_col()
            .overflow_hidden()
            .when_some(title, |d, title| {
                d.child(div().px(px(10.)).pt(px(8.)).pb(px(2.)).child(label(&t, title).px(px(2.))))
            })
            .child(input)
            .child(list)
            .when(!picker, |d| {
                d.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(14.))
                        .h(px(32.))
                        .px(px(14.))
                        .border_t_1()
                        .border_color(t.line)
                        .text_size(px(styles::META.size))
                        .text_color(t.muted)
                        .child(footer_hint(sc::PALETTE_NEXT, "move"))
                        .child(footer_hint(sc::PALETTE_RUN, "run"))
                        .child(footer_hint(sc::PALETTE_CLOSE, "close")),
                )
            });
        let reduce = self.reduce_motion;
        match anchor {
            Anchor::Centre => {
                let el = appear(panel, "palette-in", reduce);
                self.scrim(el, cx)
            }
            // Anchored popovers have no scrim (§2.7); a click outside closes them.
            Anchor::Row(y) => div()
                .id("popover-catch")
                .absolute()
                .top_0()
                .left_0()
                .size_full()
                .on_mouse_down(
                    gpui::MouseButton::Left,
                    cx.listener(|this, _, window, cx| this.close_overlay(window, cx)),
                )
                .child(
                    div().absolute().top(px(y)).left(px(akatsuki_tokens::layout::SIDEBAR_WIDTH + 40.)).child(appear(
                        panel,
                        "popover-in",
                        reduce,
                    )),
                )
                .into_any_element(),
            Anchor::Compose => div()
                .id("popover-catch")
                .absolute()
                .top_0()
                .left_0()
                .size_full()
                .on_mouse_down(
                    gpui::MouseButton::Left,
                    cx.listener(|this, _, window, cx| this.close_overlay(window, cx)),
                )
                .child(
                    div()
                        .absolute()
                        .bottom(px(if self.floating_composer() { 80. } else { 72. }))
                        .right(px(self.writing_menu_right(window, width)))
                        .child(appear(panel, "popover-in", reduce)),
                )
                .into_any_element(),
        }
    }

    fn render_help(&mut self, cx: &mut Context<'_, Self>) -> AnyElement {
        let t = self.theme;
        let platform = Platform::current();
        let km = self.settings.keymap.keymap();
        let mut groups: Vec<(&str, Vec<(String, Vec<String>)>)> = Vec::new();
        for s in SHORTCUTS {
            let Some(first) = keys::keys_for(s, platform, km).first() else { continue };
            let c = keys::keycaps(first, platform);
            match groups.iter_mut().find(|(g, _)| *g == s.group) {
                Some((_, v)) => v.push((s.label.to_owned(), c)),
                None => groups.push((s.group, vec![(s.label.to_owned(), c)])),
            }
        }
        let mut cols = div().flex().flex_wrap().gap(px(28.));
        for (g, items) in groups {
            let mut col = div().w(px(254.)).flex().flex_col().child(div().h(px(28.)).child(label(&t, g)));
            for (l, k) in items {
                col = col.child(
                    div()
                        .h(px(28.))
                        .flex()
                        .items_center()
                        .gap(px(8.))
                        .child(div().flex_1().min_w(px(0.)).truncate().text_color(t.secondary).child(l))
                        .child(keys(&t, &k)),
                );
            }
            cols = cols.child(col);
        }
        let panel = raised(&t)
            .id("help")
            .occlude()
            .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .w(px(880.))
            .max_h(px(640.))
            .overflow_y_scroll()
            .p(px(24.))
            .flex()
            .flex_col()
            .gap(px(16.))
            .child(
                div()
                    .flex()
                    .items_center()
                    .child(div().flex_1().font_weight(FontWeight::MEDIUM).child("Keyboard shortcuts"))
                    .child(keys(&t, &caps(sc::NAV_BACK, km))),
            )
            .child(cols);
        let el = appear(panel, "help-in", self.reduce_motion);
        self.scrim(el, cx)
    }

    /// The same address editor is used by expanded replies and the floating composer.
    pub(super) fn render_addresses(&self, window: &Window, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let c = self.compose.as_ref()?;
        let t = self.theme;
        let row = |label: &'static str, field: &gpui::Entity<super::input::TextField>, cx: &gpui::App| {
            let focus = field.focus_handle(cx);
            div()
                .flex()
                .flex_none()
                .items_center()
                .h(px(42.))
                .gap(px(10.))
                .border_b_1()
                .border_color(if focus.is_focused(window) { t.line_strong } else { t.line })
                .cursor(gpui::CursorStyle::IBeam)
                .on_mouse_down(gpui::MouseButton::Left, move |_, window, _| window.focus(&focus))
                .child(div().w(px(26.)).flex_none().whitespace_nowrap().text_color(t.muted).child(label))
                .child(field.clone())
        };
        // Never collapse populated copy fields. All recipients remain visible before sending.
        let empty = c.cc.read(cx).content.trim().is_empty() && c.bcc.read(cx).content.trim().is_empty();
        let to = row("To", &c.to, cx).when(!c.show_cc || empty, |d| {
            d.child(action(&t, "show-cc", if c.show_cc { "Less" } else { "Cc, Bcc" }).text_color(t.muted).on_click(
                cx.listener(|this, _, window, cx| {
                    if let Some(c) = &mut this.compose
                        && c.show_cc
                    {
                        c.show_cc = false;
                        window.focus(&c.to.focus_handle(cx));
                        cx.notify();
                    } else {
                        this.run(sc::COMPOSE_CC, window, cx);
                    }
                }),
            ))
        });
        Some(
            div()
                .flex()
                .flex_none()
                .flex_col()
                .text_size(px(styles::BODY.size))
                .child(to)
                .when(c.show_cc, |d| d.child(row("Cc", &c.cc, cx)).child(row("Bcc", &c.bcc, cx)))
                .into_any_element(),
        )
    }

    /// Bound the chip list so a batch of files never pushes Send out of reach.
    pub(super) fn render_attachments(&self, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let c = self.compose.as_ref()?;
        let t = self.theme;
        (!c.draft.attachments.is_empty()).then(|| {
            div()
                .id("compose-attachments")
                .flex()
                .flex_none()
                .flex_wrap()
                .gap(px(6.))
                .pb(px(8.))
                .max_h(px(70.))
                .overflow_y_scroll()
                .text_size(px(styles::META.size))
                .children(c.draft.attachments.iter().map(|a| {
                    let key = a.key.clone();
                    let (status, failed) = match &a.state {
                        AttachmentState::Uploading => ("Uploading…".to_owned(), false),
                        AttachmentState::Ready { .. } => (file_size(a.size), false),
                        AttachmentState::Failed { reason } => (reason.clone(), true),
                    };
                    div()
                        .flex()
                        .items_center()
                        .gap(px(6.))
                        .h(px(28.))
                        .pl(px(9.))
                        .pr(px(4.))
                        .max_w_full()
                        .rounded(px(akatsuki_tokens::radius::MD))
                        .bg(t.surface)
                        .child(icon("paperclip", 13., t.muted))
                        .child(div().min_w(px(0.)).max_w(px(220.)).truncate().child(a.filename.clone()))
                        .child(
                            div()
                                .min_w(px(0.))
                                .truncate()
                                .text_color(if failed { t.accent_text } else { t.muted })
                                .child(status),
                        )
                        .child(
                            div()
                                .id(gpui::SharedString::from(format!("att-remove-{key}")))
                                .size(px(20.))
                                .flex()
                                .flex_none()
                                .items_center()
                                .justify_center()
                                .rounded_full()
                                .hover(move |s| s.bg(t.surface_strong))
                                .cursor_pointer()
                                .child(icon("close", 12., t.muted))
                                .on_click(cx.listener(move |this, _, _, cx| this.remove_attachment(&key, cx))),
                        )
                }))
                .into_any_element()
        })
    }

    /// A small, non-modal card above the current mailbox. Expanding keeps the same input
    /// entities and fills the window with a centred writing column.
    fn render_compose_popout(&self, window: &mut Window, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let t = self.theme;
        let c = self.compose.as_ref()?;
        let title = match c.draft.kind {
            ComposeKind::New => "New message",
            ComposeKind::Reply { .. } => "Reply",
            ComposeKind::Forward { .. } => "Forward",
        };
        let control = |id: &'static str, name: &str| {
            div()
                .id(id)
                .size(px(32.))
                .flex()
                .flex_none()
                .items_center()
                .justify_center()
                .rounded_full()
                .cursor_pointer()
                .hover(move |s| s.bg(t.surface_strong))
                .child(icon(name, 16., t.tertiary))
        };
        let header = div()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(3.))
            .h(px(44.))
            .mr(px(-8.))
            .child(div().flex_none().text_size(px(14.)).font_weight(FontWeight::MEDIUM).child(title))
            .child(
                div()
                    .flex_1()
                    .min_w(px(0.))
                    .truncate()
                    .px(px(8.))
                    .text_size(px(styles::META.size))
                    .text_color(t.muted)
                    .when(c.expanded || self.identities.len() > 1, |d| {
                        d.child(format!("From {}", c.draft.identity_email))
                    }),
            )
            .child(
                control("compose-minimize", "minimize")
                    .when(c.dictation.is_some(), |d| d.opacity(0.4).cursor_default())
                    .when(c.dictation.is_none(), |d| {
                        d.on_click(cx.listener(|this, _, window, cx| this.minimize_compose(window, cx)))
                    }),
            )
            .child(
                control("compose-expand", if c.expanded { "restore" } else { "expand" })
                    .on_click(cx.listener(|this, _, window, cx| this.toggle_compose_size(window, cx))),
            )
            .child(
                control("compose-close", "close")
                    .on_click(cx.listener(|this, _, window, cx| this.run(sc::COMPOSE_CLOSE, window, cx))),
            );

        let focus = c.subject.focus_handle(cx);
        let subject = div()
            .flex()
            .flex_none()
            .items_center()
            .cursor(gpui::CursorStyle::IBeam)
            .h(px(43.))
            .border_b_1()
            .border_color(if focus.is_focused(window) { t.line_strong } else { t.line })
            .text_size(px(styles::READING.size))
            .font_weight(FontWeight::MEDIUM)
            .when(c.expanded, |d| {
                d.h(px(66.))
                    .font_family(fonts::SERIF)
                    .text_size(px(styles::SUBJECT.size_wide.unwrap_or(styles::SUBJECT.size)))
                    .font_weight(FontWeight::NORMAL)
            })
            .on_mouse_down(gpui::MouseButton::Left, move |_, window, _| window.focus(&focus))
            .child(c.subject.clone());
        let focus = c.editor().focus_handle(cx);
        let body = div()
            .flex()
            .flex_col()
            .flex_auto()
            .h(px(145.))
            .min_h(px(72.))
            .pt(px(16.))
            .pb(px(8.))
            .cursor(gpui::CursorStyle::IBeam)
            .text_size(px(styles::READING.size))
            .line_height(px(styles::READING.size * styles::READING.line_height))
            .on_mouse_down(gpui::MouseButton::Left, move |_, window, _| window.focus(&focus))
            .child(
                div()
                    .flex()
                    .items_start()
                    .when(c.reply_prompt(), |d| d.gap(px(8.)).child(icon("agent", 22., t.fg)))
                    .child(div().flex_1().min_w(px(0.)).child(c.editor().clone())),
            );
        let addresses = self.render_addresses(window, cx)?;
        let fields = div().id("compose-fields").flex().flex_col().flex_auto().min_h(px(0.)).overflow_y_scroll();
        let fields =
            if c.expanded { fields.child(subject).child(addresses) } else { fields.child(addresses).child(subject) };
        let mut panel = div()
            .id("compose")
            .absolute()
            .flex()
            .flex_col()
            .bg(t.bg)
            .occlude()
            .drag_over::<gpui::ExternalPaths>(move |style, _, _, _| style.border_color(t.stroke))
            .on_drop(cx.listener(|this, paths: &gpui::ExternalPaths, window, cx| {
                this.attach_paths(paths.paths().to_vec(), window, cx);
            }))
            .child(header)
            .child(fields.child(body))
            .children(self.render_quote(cx))
            .children(self.render_attachments(cx))
            .children(self.render_compose_ai(window, cx))
            .when_some(c.error.clone(), |d, error| {
                d.child(div().pb(px(6.)).text_size(px(styles::META.size)).text_color(t.accent_text).child(error))
            })
            .child(div().flex_none().pt(px(5.)).ml(px(-6.)).child(self.render_writing_actions(
                false,
                c.reply_prompt(),
                cx,
            )));
        panel = if c.expanded {
            panel.top_0().left_0().size_full().px(px(focus_inset(window))).py(px(24.))
        } else {
            panel
                .bottom(px(20.))
                .right(px(COMPOSE_GUTTER))
                .w(px(card_width(window)))
                .max_h(px(f32::from(window.viewport_size().height) - 40.))
                .px(px(COMPOSE_GUTTER))
                .pt(px(6.))
                .pb(px(16.))
                .rounded(px(20.))
                .border_1()
                .border_color(t.line)
                .shadow(t.popover())
        };
        Some(appear(panel, "compose-in", self.reduce_motion))
    }

    fn render_toasts(&mut self, lift: f32, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let t = self.theme;
        let now = now_ms();
        let km = self.settings.keymap.keymap();
        let undo_caps = caps(sc::UNDO, km);
        let ink_kbd = |k: String| kbd(&t, k).bg(t.fg).border_color(t.secondary).text_color(t.bg);
        let pill_box = || {
            div()
                .flex()
                .items_center()
                .gap(px(12.))
                .pl(px(14.))
                .pr(px(6.))
                .h(px(36.))
                .rounded_full()
                .bg(t.fg)
                .text_color(t.bg)
                .shadow(t.popover())
                .text_size(px(styles::BODY.size))
        };
        // Clear the writing controls while a draft is active, including on short windows.
        let stack = div().absolute().flex().flex_col().gap(px(8.));
        let mut stack = if self.compose.is_some() {
            stack.top(px(12.)).left_0().right_0().items_center()
        } else {
            stack.bottom(px(12. + lift)).left(px(akatsuki_tokens::layout::SIDEBAR_WIDTH + 16.)).items_start()
        };
        let mut any = false;
        if let Some(p) = &self.pending_send
            && now < p.undo_until
        {
            any = true;
            let left = p.seconds_left(now);
            stack = stack.child(
                pill_box().child(if left > 0 { format!("Sending in {left} s") } else { "Sending…".to_owned() }).child(
                    div()
                        .id("undo-send")
                        .flex()
                        .items_center()
                        .gap(px(6.))
                        .cursor_pointer()
                        .font_weight(FontWeight::MEDIUM)
                        .child("Undo")
                        .children(undo_caps.iter().cloned().map(ink_kbd))
                        .on_click(cx.listener(|this, _, window, cx| this.run(sc::UNDO, window, cx))),
                ),
            );
        }
        // At most one info toast, errors (with actions) above it.
        let errors: Vec<_> = self.toasts.iter().filter(|t| !t.actions.is_empty()).rev().take(2).cloned().collect();
        let info = self.toasts.iter().rev().find(|t| t.actions.is_empty()).cloned();
        for toast in errors.into_iter().rev().chain(info) {
            any = true;
            let error = !toast.actions.is_empty();
            stack = stack.child(
                pill_box()
                    .max_w(px(640.))
                    .when(error, |d| {
                        d.child(
                            div()
                                .size(px(14.))
                                .flex_none()
                                .flex()
                                .items_center()
                                .justify_center()
                                .rounded_full()
                                .border_1()
                                .border_color(t.bg)
                                .text_size(px(10.))
                                .child("!"),
                        )
                    })
                    .child(div().min_w(px(0.)).truncate().child(toast.text.clone()))
                    .children(toast.actions.iter().enumerate().map(|(i, (text, command))| {
                        let command = command.clone();
                        div()
                            .id(gpui::SharedString::from(format!("toast-{}-{i}", toast.id)))
                            .flex_none()
                            .cursor_pointer()
                            .font_weight(FontWeight::MEDIUM)
                            .child(text.clone())
                            .on_click(cx.listener(move |this, _, window, cx| this.run(&command, window, cx)))
                    }))
                    .when(toast.undo, |d| {
                        d.child(
                            div()
                                .id(("toast-undo", toast.id as usize))
                                .flex()
                                .flex_none()
                                .items_center()
                                .gap(px(6.))
                                .cursor_pointer()
                                .font_weight(FontWeight::MEDIUM)
                                .child("Undo")
                                .children(undo_caps.iter().cloned().map(ink_kbd))
                                .on_click(cx.listener(|this, _, window, cx| this.run(sc::UNDO, window, cx))),
                        )
                    })
                    .when(!toast.undo && !error, |d| d.pr(px(14.))),
            );
        }
        any.then(|| appear(stack, "toast-in", self.reduce_motion))
    }

    pub(crate) fn render_overlays(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> Vec<AnyElement> {
        let mut out = Vec::new();
        let mut toasts = None;
        if self.signed_in() {
            let status = self.render_status_pill();
            let lift = if status.is_some() { super::status::PILL_CLEARANCE } else { 0. };
            out.extend(status);
            if self.floating_composer() {
                out.extend(self.render_compose_popout(window, cx));
            }
            out.extend(self.render_minimized_draft(cx));
            toasts = self.render_toasts(lift, cx);
        }
        match self.overlay.clone() {
            Overlay::Palette | Overlay::Picker(_) => out.push(self.render_palette(window, cx)),
            Overlay::Help => out.push(self.render_help(cx)),
            Overlay::Settings(tab) => out.push(self.render_settings(tab, window, cx)),
            Overlay::None => {}
        }
        out.extend(toasts);
        out
    }

    /// One prompt, with the mic and Write controls embedded in the same field.
    pub(super) fn render_compose_ai(&self, window: &mut Window, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        use crate::backend::DictationState;
        let t = self.theme;
        let c = self.compose.as_ref()?;
        let mut strip = div().flex().flex_col().gap(px(6.)).pb(px(8.));
        let mut any = false;
        let dictating = c.dictation.as_ref().and_then(|d| d.state.as_ref());
        let recording = matches!(dictating, Some(DictationState::Recording { .. }));
        let busy = c.dictation.is_some();
        let status = match dictating {
            Some(DictationState::Recording { started_ms, .. }) => {
                let seconds = (now_ms() - started_ms).max(0) / 1000;
                format!("{}:{:02}", seconds / 60, seconds % 60)
            }
            Some(DictationState::Transcribing { .. }) => "Transcribing…".to_owned(),
            _ => String::new(),
        };
        if let Some(edit) = &c.ai_edit {
            any = true;
            let what = if edit.feature == akatsuki_core::convex::AiFeature::Rewrite { "Rewriting" } else { "Writing" };
            strip = strip.child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(8.))
                    .text_size(px(styles::META.size))
                    .text_color(t.tertiary)
                    .child(div().w(px(1.)).h(px(14.)).bg(t.dawn))
                    .child(format!("{what}… Esc to stop")),
            );
        } else if c.prompting() && !c.reply_prompt() {
            any = true;
            let focused = c.instruction.focus_handle(cx).is_focused(window);
            let can_write = !busy && !c.instruction.read(cx).content.trim().is_empty();
            let prompt = field_frame(&t, focused)
                .rounded(px(akatsuki_tokens::radius::LG))
                .py(px(6.))
                .pr(px(6.))
                .child(icon("agent", 20., t.fg))
                .child(div().flex_1().min_w(px(0.)).child(c.instruction.clone()));
            strip = strip.child(
                prompt
                    .when(recording || (!busy && self.backend.prompt_dictation_ready()), |d| {
                        d.child(
                            div()
                                .id("dictate-prompt")
                                .size(px(30.))
                                .flex_none()
                                .flex()
                                .items_center()
                                .justify_center()
                                .rounded_full()
                                .cursor_pointer()
                                .hover(move |s| s.bg(t.surface_strong))
                                .when(recording, |d| d.child(div().size(px(12.)).rounded(px(3.)).bg(t.dawn)))
                                .when(!recording, |d| d.child(icon("mic", 17., t.secondary)))
                                .on_click(cx.listener(|this, _, window, cx| this.run(sc::COMPOSE_DICTATE, window, cx))),
                        )
                    })
                    // The timer occupies the Write button's slot so Stop stays under the pointer.
                    .when(busy, |d| {
                        d.child(div().min_w(px(64.)).flex_none().text_center().text_size(px(styles::META.size)).text_color(t.muted).child(status.clone()))
                    })
                    .when(!busy, |d| {
                        d.child(
                            pill(&t, "ai-write", "Write", Kind::Ink)
                                .w(px(64.))
                                .h(px(30.))
                                .when(!can_write, |d| d.opacity(0.4).cursor_default())
                                .when(can_write, |d| {
                                    d.on_click(cx.listener(|this, _, window, cx| this.run_ai_write(window, cx)))
                                }),
                        )
                    })
                    .child(
                        div()
                            .id("close-prompt")
                            .size(px(26.))
                            .flex_none()
                            .flex()
                            .items_center()
                            .justify_center()
                            .rounded_full()
                            .cursor_pointer()
                            .hover(move |s| s.bg(t.surface_strong))
                            .child(icon("close", 13., t.muted))
                            .on_click(cx.listener(|this, _, window, cx| this.close_ai_bar(window, cx))),
                    ),
            );
        } else if let Some(d) = dictating {
            any = true;
            let egress = match d {
                DictationState::Recording { egress, .. } | DictationState::Transcribing { egress } => egress.as_str(),
                _ => "",
            };
            strip = strip
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(8.))
                        .text_size(px(styles::META.size))
                        .text_color(t.tertiary)
                        .when(recording, |d| d.child(div().size(px(6.)).rounded_full().bg(t.dawn)).child("Listening…"))
                        .child(status)
                        .when(recording && !c.reply_prompt(), |d| {
                            d.child(
                                action(&t, "stop-dictation", "Stop").on_click(
                                    cx.listener(|this, _, window, cx| this.run(sc::COMPOSE_DICTATE, window, cx)),
                                ),
                            )
                        }),
                )
                .when(!c.reply_prompt() && !egress.is_empty(), |d| {
                    d.child(div().text_size(px(styles::CAPTION.size)).text_color(t.muted).child(egress.to_owned()))
                });
        }
        if c.ai_undo.is_some() && c.ai_edit.is_none() && !c.prompting() {
            any = true;
            let fg = t.fg;
            strip = strip.child(
                div()
                    .id("ai-undo")
                    .cursor_pointer()
                    .text_size(px(styles::META.size))
                    .text_color(t.muted)
                    .underline()
                    .hover(move |s| s.text_color(fg))
                    .child("Undo AI")
                    .on_click(cx.listener(|this, _, window, cx| this.run(crate::commands::ids::AI_UNDO, window, cx))),
            );
        }
        any.then(|| strip.into_any_element())
    }
}
