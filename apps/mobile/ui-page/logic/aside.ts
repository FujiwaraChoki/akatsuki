// What was set aside, as a plan: the same sheet a command shows, with every conversation removable. Pure.
import { type ActPlan, type AsideGroup, CATEGORY_NOUNS, countOf, type PilotRow } from "./pilot.ts";

/** "Archive six newsletters", or everything that was set aside when there are several groups. */
export function asidePlan(groups: readonly AsideGroup<PilotRow>[]): ActPlan | null {
  const threads = groups.flatMap((g) => g.threads);
  if (threads.length === 0) return null;
  const only = groups.length === 1 ? groups[0]! : null;
  const noun = (only && CATEGORY_NOUNS[only.kind]) || null;
  const title = only
    ? `Archive ${only.phrase}`
    : `Archive ${countOf(threads.length, "conversation", "conversations")}`;
  return {
    kind: "act",
    title,
    button: `Archive ${threads.length}`,
    items: threads.map((t) => ({
      threadIds: [t._id],
      name: t.lastFrom?.name || t.lastFrom?.email || "",
      line: t.subject || t.snippet,
      at: t.lastMessageAt,
      removable: threads.length > 1,
    })),
    needsConfirm: true,
    params: { verb: "archive", until: null, label: null, note: null },
    partial: false,
    wording: { noun, from: null, when: null, searched: false },
  };
}
