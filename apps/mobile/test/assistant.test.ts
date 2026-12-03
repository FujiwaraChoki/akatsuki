// The assistant's pure parts (§12.8, §12.9): the people of a conversation, when a conversation is prepared by
// itself and when the menu offers it, what the brief shows for each state, memory edits and merges, the evidence
// `learn` reads, consent version 2 and the device key's layout in SecureStore.
import {
  type AiConsent,
  type BriefState,
  EMPTY_MEMORY,
  type Memory,
  renderContext,
  type ThreadBrief,
} from "@akatsuki/ai";
import { describe, expect, it } from "vitest";
import {
  CONSENT_VERSION,
  consentAfterToggle,
  consentOutdated,
  consentText,
  FEATURE_ROWS,
  proactiveOn,
} from "../src/vm/aiSettings.ts";
import {
  briefMode,
  briefPanel,
  correspondentsFor,
  editMemory,
  joinDeviceRecord,
  lastFromSelf,
  mergeMemory,
  parseMemory,
  personOf,
  removeFact,
  removePerson,
  seedMemory,
  sentSamples,
  showPrepareItem,
  splitDeviceRecord,
  threadPeople,
  vaultStatusText,
} from "../src/vm/assistant.ts";

const self = new Set(["sam@example.org", "s@example.org"]);
const v2: AiConsent = { grantedAt: 1, version: 2, autoTriage: false, syncVoiceProfile: false };
const v1: AiConsent = { ...v2, version: 1 };
const brief: ThreadBrief = {
  tldr: "Mia needs the head count by Friday.",
  points: ["Budget is CHF 4,000."],
  asks: ["Confirm the head count"],
  deadlines: [
    { text: "Head count", due: "2026-10-16" },
    { text: "Invoice", due: null },
  ],
  replies: [
    { label: "Confirm", body: "Hi Mia,\n\n14 people.\n\nSam" },
    { label: "Ask for time", body: "Hi Mia,\n\nCan I confirm on Monday?\n\nSam" },
  ],
};
const memory: Memory = {
  ...EMPTY_MEMORY,
  about: "Operations lead.",
  voice: "Short.",
  people: [{ email: "mia@example.com", note: "Books venues." }],
  facts: ["Offsite in November."],
  learnedAt: 100,
  seenUntil: 90,
};

describe("the people of a conversation", () => {
  const messages = [
    {
      from: { name: "Mia", email: "Mia@example.com" },
      to: [{ email: "sam@example.org" }],
      cc: [{ email: "lee@example.net" }],
    },
    { from: { email: "sam@example.org" }, to: [{ name: "Mia Example", email: "mia@example.com" }] },
    { from: { email: "pat@example.net" }, to: [{ email: "S@example.org" }, { email: "mia@example.com" }] },
  ];

  it("lists the others, latest sender first, without the user's own addresses", () => {
    expect(threadPeople(messages, self)).toEqual([
      { email: "pat@example.net" },
      { email: "mia@example.com" },
      { email: "lee@example.net" },
    ]);
  });

  it("stops at 12", () => {
    const many = [{ from: null, to: Array.from({ length: 30 }, (_, i) => ({ email: `p${i}@example.com` })) }];
    expect(threadPeople(many, self)).toHaveLength(12);
  });

  it("joins them with the account's counts and VIP marks, and renders the context", () => {
    const people = threadPeople(messages, self);
    const c = correspondentsFor(people, [
      { email: "mia@example.com", name: "Mia Example", sentCount: 4, receivedCount: 7, vip: true },
    ]);
    expect(c).toEqual([
      { email: "pat@example.net" },
      { email: "mia@example.com", name: "Mia Example", sentCount: 4, receivedCount: 7, vip: true },
      { email: "lee@example.net" },
    ]);
    expect(correspondentsFor(people, undefined)).toEqual(people);
    const person = personOf("Sam", self);
    expect(person).toEqual({ name: "Sam", addresses: ["s@example.org", "sam@example.org"] });
    const text = renderContext({ person, memory, correspondents: c });
    expect(text).toContain("Addresses: s@example.org, sam@example.org");
    expect(text).toContain(
      "- Mia Example <mia@example.com>: Books venues. Marked as VIP by the user. 4 sent to them, 7 received from them.",
    );
    expect(text).toContain("- pat@example.net: No earlier mail with them.");
  });

  it("knows whether the user had the last word", () => {
    expect(lastFromSelf([], self)).toBe(false);
    expect(lastFromSelf([{ from: { email: "mia@example.com" } }], self)).toBe(false);
    expect(lastFromSelf([{ from: { email: "SAM@example.org" } }], self)).toBe(true);
    expect(lastFromSelf([{ from: { email: "alias@example.com" }, isOutbound: true }], self)).toBe(true);
  });
});

describe("how a conversation gets its brief", () => {
  const thread = { messageCount: 1, lastFromSelf: false, textChars: 200 };

  it("is automatic with the newer consent, for mail worth preparing", () => {
    expect(briefMode(v2, true, thread)).toEqual({ kind: "auto", replies: true });
    expect(briefMode(v2, true, { ...thread, lastFromSelf: true, messageCount: 4 })).toEqual({
      kind: "auto",
      replies: false,
    });
  });

  it("skips machine mail, answered short exchanges and a feature that cannot run", () => {
    expect(briefMode(v2, true, { ...thread, lastFromSelf: true })).toEqual({ kind: "skip" });
    expect(
      briefMode(v2, true, { ...thread, triage: { category: "newsletters", needsReply: false } }),
    ).toEqual({ kind: "skip" });
    expect(briefMode(v2, false, thread)).toEqual({ kind: "skip" });
  });

  it("is one menu item under the older consent or with the switch off", () => {
    expect(briefMode(v1, true, thread)).toEqual({ kind: "manual", replies: true });
    expect(briefMode({ ...v2, proactive: false }, false, { ...thread, lastFromSelf: true })).toEqual({
      kind: "manual",
      replies: false,
    });
    expect(showPrepareItem(briefMode(v1, true, thread))).toBe(true);
    expect(showPrepareItem(briefMode(v2, true, thread))).toBe(false);
    expect(showPrepareItem(briefMode(v2, true, { ...thread, lastFromSelf: true }))).toBe(false);
  });

  it("is off without consent or without messages", () => {
    expect(briefMode({ autoTriage: false, syncVoiceProfile: false }, true, thread)).toEqual({ kind: "off" });
    expect(briefMode(null, true, thread)).toEqual({ kind: "off" });
    expect(briefMode(v2, true, { ...thread, messageCount: 0 })).toEqual({ kind: "off" });
    expect(showPrepareItem({ kind: "off" })).toBe(false);
  });
});

describe("what the brief shows", () => {
  const empty: ThreadBrief = { tldr: "", points: [], asks: [], deadlines: [], replies: [] };

  it("nothing while idle", () => {
    expect(briefPanel({ status: "idle" })).toMatchObject({ visible: false, replies: [], error: null });
  });

  it("a spinner, then the line as it streams; replies only once it is done", () => {
    const starting: BriefState = { status: "running", brief: empty };
    expect(briefPanel(starting)).toMatchObject({ visible: true, busy: true, tldr: "" });
    const streaming: BriefState = { status: "running", brief: { ...brief, tldr: "Mia needs" } };
    const p = briefPanel(streaming);
    expect(p).toMatchObject({ visible: true, busy: true, tldr: "Mia needs" });
    expect(p.replies).toEqual([]);
  });

  it("everything when done, with due dates beside deadlines", () => {
    const p = briefPanel({ status: "done", brief });
    expect(p).toMatchObject({
      visible: true,
      busy: false,
      tldr: brief.tldr,
      asks: ["Confirm the head count"],
      points: ["Budget is CHF 4,000."],
      deadlines: ["Head count (2026-10-16)", "Invoice"],
      error: null,
    });
    expect(p.replies.map((r) => r.label)).toEqual(["Confirm", "Ask for time"]);
  });

  it("stays out of the way when the answer is empty, and keeps replies when hidden", () => {
    expect(briefPanel({ status: "done", brief: empty }).visible).toBe(false);
    const repliesOnly = briefPanel({ status: "done", brief: { ...empty, replies: brief.replies } });
    expect(repliesOnly.visible).toBe(false);
    expect(repliesOnly.replies).toHaveLength(2);
    const hidden = briefPanel({ status: "done", brief }, { hidden: true });
    expect(hidden.visible).toBe(false);
    expect(hidden.tldr).toBe("");
    expect(hidden.replies).toHaveLength(2);
  });

  it("one line for an error, with Retry only when retrying can help", () => {
    const p = briefPanel({
      status: "error",
      code: "quota_exceeded",
      message: "Out of budget.",
      retryable: false,
    });
    expect(p).toMatchObject({ visible: true, error: { message: "Out of budget.", retryable: false } });
    expect(p.replies).toEqual([]);
  });
});

describe("memory", () => {
  it("takes its style from the older voice profile only while empty", () => {
    expect(seedMemory(null, "Opens with Hi.").voice).toBe("Opens with Hi.");
    expect(seedMemory(null, "  ")).toBe(EMPTY_MEMORY);
    expect(seedMemory(memory, "Other").voice).toBe("Short.");
  });

  it("parses the decrypted blob and survives garbage", () => {
    expect(parseMemory(null)).toBeNull();
    expect(parseMemory("not json")).toBeNull();
    expect(parseMemory(JSON.stringify(memory))).toEqual(memory);
    expect(parseMemory('{"about":7}')).toEqual(EMPTY_MEMORY);
  });

  it("edits, removes and clamps", () => {
    expect(editMemory(memory, { about: "a".repeat(5000) }).about).toHaveLength(1200);
    expect(editMemory(memory, { voice: " Formal. " }).voice).toBe("Formal.");
    expect(removePerson(memory, "mia@example.com").people).toEqual([]);
    expect(removeFact(memory, "Offsite in November.").facts).toEqual([]);
    expect(removeFact(memory, "other").facts).toHaveLength(1);
  });

  it("merges with what another device saved: local text wins, lists are joined", () => {
    const remote: Memory = {
      ...EMPTY_MEMORY,
      about: "Remote about.",
      voice: "Remote voice.",
      people: [
        { email: "mia@example.com", note: "Old note." },
        { email: "lee@example.net", note: "Price lists." },
      ],
      facts: ["Offsite in November.", "Office moves in March."],
      learnedAt: 500,
      seenUntil: 10,
    };
    const merged = mergeMemory(remote, { ...memory, voice: "" });
    expect(merged.about).toBe("Operations lead.");
    expect(merged.voice).toBe("Remote voice.");
    expect(merged.people).toEqual([
      { email: "mia@example.com", note: "Books venues." },
      { email: "lee@example.net", note: "Price lists." },
    ]);
    expect(merged.facts).toEqual(["Offsite in November.", "Office moves in March."]);
    expect(merged.learnedAt).toBe(500);
    expect(merged.seenUntil).toBe(90);
    expect(mergeMemory(null, memory)).toBe(memory);
  });

  it("reads only new sent mail with text, newest first, at most 12", () => {
    const candidates = Array.from({ length: 20 }, (_, i) => ({
      to: [{ email: `P${i}@Example.com` }],
      cc: [{ email: "cc@example.com" }],
      date: i + 1,
      text: i === 19 ? "   " : `message ${i}`,
    }));
    const samples = sentSamples(candidates, 3);
    expect(samples).toHaveLength(12);
    expect(samples[0]).toEqual({ to: ["p18@example.com", "cc@example.com"], date: 19, text: "message 18" });
    expect(samples.every((s) => s.date > 3)).toBe(true);
    expect(sentSamples(candidates, 100)).toEqual([]);
  });

  it("says where the vault stands", () => {
    expect(vaultStatusText("ready")).toContain("end-to-end encrypted");
    expect(vaultStatusText("waiting")).toContain("recovery code");
  });
});

describe("consent version 2", () => {
  it("says what happens by itself and where the memory lives", () => {
    const text = consentText({ kind: "akatsuki" });
    expect(text).toContain("prepared automatically");
    expect(text).toContain("memory");
    expect(text).toContain("end-to-end encrypted");
    expect(text).toContain("Sent to Akatsuki for processing, not stored");
    expect(CONSENT_VERSION).toBe(2);
  });

  it("stamps the version on, and turning AI off stops triage but keeps the other choices", () => {
    const base: AiConsent = { autoTriage: true, syncVoiceProfile: true, proactive: false };
    expect(consentAfterToggle(base, true, 42)).toEqual({ ...base, grantedAt: 42, version: 2 });
    expect(consentAfterToggle({ ...base, grantedAt: 1, version: 2 }, false, 42)).toEqual({
      autoTriage: false,
      syncVoiceProfile: true,
      proactive: false,
    });
  });

  it("asks an older consent to be renewed before anything runs by itself", () => {
    expect(consentOutdated(v1)).toBe(true);
    expect(consentOutdated(v2)).toBe(false);
    expect(consentOutdated({ autoTriage: false, syncVoiceProfile: false })).toBe(false);
    expect(proactiveOn(v1)).toBe(false);
    expect(proactiveOn(v2)).toBe(true);
    expect(proactiveOn({ ...v2, proactive: false })).toBe(false);
  });

  it("routes the new features and no longer lists the ones they replace", () => {
    const features = FEATURE_ROWS.map((r) => r.feature);
    for (const f of ["thread_brief", "write", "learn"]) expect(features).toContain(f);
    for (const f of ["summarize", "instant_reply", "compose"]) expect(features).not.toContain(f);
  });
});

describe("the device key in SecureStore", () => {
  it("is kept as two entries, each under the 2,048-byte guideline", () => {
    const record = JSON.stringify({ publicKey: "P".repeat(1624), secretKey: "S".repeat(44) });
    const parts = splitDeviceRecord(record)!;
    expect(parts.public.length).toBeLessThan(2048);
    expect(parts.secret).toHaveLength(44);
    expect(joinDeviceRecord(parts.secret, parts.public)).toBe(record);
    expect(joinDeviceRecord(null, parts.public)).toBeNull();
    expect(splitDeviceRecord("garbage")).toBeNull();
    expect(splitDeviceRecord('{"publicKey":1}')).toBeNull();
  });
});
