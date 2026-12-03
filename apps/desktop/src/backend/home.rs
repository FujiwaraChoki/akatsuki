//! The Home brief (`brief`, §12.1): headers and snippets of the first Home items, why each is there and
//! how old it is go to the user's AI route; the answer streams back as [`Event::Ai`] objects and is
//! cached on this device per day and inputs.

use std::sync::Arc;

use akatsuki_ai::brief::{BriefItem, brief_vars};
use akatsuki_ai::{ROUTING, resolve};
use akatsuki_core::convex::AiFeature;
use akatsuki_core::time::now_ms;

use super::Backend;

impl Backend {
    /// Whether the brief can run: AI consent and a route for `brief`.
    pub fn brief_ready(&self) -> bool {
        self.ai_settings()
            .is_some_and(|s| s.consent.granted_at.is_some() && resolve(AiFeature::Brief, &s, &ROUTING).is_ok())
    }

    /// The `to` of a thread's newest message (the brief's items carry recipients like triage).
    pub fn newest_recipients(&self, thread_id: &str) -> Vec<akatsuki_core::model::Addr> {
        let store = self.store.lock().unwrap_or_else(|e| e.into_inner());
        store
            .messages(thread_id)
            .ok()
            .and_then(|m| m.into_iter().rev().find(|m| !m.is_draft))
            .map_or_else(Vec::new, |m| m.to)
    }

    /// Writes the brief for `items` (screen order; only the first 25 are sent). Returns the request and
    /// the item keys of its answer.
    pub fn run_brief(
        self: &Arc<Self>,
        items: &[BriefItem],
        user_name: &str,
        tz: &str,
    ) -> Result<(u64, Vec<(String, String)>), String> {
        if items.is_empty() {
            return Err("Nothing on Home.".into());
        }
        let (vars, keys) = brief_vars(items, user_name, tz, now_ms()).map_err(|e| e.to_string())?;
        let request = self.stream_feature(AiFeature::Brief, vars)?;
        Ok((request, keys))
    }
}
