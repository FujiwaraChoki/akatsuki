//! The sidebar holds folders and labels. Split tabs and selection actions share the top bar.

use gpui::{AnyElement, Context, Focusable, FontWeight, Window, div, prelude::*, px};

use akatsuki_shortcuts::ids as sc;

use super::widgets::{Kind, action, avatar, count_el, crumb, ghost, icon, key_text, label, pill};
use super::workspace::{Overlay, PickerKind, Workspace};
use crate::backend::SessionState;
use crate::commands::ids as cmd;
use crate::keys::caps;
use crate::theme::{fonts, styles};
use crate::vm::mail::Folder;

fn folder_command(f: &Folder) -> &'static str {
    match f {
        Folder::Home => sc::GO_HOME,
        Folder::Inbox => sc::GO_INBOX,
        Folder::Starred => sc::GO_STARRED,
        Folder::Snoozed => sc::GO_SNOOZED,
        Folder::Reminders => sc::GO_REMINDERS,
        Folder::Sent => sc::GO_SENT,
        Folder::Drafts => sc::GO_DRAFTS,
        Folder::All => sc::GO_ALL,
        Folder::Spam => sc::GO_SPAM,
        Folder::Trash => sc::GO_TRASH,
        Folder::Label { .. } | Folder::Search { .. } => sc::GO_LABEL,
    }
}

impl Workspace {
    pub(crate) fn render_sidebar(&mut self, _window: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let t = self.theme;
        let km = self.settings.keymap.keymap();
        let demo = matches!(self.session, SessionState::SignedIn { demo: true, .. });
        let (labels, accounts) = {
            let store = self.store();
            (store.labels(None).unwrap_or_default(), store.accounts().unwrap_or_default())
        };
        let mut folders = div().flex().flex_col().gap(px(2.)).mt(px(4.));
        let mut more = div().flex().flex_col().gap(px(2.));
        for (i, f) in Folder::SYSTEM.iter().enumerate() {
            let active = self.vm.folder == *f;
            let secondary = matches!(f, Folder::Reminders | Folder::All | Folder::Spam | Folder::Trash);
            // A keyboard jump to a secondary folder must still show where we are.
            if secondary && !self.more_folders && !active {
                continue;
            }
            let n = match f {
                Folder::Home => self.home.view.items.len(),
                Folder::Inbox | Folder::Drafts | Folder::Spam => {
                    f.label_key().and_then(|k| self.unread.get(k)).copied().unwrap_or(0)
                }
                _ => 0,
            };
            let id = folder_command(f);
            let row = ghost(&t, ("folder", i), active)
                .child(div().flex_1().child(f.title()))
                .when(n > 0, |d| d.child(count_el(&t, n)))
                .on_click(cx.listener(move |this, _, window, cx| this.run(id, window, cx)));
            if secondary && self.more_folders {
                more = more.child(row);
            } else {
                folders = folders.child(row);
            }
        }
        folders = folders
            .child(
                ghost(&t, "more-folders", false)
                    .child(if self.more_folders { "Less" } else { "More" })
                    .child(icon(if self.more_folders { "chevron-up" } else { "chevron-down" }, 12., t.muted))
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.more_folders = !this.more_folders;
                        cx.notify();
                    })),
            )
            .when(self.more_folders, |d| d.child(more));
        let user_labels: Vec<_> =
            labels.iter().filter(|l| !l.hidden && !l.pending_delete && l.role.is_none()).collect();
        let mut label_list = div().flex().flex_col().gap(px(1.));
        for (i, l) in user_labels.iter().enumerate() {
            let key = l.label_key.clone();
            let active = matches!(&self.vm.folder, Folder::Label { key: k, .. } if *k == key);
            let n = self.unread.get(&key).copied().unwrap_or(0);
            label_list = label_list.child(
                ghost(&t, ("label", i), active)
                    .h(px(26.))
                    .child(div().flex_1().min_w(px(0.)).truncate().child(l.name.clone()))
                    .child(count_el(&t, n))
                    .on_click(cx.listener(move |this, _, window, cx| {
                        let id = format!("{}{key}", cmd::GO_LABEL_PREFIX);
                        this.run(&id, window, cx);
                    })),
            );
        }
        // Keep the account hue on the switcher and its picker, without a second account list.
        let active_account = match accounts.as_slice() {
            [only] => Some(only),
            _ => self.vm.account.as_ref().and_then(|id| accounts.iter().find(|a| a.id.as_str() == id)),
        };
        let switcher = match active_account {
            Some(a) => a.email.clone(),
            None if accounts.len() > 1 => "All accounts".to_owned(),
            None => "Inbox".to_owned(),
        };
        let footer = |text: &'static str, id: &'static str| {
            ghost(&t, id, false)
                .text_size(px(styles::META.size))
                .child(div().flex_1().child(text))
                .child(key_text(&t, &caps(id, km)))
                .on_click(cx.listener(move |this, _, window, cx| this.run(id, window, cx)))
        };
        div()
            .id("sidebar")
            .w(px(akatsuki_tokens::layout::SIDEBAR_WIDTH))
            .h_full()
            .flex_none()
            .flex()
            .flex_col()
            .px(px(8.))
            .pb(px(12.))
            .bg(t.surface)
            .border_r_1()
            .border_color(t.line)
            .child(
                div()
                    .id("switcher")
                    .flex_none()
                    .h(px(akatsuki_tokens::layout::TOOLBAR_HEIGHT))
                    .flex()
                    .items_center()
                    .gap(px(6.))
                    .px(px(12.))
                    // Clear of the macOS traffic lights (the title bar is transparent there).
                    .when(cfg!(target_os = "macos"), |d| d.pl(px(76.)))
                    .font_weight(FontWeight::MEDIUM)
                    .when_some(active_account, |d, a| d.child(avatar(&t, None, &a.email, 20.)))
                    .child(div().min_w(px(0.)).truncate().child(switcher))
                    .when(accounts.len() > 1, |d| {
                        d.cursor_pointer().child(icon("chevron-down", 12., t.muted)).on_click(cx.listener(
                            |this, _, window, cx| this.open_palette(Overlay::Picker(PickerKind::Account), window, cx),
                        ))
                    })
                    .when(demo, |d| d.child(div().flex_1()).child(crumb(&t, "Demo"))),
            )
            .child(
                div()
                    .id("folder-list")
                    .flex_1()
                    .min_h(px(0.))
                    .overflow_y_scroll()
                    .child(folders)
                    .when(!user_labels.is_empty(), |d| {
                        d.child(div().mt(px(20.)).mb(px(4.)).px(px(12.)).child(label(&t, "Labels"))).child(label_list)
                    }),
            )
            .children(self.render_sync_status(cx))
            .child(footer("Commands", sc::PALETTE_OPEN))
            .child(footer("Settings", sc::SETTINGS_OPEN))
    }

    /// The 44 px top bar over the list and reader.
    pub(crate) fn render_header(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let t = self.theme;
        let searching = self.search.focus_handle(cx).is_focused(window)
            || matches!(self.vm.folder, Folder::Search { .. })
            || self.search_error.is_some();
        let bar = div()
            .relative()
            .flex_none()
            .h(px(akatsuki_tokens::layout::TOOLBAR_HEIGHT))
            .flex()
            .items_center()
            .gap(px(16.))
            .pl(px(20.))
            .pr(px(12.))
            .border_b_1()
            .border_color(t.line)
            .bg(t.bg);
        if searching {
            let error = self.search_error.clone();
            return bar
                .child(icon("search", 14., t.muted))
                .child(div().flex_1().min_w(px(0.)).text_size(px(14.)).child(self.search.clone()))
                .when_some(error, |d, e| {
                    d.child(div().flex_none().text_size(px(styles::META.size)).text_color(t.accent_text).child(e))
                })
                .children(self.render_search_status(cx))
                .child(
                    action(&t, "search-close", "Close")
                        .on_click(cx.listener(|this, _, window, cx| this.run(sc::SEARCH_CLOSE, window, cx))),
                )
                .into_any_element();
        }
        // Bulk selection replaces the tabs in place.
        let selected = self.vm.selected.len();
        if selected > 0 {
            let mut row = bar
                .gap(px(2.))
                .text_size(px(styles::META.size))
                .child(div().font_weight(FontWeight::MEDIUM).mr(px(8.)).child(format!("{selected} selected")));
            let snooze = if self.vm.folder == Folder::Home { "Snooze until tomorrow" } else { "Snooze" };
            for (id, what) in [
                (sc::THREAD_ARCHIVE, "Archive"),
                (sc::THREAD_SNOOZE, snooze),
                (sc::THREAD_LABEL, "Label"),
                (sc::THREAD_TRASH, "Trash"),
            ] {
                row = row.child(
                    action(&t, id, what).on_click(cx.listener(move |this, _, window, cx| this.run(id, window, cx))),
                );
            }
            return row
                .child(div().flex_1())
                .child(action(&t, "clear-selection", "Clear").on_click(cx.listener(|this, _, _, cx| {
                    this.vm.clear_selection();
                    cx.notify();
                })))
                .into_any_element();
        }
        let mut row = div().id("mailbox-tabs").h_full().flex_1().min_w(px(0.)).flex().items_center().gap(px(20.));
        if self.vm.folder == Folder::Inbox && !self.vm.tabs.is_empty() {
            row = row.overflow_x_scroll();
            let tab = |active: bool, name: String, n: Option<usize>| {
                div()
                    .relative()
                    .flex_none()
                    .h_full()
                    .flex()
                    .items_center()
                    .gap(px(6.))
                    .cursor_pointer()
                    .text_color(if active { t.fg } else { t.muted })
                    .child(name)
                    .when_some(n.filter(|n| *n > 0), |d, n| {
                        d.child(
                            div()
                                .font_family(fonts::MONO)
                                .text_size(px(styles::CAPTION.size))
                                .text_color(t.muted)
                                .child(super::widgets::count(n)),
                        )
                    })
                    .when(active, |d| d.child(div().absolute().left_0().bottom_0().w_full().h(px(2.)).bg(t.fg)))
            };
            for (i, s) in self.vm.tabs.iter().enumerate() {
                let active = self.vm.tab.as_ref() == Some(&s.key);
                let n = s.show_count.then(|| self.unread.get(&s.key).copied().unwrap_or(0));
                let key = s.key.clone();
                row = row.child(tab(active, s.name.clone(), n).id(("tab", i)).on_click(cx.listener(
                    move |this, _, window, cx| this.run(&format!("{}{key}", cmd::GO_SPLIT_PREFIX), window, cx),
                )));
            }
        } else {
            row = row.child(div().truncate().font_weight(FontWeight::MEDIUM).child(self.vm.folder.title()));
        }
        bar.child(row)
            .child(
                action(&t, "search-open", "Search")
                    .child(icon("search", 14., t.tertiary))
                    .on_click(cx.listener(|this, _, window, cx| this.run(sc::SEARCH_OPEN, window, cx))),
            )
            .child(
                pill(&t, "compose-open", "Compose", Kind::Ink)
                    .h(px(30.))
                    .on_click(cx.listener(|this, _, window, cx| this.run(sc::COMPOSE_NEW, window, cx))),
            )
            .into_any_element()
    }

    /// Next to the search field: where results come from, and "Search the full mailbox"
    /// (§11.2 backend 2) when the server could not apply part of the query or the user wants more.
    fn render_search_status(&mut self, cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let t = self.theme;
        let Folder::Search { query } = &self.vm.folder else { return None };
        let st = &self.search_state;
        if st.query != *query {
            return None;
        }
        let text = if st.provider_pending {
            "Searching the full mailbox…".to_owned()
        } else if let Some(e) = &st.provider_error {
            e.clone()
        } else if st.provider_done {
            "Includes the full mailbox".to_owned()
        } else if st.server_pending {
            "Checking the server…".to_owned()
        } else if !st.unsupported.is_empty() {
            format!("{} needs the full mailbox", st.unsupported.join(", "))
        } else {
            String::new()
        };
        Some(
            div()
                .flex_none()
                .flex()
                .items_center()
                .gap(px(10.))
                .text_size(px(styles::META.size))
                .text_color(t.muted)
                .child(text)
                .when(!st.provider_pending && !st.provider_done, |d| {
                    d.child(
                        div()
                            .id("search-full")
                            .cursor_pointer()
                            .text_color(t.fg)
                            .underline()
                            .child("Search the full mailbox")
                            .on_click(cx.listener(|this, _, window, cx| this.run(sc::SEARCH_FULL_MAILBOX, window, cx))),
                    )
                })
                .into_any_element(),
        )
    }
}
