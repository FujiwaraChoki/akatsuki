// Home view-model (D-140): grouping in `mail.home`'s order, why lines, the "what" line (AI or snippet), the count
// sentence shown without a brief, greeting and date, "Also today", Handled with Undo, the brief's input and when it
// is written again, and avatar batching.
import { BRIEF_ITEMS_MAX, briefVars } from "@akatsuki/ai";
import { describe, expect, it } from "vitest";
import { AvatarCache, avatarGrants, avatarTone } from "../src/vm/avatars.ts";
import {
  addHandled,
  avatarBatches,
  briefItems,
  briefSegments,
  briefStale,
  countSentence,
  dayStartOf,
  firstNameOf,
  greeting,
  greetingName,
  type HandledEntry,
  type HomeApiItem,
  type HomeData,
  type HomeThread,
  handledText,
  homeDate,
  homeItemModel,
  homeSections,
  initials,
  isHidden,
  nextDayStart,
  removeHandled,
  restLine,
} from "../src/vm/home.ts";

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 2, 9, 0); // Wed 2 Dec 2026, 09:00 UTC
const ME = new Set(["me@example.com"]);

const thread = (id: string, over: Partial<HomeThread> = {}): HomeThread => ({
  _id: id,
  accountId: "a1",
  subject: `Subject ${id}`,
  snippet: `Snippet ${id}`,
  participants: [{ name: "Lena Fischer", email: "lena@example.com" }, { email: "me@example.com" }],
  lastFrom: { name: "Lena Fischer", email: "lena@example.com" },
  lastMessageAt: NOW - 2 * 24 * H,
  sortAt: NOW - 2 * 24 * H,
  messageCount: 2,
  unreadCount: 1,
  draftCount: 0,
  hasAttachments: false,
  isBulk: false,
  labelKeys: ["sys:inbox", "sys:unread"],
  pendingOpCount: 0,
  ...over,
});

const item = (
  id: string,
  section: HomeApiItem["section"],
  reason: HomeApiItem["reason"],
  over: Partial<HomeThread> = {},
): HomeApiItem => ({ thread: thread(id, over), section, reason });

const DATA: HomeData = {
  items: [
    item("t1", "reply", "asked"),
    item("t2", "reply", "unanswered", {
      lastFrom: { name: "Kwame Mensah", email: "kwame@example.com" },
      participants: [{ name: "Kwame Mensah", email: "kwame@example.com" }],
      lastMessageAt: NOW - 5 * H,
      unreadCount: 0,
      labelKeys: ["sys:inbox"],
    }),
    item("t3", "important", "vip", { lastFrom: { name: "Noah Berg", email: "noah@x.io" } }),
    item("t4", "today", "returned", { returnedAt: NOW - H, lastMessageAt: NOW - 10 * 24 * H }),
  ],
  rest: { updates: 23, newsletters: 4, receipts: 1 },
};

describe("home sections", () => {
  it("groups items in mail.home's order with the section titles", () => {
    const s = homeSections(DATA, { now: NOW, selfEmails: ME });
    expect(s.map((x) => [x.id, x.title, x.items.map((i) => i.id)])).toEqual([
      ["reply", "Waiting on you", ["t1", "t2"]],
      ["important", "Important", ["t3"]],
      ["today", "Back today", ["t4"]],
    ]);
    expect(homeSections(undefined, { now: NOW, selfEmails: ME })).toEqual([]);
    expect(homeSections({ items: [], rest: {} }, { now: NOW, selfEmails: ME })).toEqual([]);
  });

  it("writes the why line from the reason and the right time", () => {
    const s = homeSections(DATA, { now: NOW, selfEmails: ME }).flatMap((x) => x.items);
    expect(s.map((i) => i.why)).toEqual([
      "asked you 2 days ago",
      "wrote 5 hours ago",
      "VIP",
      "back 1 hour ago",
    ]);
  });

  it("names the sender, marks unread, and shows the snippet without a brief", () => {
    const [a, b] = homeSections(DATA, { now: NOW, selfEmails: ME })[0]!.items;
    expect(a).toMatchObject({
      name: "Lena Fischer",
      firstName: "Lena",
      email: "lena@example.com",
      unread: true,
      what: "Snippet t1",
      whatFromAi: false,
      subject: "Subject t1",
    });
    expect(b!.unread).toBe(false);
    expect(a!.accessibilityLabel).toBe("Unread. Lena Fischer, asked you 2 days ago. Snippet t1 Subject t1");
  });

  it("uses the brief's what line when there is one", () => {
    const s = homeSections(DATA, {
      now: NOW,
      selfEmails: ME,
      what: { t1: "Lena needs your travel dates before Friday.", t3: "  " },
    }).flatMap((x) => x.items);
    expect(s[0]).toMatchObject({ what: "Lena needs your travel dates before Friday.", whatFromAi: true });
    // A blank AI line falls back to the snippet.
    expect(s[2]).toMatchObject({ what: "Snippet t3", whatFromAi: false });
  });

  it("names someone else when the newest message is the user's own, and handles odd subjects", () => {
    const m = homeItemModel(
      item("t9", "today", "returned", {
        lastFrom: { email: "Me@Example.com" },
        participants: [{ email: "me@example.com" }, { name: "Ines", email: "ines@x.io" }],
        subject: "  ",
      }),
      { now: NOW, selfEmails: ME },
    );
    expect(m.name).toBe("Ines");
    expect(m.subject).toBe("(no subject)");
    expect(firstNameOf({ email: "support@shop.io" })).toBe("support");
    expect(firstNameOf(null)).toBe("them");
  });
});

describe("count sentence", () => {
  const sections = (reply: number, important: number, today: number) =>
    homeSections(
      {
        items: [
          ...Array.from({ length: reply }, (_, i) => item(`r${i}`, "reply", "asked")),
          ...Array.from({ length: important }, (_, i) => item(`i${i}`, "important", "important")),
          ...Array.from({ length: today }, (_, i) => item(`d${i}`, "today", "returned", { returnedAt: NOW })),
        ],
        rest: {},
      },
      { now: NOW, selfEmails: ME },
    );

  it("counts people waiting, important and back today", () => {
    expect(countSentence(sections(3, 2, 0))).toBe("3 people are waiting on you. 2 important.");
    expect(countSentence(sections(1, 0, 0))).toBe("1 person is waiting on you.");
    expect(countSentence(sections(0, 1, 2))).toBe("Nobody is waiting on you. 1 important. 2 back today.");
    expect(countSentence(sections(0, 0, 0))).toBe("Nothing needs you right now.");
  });

  it("leaves handled items out", () => {
    const all = homeSections(DATA, { now: NOW, selfEmails: ME });
    const t1 = all[0]!.items[0]!;
    const handled: HandledEntry[] = [{ id: "t1", item: t1, verb: "Archived", undo: null }];
    expect(countSentence(homeSections(DATA, { now: NOW, selfEmails: ME, handled }))).toBe(
      "1 person is waiting on you. 1 important. 1 back today.",
    );
  });
});

describe("greeting, date, day", () => {
  it("greets by the hour, with the first name when there is one", () => {
    expect(greeting(6, "Sami")).toBe("Good morning, Sami");
    expect(greeting(12, null)).toBe("Good afternoon");
    expect(greeting(17, "Sami")).toBe("Good afternoon, Sami");
    expect(greeting(18, "Sami")).toBe("Good evening, Sami");
    expect(greetingName("  Sami Hindi ")).toBe("Sami");
    expect(greetingName("")).toBeNull();
    expect(greetingName(undefined)).toBeNull();
  });

  it("dates and day boundaries are in the user's zone", () => {
    expect(homeDate(NOW, "Europe/Zurich")).toBe("Wednesday 2 December");
    // 23:30 UTC on the 2nd is already the 3rd in Zurich.
    expect(homeDate(Date.UTC(2026, 11, 2, 23, 30), "Europe/Zurich")).toBe("Thursday 3 December");
    expect(dayStartOf(NOW, "UTC")).toBe(Date.UTC(2026, 11, 2));
    expect(dayStartOf(NOW, "Europe/Zurich")).toBe(Date.UTC(2026, 11, 1, 23));
    expect(nextDayStart(NOW, "Europe/Zurich")).toBe(Date.UTC(2026, 11, 2, 23));
  });
});

describe("also today", () => {
  it("lists the rest largest first, singular where it is one", () => {
    expect(restLine(DATA.rest)).toBe("Also today 23 updates · 4 newsletters · 1 receipt");
    expect(restLine({ calendar: 1, other: 2, promotions: 0 })).toBe("Also today 2 other · 1 invite");
    expect(restLine({})).toBeNull();
    expect(restLine(undefined)).toBeNull();
  });
});

describe("handled", () => {
  const m = homeItemModel(DATA.items[0]!, { now: NOW, selfEmails: ME });

  it("folds items into Handled, newest first, and Undo puts them back", () => {
    const undo = () => {};
    let list = addHandled([], { id: "t1", item: m, verb: "Archived", undo });
    list = addHandled(list, { id: "t3", item: { ...m, id: "t3" }, verb: "Snoozed until tomorrow", undo });
    expect(list.map((h) => h.id)).toEqual(["t3", "t1"]);
    expect(
      homeSections(DATA, { now: NOW, selfEmails: ME, handled: list }).flatMap((s) =>
        s.items.map((i) => i.id),
      ),
    ).toEqual(["t2", "t4"]);
    // Handling the same thread again replaces its entry.
    list = addHandled(list, { id: "t1", item: m, verb: "Replied", undo: null });
    expect(list.map((h) => [h.id, h.verb])).toEqual([
      ["t1", "Replied"],
      ["t3", "Snoozed until tomorrow"],
    ]);
    list = removeHandled(list, "t1");
    expect(list.map((h) => h.id)).toEqual(["t3"]);
    expect(
      homeSections(DATA, { now: NOW, selfEmails: ME, handled: list }).flatMap((s) =>
        s.items.map((i) => i.id),
      ),
    ).toEqual(["t1", "t2", "t4"]);
    expect(handledText({ id: "t1", item: m, verb: "Archived", undo: null })).toBe("Archived · Subject t1");
  });

  it("a newer message brings a handled conversation back", () => {
    const list = addHandled([], { id: "t1", item: m, verb: "Archived", undo: null });
    expect(isHidden(list, { _id: "t1", lastMessageAt: m.lastMessageAt })).toBe(true);
    expect(isHidden(list, { _id: "t1", lastMessageAt: m.lastMessageAt + 1 })).toBe(false);
    expect(isHidden(list, { _id: "t2", lastMessageAt: 0 })).toBe(false);
  });
});

describe("brief", () => {
  it("maps Home items to brief input: headers, snippet, reason and when", () => {
    const items = briefItems(DATA.items, ME);
    expect(items[0]).toEqual({
      threadId: "t1",
      from: { name: "Lena Fischer", email: "lena@example.com" },
      to: [{ email: "me@example.com" }],
      subject: "Subject t1",
      snippet: "Snippet t1",
      listId: null,
      isBulk: false,
      hasAttachments: false,
      reason: "asked",
      at: NOW - 2 * 24 * H,
    });
    // "returned" is dated by when it came back.
    expect(items[3]!.at).toBe(NOW - H);
    const { vars, keys } = briefVars({ items, userName: "Sami", timezone: "UTC", now: new Date(NOW) });
    expect(vars.reasons?.split("\n")[0]).toBe("1: asked, 2 days ago");
    expect(keys.get("1")).toBe("t1");
    expect(BRIEF_ITEMS_MAX).toBeGreaterThan(0);
  });

  it("is written again only for a new day or a conversation it does not cover", () => {
    const day = dayStartOf(NOW, "UTC");
    expect(briefStale(null, day, ["t1"])).toBe(true);
    expect(briefStale(null, day, [])).toBe(false);
    const cached = { dayStart: day, ids: ["t1", "t2"] };
    expect(briefStale(cached, day, ["t1", "t2"])).toBe(false);
    expect(briefStale(cached, day, ["t2"])).toBe(false); // t1 was handled: no new run
    expect(briefStale(cached, day, ["t1", "t5"])).toBe(true);
    expect(briefStale(cached, day + 24 * H, ["t1"])).toBe(true);
  });

  it("links only names whose item is still on screen", () => {
    const segs = [
      { text: "Lena", threadId: "t1" },
      { text: " needs dates. ", threadId: null },
      { text: "Noah", threadId: "t3" },
    ];
    expect(briefSegments(segs, new Set(["t1"]))).toEqual([
      { text: "Lena", threadId: "t1" },
      { text: " needs dates. ", threadId: null },
      { text: "Noah", threadId: null },
    ]);
  });
});

describe("avatars", () => {
  it("keeps one colour pair per sender and selects the appropriate contrast in each theme", () => {
    const light = avatarTone("Ana@example.com", "light");
    expect(avatarTone(" ana@EXAMPLE.com ", "light")).toEqual(light);
    const dark = avatarTone("ana@example.com", "dark");
    expect(dark).not.toEqual(light);
    const luminance = (hex: string) =>
      [1, 3, 5].reduce((sum, position, i) => {
        const v = Number.parseInt(hex.slice(position, position + 2), 16) / 255;
        return sum + [0.2126, 0.7152, 0.0722][i]! * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      }, 0);
    for (const mode of ["light", "dark"] as const) {
      for (const letter of "abcdefghijklmnopqrstuvwxyz") {
        const pair = avatarTone(letter, mode);
        const a = luminance(pair.background),
          b = luminance(pair.foreground);
        expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("does not reuse cached or pending contact photos across sessions", async () => {
    const first = new AvatarCache(true);
    const second = new AvatarCache(true);
    const sender = "ana@example.com";
    const photo = { kind: "photo", url: "https://example.com/first" } as const;
    const logo = { kind: "logo", url: "https://example.com/logo" } as const;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const late = first.request([sender], async () => {
      await pending;
      return { [sender]: photo };
    });
    await second.request([sender], async () => ({ [sender]: logo }));
    finish();
    await late;
    expect(first.get(sender)).toEqual(photo);
    expect(second.get(sender)).toEqual(logo);
    expect(new AvatarCache(true).get(sender)).toBeUndefined();
  });

  it("drops photos while disabled, keeps logos, and tracks changes in mailbox grants", async () => {
    const account = { _id: "a1", status: "active", grantedScopes: ["contacts"] };
    const granted = avatarGrants([account]);
    expect(granted).not.toBe("");
    expect(avatarGrants([{ ...account, status: "removing" }])).toBe("");
    expect(avatarGrants([{ ...account, grantedScopes: [] }])).toBe("");
    expect(avatarGrants([{ ...account, grantedScopes: ["directory"] }])).not.toBe(granted);
    const cache = new AvatarCache(false);
    await cache.request(["a@example.com", "b@example.com"], async () => ({
      "a@example.com": { kind: "photo", url: "https://example.com/photo" },
      "b@example.com": { kind: "logo", url: "https://example.com/logo" },
    }));
    expect(cache.get("a@example.com")).toBeNull();
    expect(cache.get("b@example.com")?.kind).toBe("logo");
  });

  it("draws initials", () => {
    expect(initials("Lena Fischer", "lena@x.io")).toBe("LF");
    expect(initials("Ines", null)).toBe("I");
    expect(initials("Jean-Luc Picard (Fleet)")).toBe("JL");
    expect(initials("support@shop.io", "support@shop.io")).toBe("S");
    expect(initials("", "")).toBe("?");
    expect(initials("élodie durand")).toBe("ÉD");
  });

  it("asks for unknown addresses once, lowercased, in batches of 50", () => {
    const emails = [
      "A@x.io",
      "a@x.io",
      null,
      "b@x.io",
      ...Array.from({ length: 60 }, (_, i) => `u${i}@x.io`),
    ];
    const batches = avatarBatches(emails, (e) => e === "b@x.io");
    expect(batches.map((b) => b.length)).toEqual([50, 11]);
    expect(batches[0]![0]).toBe("a@x.io");
    expect(batches.flat()).not.toContain("b@x.io");
    expect(avatarBatches([], () => false)).toEqual([]);
  });
});
