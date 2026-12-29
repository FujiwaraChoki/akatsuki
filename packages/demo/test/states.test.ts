import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  createDemoFetch,
  createDemoStore,
  DEMO_STATES,
  hasDemoParams,
  installDemoClock,
  parseDemoParams,
  parseNow,
  SHOWCASE_NOW,
  withoutDemoParams,
} from "../src/index.ts";
import { memoryStore } from "./helpers.ts";

describe("links", () => {
  it("reads the parameters and leaves the rest of the link alone", () => {
    const link = "/thread/ravi-portfolio?demo=ai-off&x=1&theme=dark&now=14:30&instant=1#top";
    expect(parseDemoParams(link)).toEqual({
      state: "ai-off",
      theme: "dark",
      instant: true,
      now: SHOWCASE_NOW + (5 * 60 + 18) * 60_000,
    });
    expect(withoutDemoParams(link)).toBe("/thread/ravi-portfolio?x=1#top");
    expect(hasDemoParams(link)).toBe(true);
    expect(hasDemoParams("/home?x=1")).toBe(false);
  });

  it("accepts the name of a state alone, a query alone, and ignores what it does not know", () => {
    expect(parseDemoParams("offline").state).toBe("offline");
    expect(parseDemoParams("demo=done&instant=1")).toMatchObject({ state: "done", instant: true });
    expect(parseDemoParams("vc.akatsuki.focus://home?demo=empty").state).toBe("empty");
    expect(parseDemoParams("?demo=nonsense&now=never")).toEqual({
      state: "ready",
      now: SHOWCASE_NOW,
      instant: false,
    });
  });

  it("reads times in Zurich", () => {
    expect(parseNow("2026-12-23T09:12")).toBe(SHOWCASE_NOW);
    expect(parseNow("2026-12-23T08:12:00Z")).toBe(SHOWCASE_NOW);
    expect(parseNow(String(SHOWCASE_NOW))).toBe(SHOWCASE_NOW);
  });
});

describe("states", () => {
  it("each opens as described", () => {
    const s = Object.fromEntries(DEMO_STATES.map((name) => [name, memoryStore(name)]));
    expect(s.ready!.me()?.email).toBe("sami@northlight.example.com");
    expect(s.ready!.threads.size).toBeGreaterThan(60);
    expect(s.signedout!.me()).toBeNull();
    expect(s.onboarding!.me()?.profile.onboarding).toBe("connect");
    expect(s.onboarding!.accounts).toEqual([]);
    expect(s["ai-off"]!.extras.aiSettings?.routes.some((r) => r.enabled)).toBe(false);
    expect(s["ai-consent"]!.extras.aiSettings).toBeNull();
    expect(s["ai-error"]!.aiMode).toBe("error");
    expect(s.offline!.connected).toBe(false);
    expect(s.loading!.loading).toBe(true);
    expect(s.empty!.accounts).toHaveLength(2);
    expect(s.empty!.threads.size).toBe(0);
    expect(s.done!.list({ labelKey: "sys:inbox" }).some((t) => t.triage?.needsReply)).toBe(false);
  });

  it("has no sorting without AI", () => {
    expect(
      memoryStore("ai-off")
        .list({ labelKey: "sys:inbox" })
        .every((t) => !t.triage),
    ).toBe(true);
    expect(
      memoryStore("ready")
        .list({ labelKey: "sys:inbox" })
        .every((t) => !!t.triage),
    ).toBe(true);
  });

  it("signs in to the finished mailbox", () => {
    const s = memoryStore("signedout");
    s.verifyOtp("someone@example.com", "123456");
    expect(s.me()).toMatchObject({ email: "sami@northlight.example.com", profile: { onboarding: "done" } });
    expect(s.threads.size).toBeGreaterThan(60);
  });

  it("resumes a saved session, and starts over without `resume`", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    const params = parseDemoParams("?demo=onboarding&theme=dark");
    const first = createDemoStore(params, { storage });
    first.connect("gmail", "sami@northlight.example.com");
    const again = createDemoStore(params, { storage, resume: true });
    expect(again.accounts).toHaveLength(1);
    expect(again.me()?.profile.prefs.theme).toBe("dark");
    expect(createDemoStore(params, { storage }).accounts).toHaveLength(0);
  });
});

describe("the AI route", () => {
  const request = {
    method: "POST",
    body: JSON.stringify({ vars: { query: "starred mail" }, promptVersion: 1 }),
  };

  it("streams events a client can read, without a constructible Response", async () => {
    const res = await createDemoFetch(memoryStore())("https://api.example.com/v1/ai/nl_search", request);
    expect(res.ok).toBe(true);
    const reader = res.body!.getReader();
    let text = "";
    for (let r = await reader.read(); !r.done; r = await reader.read())
      text += new TextDecoder().decode(r.value);
    expect(text).toContain("event: done");
    expect(text).toContain("is:starred");
  });

  it("fails like the network offline, and like the provider in ai-error", async () => {
    await expect(
      createDemoFetch(memoryStore("offline"))("https://api.example.com/v1/ai/nl_search", request),
    ).rejects.toThrow("Network request failed");
    const res = await createDemoFetch(memoryStore("ai-error"))(
      "https://api.example.com/v1/ai/nl_search",
      request,
    );
    expect(await res.text()).toContain("provider_unavailable");
  });
});

describe("the clock", () => {
  let restore = () => {};
  afterEach(() => restore());

  it("starts at the given time and runs on", () => {
    const real = Date;
    restore = installDemoClock(SHOWCASE_NOW);
    expect(Math.abs(Date.now() - SHOWCASE_NOW)).toBeLessThan(1000);
    expect(new Date().toISOString().slice(0, 16)).toBe("2026-12-23T08:12");
    expect(new Date(5).getTime()).toBe(5);
    expect(new Date(2026, 0, 2) instanceof Date).toBe(true);
    expect(new real() instanceof Date).toBe(true);
    expect(Date.UTC(1970, 0, 1)).toBe(0);
    restore();
    expect(Date).toBe(real);
  });
});

it("needs neither a DOM nor Node", () => {
  const files = readdirSync(new URL("../src", import.meta.url), { recursive: true, encoding: "utf8" }).filter(
    (f) => f.endsWith(".ts"),
  );
  for (const f of files) {
    const code = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
    expect(code, f).not.toMatch(
      /from "node:|\bdocument\.|\bwindow\.|\bnew URL\(|URLSearchParams|\bBuffer\b|\bstructuredClone\b|\batob\(|\bbtoa\(/,
    );
  }
});
