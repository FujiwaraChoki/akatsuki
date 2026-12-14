import { attachmentsOf, type ComposeState, isBlank, parseAddressList } from "./compose.ts";

export type DraftProgress = {
  revision: string;
  phase: "saving" | "synced" | "local" | "failed";
};

/** The editor also contains unfinished addresses and files still awaiting upload.
 * Exclude purely visual changes and provider acknowledgements from the debounce. */
export function draftRevision(s: ComposeState): string {
  if (isBlank(s)) return "";
  return JSON.stringify([
    s.clientDraftId,
    s.accountId,
    s.identityEmail,
    s.to,
    s.cc,
    s.bcc,
    s.pending,
    s.subject,
    s.text,
    attachmentsOf(s),
  ]);
}

/** Only valid recipients and ready attachments are included in a provider draft. */
export function completeProviderDraft(s: ComposeState): boolean {
  return (
    Object.values(s.pending).every((p) => parseAddressList(p).invalid.length === 0) &&
    attachmentsOf(s).every((a) => a.status === "ready" && !!a.uploadId)
  );
}

export function draftStatusText(revision: string, progress: DraftProgress | null): string | null {
  if (!revision || progress?.revision !== revision) return null;
  return {
    saving: "Saving…",
    synced: "Draft saved",
    local: "Saved on device",
    failed: "Couldn’t save draft",
  }[progress.phase];
}
