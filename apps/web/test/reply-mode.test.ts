// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { MessageMeta, ThreadDetail } from "../src/backend/types.ts";
import {
  draftFor,
  emptyDraft,
  type LocalDraft,
  switchReplyMode,
  toDraftContent,
} from "../src/compose/model.ts";
import { textToHtml } from "../src/compose/text.ts";

const me = { email: "me@example.com" };
const author = { email: "author@example.com" };
const team = { email: "team@example.com" };
const other = { email: "other@example.com" };
const privateAddress = { email: "private@example.com" };
const ctx = { accounts: [], identities: [], myEmails: new Set([me.email]) };
const message = {
  _id: "original",
  from: author,
  replyTo: [team],
  to: [me, other],
  cc: [team, me, { email: "cc@example.com" }],
  bcc: [privateAddress],
  subject: "Agenda",
  isDraft: false,
} as MessageMeta;
const detail = {
  thread: { _id: "thread", subject: "Agenda" },
  account: { _id: "account", email: me.email },
  messages: [message],
} as unknown as ThreadDetail;

describe("switchReplyMode", () => {
  it("keeps an open draft, its chosen sender, its quote and its original target when mail arrives", () => {
    const reply: LocalDraft = {
      ...draftFor(detail, "reply", ctx),
      identityEmail: "alias@example.com",
      body: "Thanks!\n\n— Me",
      quoted: "On Monday, Author wrote:\n> Original",
      version: 4,
      savedAt: 123,
      readReceipt: true,
      followUp: "3d",
    };
    const newer = { ...message, _id: "newer" as MessageMeta["_id"], replyTo: [privateAddress] };
    const updated = { ...detail, messages: [message, newer] };
    const all = switchReplyMode(reply, "reply_all", updated, ctx);
    expect(all).toEqual({
      ...reply,
      mode: "reply_all",
      to: [team],
      cc: [other, { email: "cc@example.com" }],
      replyAllAddedCc: [other.email, "cc@example.com"],
      showCc: true,
    });
    expect(switchReplyMode(all, "reply", updated, ctx)).toEqual(reply);
    expect(toDraftContent(all, textToHtml)?.text).toBe(`${reply.body}\n\n${reply.quoted}`);
  });

  it("keeps edited recipients private and does not restore a removed To or duplicate a manually added Cc", () => {
    const reply = {
      ...draftFor(detail, "reply", ctx),
      to: [author],
      cc: [{ email: "cc@example.com", name: "Manually added" }],
      bcc: [{ email: "OTHER@example.com" }],
      showCc: true,
      showBcc: true,
    };
    const all = switchReplyMode(reply, "reply_all", detail, ctx);
    expect(all.to).toEqual([author]);
    expect(all.cc).toEqual(reply.cc);
    expect(all.bcc).toEqual(reply.bcc);
    expect(switchReplyMode(all, "reply", detail, ctx)).toEqual(reply);
  });

  it("changes the subject, audience and original together, keeping uploads across a forward", () => {
    const reply: LocalDraft = {
      ...draftFor(detail, "reply_all", ctx),
      bcc: [privateAddress],
      showBcc: true,
      body: "Please review.",
      quoted: "> Original",
      attachments: [
        { key: "a", filename: "a.pdf", size: 5, mimeType: "application/pdf", status: "uploading" },
        { key: "b", filename: "b.pdf", size: 6, mimeType: "application/pdf", status: "ready", uploadId: "b" },
      ],
    };
    const forward = switchReplyMode(reply, "forward", detail, ctx);
    expect(forward).toEqual({
      ...reply,
      mode: "forward",
      to: [],
      cc: [],
      replyAllAddedCc: undefined,
      bcc: [],
      showCc: false,
      showBcc: false,
      subject: "Fwd: Agenda",
      quoted: null,
      quoteOf: message._id,
      forwardOfMessageId: message._id,
      inReplyToMessageId: undefined,
    });
    expect(toDraftContent(forward, textToHtml)).not.toHaveProperty("inReplyToMessageId");
    const loaded: LocalDraft = {
      ...forward,
      to: [privateAddress],
      quoted: "Forwarded message\nOriginal",
      attachments: [
        ...forward.attachments,
        {
          key: "fwd-1",
          filename: "orig.pdf",
          size: 1,
          mimeType: "application/pdf",
          status: "ready",
          fromMessageId: message._id,
          partId: "1",
        },
      ],
    };
    const back = switchReplyMode(loaded, "reply", detail, ctx);
    expect(back).toMatchObject({
      mode: "reply",
      to: [team],
      cc: [],
      bcc: [],
      subject: "Re: Agenda",
      quoted: null,
      inReplyToMessageId: message._id,
      quoteOf: message._id,
      attachments: reply.attachments,
    });
    const content = toDraftContent(back, textToHtml);
    expect(content).not.toHaveProperty("forwardOfMessageId");
    expect(content?.text).toBe(reply.body);
    expect(content?.attachments).toEqual([{ uploadId: "b" }]);
  });

  it("preserves custom subjects and does not append a second original to an adopted draft", () => {
    const adopted = {
      ...draftFor(detail, "reply", ctx),
      subject: "New plan",
      body: "Thanks!\n\n> Already included.",
      quoteOf: undefined,
    };
    const forward = switchReplyMode(adopted, "forward", detail, ctx);
    expect(forward.subject).toBe(adopted.subject);
    expect(forward.quoteOf).toBeUndefined();
    expect(toDraftContent(forward, textToHtml)?.text).toBe(adopted.body);
  });

  it("ignores stale switches and never resets the current action or a new message", () => {
    const reply = draftFor(detail, "reply", ctx);
    const fresh = emptyDraft();
    expect(switchReplyMode(fresh, "reply_all", detail, ctx)).toBe(fresh);
    expect(switchReplyMode(reply, "reply", detail, ctx)).toBe(reply);
    expect(switchReplyMode(reply, "forward", { ...detail, messages: [] }, ctx)).toBe(reply);
    const stale = { ...reply, threadId: "other" };
    expect(switchReplyMode(stale, "reply_all", detail, ctx)).toBe(stale);
  });
});
