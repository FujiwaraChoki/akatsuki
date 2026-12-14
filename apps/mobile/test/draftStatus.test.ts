import { describe, expect, it } from "vitest";
import { addAttachment, emptyCompose, updateAttachment } from "../src/vm/compose.ts";
import { completeProviderDraft, draftRevision, draftStatusText } from "../src/vm/draftStatus.ts";

const draft = {
  ...emptyCompose("d1", "account", "me@example.com"),
  baseVersion: 2,
  subject: "Friday",
  text: "See you there.",
};
const revision = draftRevision(draft);

describe("compose save feedback", () => {
  it("shows only the confirmed state of the current edits", () => {
    expect(draftStatusText(revision, null)).toBeNull();
    expect(draftStatusText(revision, { revision, phase: "saving" })).toBe("Saving…");
    expect(draftStatusText(revision, { revision, phase: "synced" })).toBe("Draft saved");
    expect(draftStatusText(revision, { revision, phase: "local" })).toBe("Saved on device");
    expect(draftStatusText(revision, { revision, phase: "failed" })).toBe("Couldn’t save draft");
  });

  it("hides outdated successes, failures and in-flight saves immediately after editing", () => {
    const current = draftRevision({ ...draft, text: "See you tomorrow." });
    for (const phase of ["saving", "synced", "local", "failed"] as const) {
      expect(draftStatusText(current, { revision, phase })).toBeNull();
    }
  });

  it("skips untouched drafts and ignores version acknowledgements and disclosure toggles", () => {
    expect(draftRevision(emptyCompose("d2", "account", "me@example.com"))).toBe("");
    expect(draftRevision({ ...draft, baseVersion: 3, showCcBcc: true })).toBe(revision);
  });

  it("distinguishes pending addresses that can only be saved on the device", () => {
    const pending = { ...draft.pending, cc: "ana@example.com, bo@" };
    expect(draftRevision({ ...draft, pending })).not.toBe(revision);
    expect(completeProviderDraft({ ...draft, pending })).toBe(false);
    expect(completeProviderDraft({ ...draft, pending: { ...pending, cc: "ana@example.com" } })).toBe(true);
  });

  it("requires a successful upload before the draft can be reported as synced", () => {
    const uploading = addAttachment(draft, {
      key: "plan",
      filename: "plan.pdf",
      mimeType: "application/pdf",
      size: 42,
      status: "uploading",
    });
    const failed = updateAttachment(uploading, "plan", { status: "error" });
    const ready = updateAttachment(uploading, "plan", { status: "ready", uploadId: "u1" });
    expect(new Set([revision, ...[uploading, failed, ready].map(draftRevision)]).size).toBe(4);
    expect(completeProviderDraft(uploading)).toBe(false);
    expect(completeProviderDraft(failed)).toBe(false);
    expect(completeProviderDraft(ready)).toBe(true);
  });
});
