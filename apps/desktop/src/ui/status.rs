//! The status pill (D-148; replaces the 28 px status bar of §3.1.3): one small pill at the bottom centre of the
//! window, drawn only while something is going on — accounts still syncing (with their progress), changes
//! waiting offline, or actions that failed. Actions themselves are confirmed by the toasts (overlays.rs). When
//! everything is synced and quiet, nothing is drawn.

use gpui::{AnyElement, Context, div, prelude::*, px};

use akatsuki_core::convex::schema::{AccountStatus, SyncProgress};

use super::workspace::Workspace;
use crate::theme::styles;

/// Height of the pill plus its gap, so the toasts can rise above it.
pub(crate) const PILL_CLEARANCE: f32 = 44.;

/// The pill's text for the accounts still syncing: one by address with its progress, several by count.
pub(crate) fn syncing_text(syncing: &[(String, SyncProgress)]) -> Option<String> {
    match syncing {
        [] => None,
        [(email, p)] => {
            let progress = if p.threads_done > 0 {
                let of = p.threads_estimated.map(|n| format!(" of about {}", group(n))).unwrap_or_default();
                format!(" · {}{of} conversations", group(p.threads_done))
            } else {
                "…".to_owned()
            };
            Some(format!("Syncing {email}{progress}"))
        }
        many => Some(format!("Syncing {} accounts…", many.len())),
    }
}

/// 1240 → "1,240".
fn group(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

impl Workspace {
    /// What the pill says right now, and whether it is a problem (an "!" instead of the dot).
    pub(crate) fn status_line(&self) -> Option<(String, bool)> {
        let waiting = self.store().outbox().map(|o| o.len()).unwrap_or(0);
        if waiting > 0 {
            return Some((format!("Offline · {waiting} change{} waiting", if waiting == 1 { "" } else { "s" }), false));
        }
        if !self.failures.is_empty() {
            return Some((format!("{} failed · Retry from the palette", self.failures.len()), true));
        }
        let syncing: Vec<(String, SyncProgress)> = self
            .store()
            .accounts()
            .unwrap_or_default()
            .into_iter()
            .filter(|a| matches!(a.status, AccountStatus::InitialSync | AccountStatus::Connecting))
            .map(|a| (a.email, a.progress))
            .collect();
        syncing_text(&syncing).map(|s| (s, false))
    }

    pub(crate) fn render_status_pill(&mut self, _cx: &mut Context<'_, Self>) -> Option<AnyElement> {
        let t = self.theme;
        let (text, problem) = self.status_line()?;
        Some(
            div()
                .absolute()
                .bottom(px(16.))
                .left_0()
                .right_0()
                .flex()
                .justify_center()
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(8.))
                        .h(px(32.))
                        .px(px(14.))
                        .max_w(px(640.))
                        .rounded_full()
                        .border_1()
                        .border_color(t.line)
                        .bg(t.bg)
                        .shadow(t.popover())
                        .text_size(px(styles::META.size))
                        .text_color(t.secondary)
                        .child(if problem {
                            div().text_color(t.accent_text).child("!")
                        } else {
                            div().size(px(5.)).flex_none().rounded_full().bg(t.muted)
                        })
                        .child(div().min_w(px(0.)).truncate().child(text)),
                )
                .into_any_element(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn syncing_text_reads_like_the_web_pill() {
        let p = |done, est| SyncProgress { threads_done: done, threads_estimated: est };
        assert_eq!(syncing_text(&[]), None);
        assert_eq!(syncing_text(&[("a@x.org".into(), p(0, None))]).unwrap(), "Syncing a@x.org…");
        assert_eq!(
            syncing_text(&[("a@x.org".into(), p(1240, Some(5000)))]).unwrap(),
            "Syncing a@x.org · 1,240 of about 5,000 conversations"
        );
        assert_eq!(
            syncing_text(&[("a@x.org".into(), p(0, None)), ("b@x.org".into(), p(0, None))]).unwrap(),
            "Syncing 2 accounts…"
        );
    }
}
