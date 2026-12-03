// The one brief store of this phone (ARCHITECTURE §12.9): every surface showing a conversation (the thread
// screen, the iPhone Duo reading pane) reads the same entry, a brief runs once per state of its thread, and
// finished briefs are kept in the SQLite key-value table, which sign-out wipes.
import { createBriefStore } from "@akatsuki/ai";
import { kvGet, kvSet } from "./db";

export const briefStore = createBriefStore({
  storage: {
    get: (key) => kvGet<string>(key),
    set: (key, value) => kvSet(key, value),
  },
});
