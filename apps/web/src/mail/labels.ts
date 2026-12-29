// Which labels a person sees and which they may change. Pure, so that every interface can use it without the sidebar.
import type { LabelView } from "../backend/types.ts";

/** Labels worth listing: user labels, categories, keywords and non-system folders that are not hidden. */
export function visibleLabels(labels: readonly LabelView[]): LabelView[] {
  return labels
    .filter(
      (l) => !l.hidden && !l.pendingDelete && l.kind !== "system" && l.role !== "archive" && l.role !== "all",
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Labels the user can rename or delete: not system labels, roles or folders. */
export function editableLabels(labels: readonly LabelView[]): LabelView[] {
  return visibleLabels(labels).filter((l) => !l.role && !l.exclusive);
}
