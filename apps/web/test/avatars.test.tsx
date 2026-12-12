// Sender avatars (D-140): the batching cache behind `useAvatars`, the hook against the mock backend, and the
// "Show contact photos" setting with its incremental consent.
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/app/App.tsx";
import {
  AVATAR_BATCH,
  type Avatar,
  AvatarCache,
  type AvatarEntry,
  avatarCacheFor,
  ERROR_TTL_MS,
  FOUND_TTL_MS,
  NONE_TTL_MS,
} from "../src/avatars/cache.ts";
import { SenderAvatar } from "../src/avatars/SenderAvatar.tsx";
import { useAvatars } from "../src/avatars/useAvatars.ts";
import { BackendProvider } from "../src/backend/context.tsx";
import { MOCK_AVATAR_PHOTO } from "../src/backend/mock/avatars.ts";
import { createMockBackend } from "../src/backend/mock/index.tsx";
import { memoryStore } from "../src/lib/kv.ts";
import { BodyCache } from "../src/mail/bodyCache.ts";

const logo = (d: string): Avatar => ({ kind: "logo", url: `https://sync.akatsuki.vc/v1/av/${d}` });

function fakeWorker(
  answer: (e: string) => Avatar | null = (e) => (e.endsWith("@acme.dev") ? logo(e) : null),
) {
  const calls: string[][] = [];
  const fetch = vi.fn(async (emails: string[]) => {
    calls.push(emails);
    return Object.fromEntries(emails.map((e) => [e, answer(e)]));
  });
  return { fetch, calls };
}

describe("AvatarCache", () => {
  it("batches one tick's requests into one call, dedupes, normalizes and splits at 50", async () => {
    const { fetch, calls } = fakeWorker();
    const cache = new AvatarCache(fetch, { store: memoryStore() });
    cache.request("u:-", ["Ada@Acme.dev ", "bob@example.org"]);
    cache.request("u:-", ["ada@acme.dev", "bob@example.org", "not an address", ""]);
    await cache.flush();
    expect(calls).toEqual([["ada@acme.dev", "bob@example.org"]]);
    expect(cache.peek("u:-", "ADA@acme.dev")).toEqual(logo("ada@acme.dev"));
    expect(cache.peek("u:-", "bob@example.org")).toBeNull();
    expect(cache.peek("u:-", "nobody@example.org")).toBeUndefined();
    expect(cache.peek("u:-", "garbage")).toBeNull();

    // Known addresses are not asked again; 120 new ones go out as 50 + 50 + 20.
    cache.request("u:-", ["ada@acme.dev"]);
    const many = Array.from({ length: 120 }, (_, i) => `p${i}@acme.dev`);
    cache.request("u:-", many);
    await cache.flush();
    expect(calls.slice(1).map((c) => c.length)).toEqual([AVATAR_BATCH, AVATAR_BATCH, 20]);
    expect(calls.flat().filter((e) => e === "ada@acme.dev")).toHaveLength(1);
  });

  it("keeps answers in IndexedDB for the next session, for a day (six hours for none)", async () => {
    let now = 1_000_000;
    const store = memoryStore<AvatarEntry>();
    const first = fakeWorker();
    const a = new AvatarCache(first.fetch, { store, now: () => now });
    a.request("u:-", ["ada@acme.dev", "bob@example.org"]);
    await a.flush();

    const second = fakeWorker();
    const b = new AvatarCache(second.fetch, { store, now: () => now });
    b.request("u:-", ["ada@acme.dev", "bob@example.org"]);
    await b.flush();
    expect(second.calls).toEqual([]);
    expect(b.peek("u:-", "ada@acme.dev")).toEqual(logo("ada@acme.dev"));

    now += NONE_TTL_MS + 1;
    b.request("u:-", ["ada@acme.dev", "bob@example.org"]);
    await b.flush();
    expect(second.calls).toEqual([["bob@example.org"]]);
    now += FOUND_TTL_MS;
    b.request("u:-", ["ada@acme.dev"]);
    await b.flush();
    expect(second.calls.at(-1)).toEqual(["ada@acme.dev"]);
  });

  it("answers null for a few minutes when the worker fails, without persisting it", async () => {
    let now = 0;
    const store = memoryStore<AvatarEntry>();
    const fetch = vi.fn(async () => {
      throw Object.assign(new Error("rate_limited"), { code: "rate_limited" });
    });
    const cache = new AvatarCache(fetch, { store, now: () => now });
    cache.request("u:-", ["ada@acme.dev"]);
    await cache.flush();
    expect(cache.peek("u:-", "ada@acme.dev")).toBeNull();
    expect(await store.entries()).toEqual([]);
    cache.request("u:-", ["ada@acme.dev"]);
    await cache.flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    now += ERROR_TTL_MS + 1;
    cache.request("u:-", ["ada@acme.dev"]);
    await cache.flush();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps users and the contact-photo setting apart, and forgets photos when they are turned off", async () => {
    const store = memoryStore<AvatarEntry>();
    const photo: Avatar = { kind: "photo", url: "https://sync.akatsuki.vc/v1/av/p" };
    const { fetch, calls } = fakeWorker((e) => (e === "ada@acme.dev" ? photo : logo(e)));
    const cache = new AvatarCache(fetch, { store });
    cache.request("u1:p", ["ada@acme.dev", "co@acme.dev"]);
    await cache.flush();
    expect(cache.peek("u1:p", "ada@acme.dev")).toEqual(photo);
    expect(cache.peek("u1:-", "ada@acme.dev")).toBeUndefined();
    expect(cache.peek("u2:p", "ada@acme.dev")).toBeUndefined();
    await cache.forgetPhotos();
    expect(cache.peek("u1:p", "ada@acme.dev")).toBeUndefined();
    expect(cache.peek("u1:p", "co@acme.dev")).toEqual(logo("co@acme.dev"));
    expect((await store.entries()).map(([, e]) => e.v?.kind)).toEqual(["logo"]);
    await cache.clear();
    expect(await store.entries()).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it.each(["clear", "forgetPhotos"] as const)(
    "%s ignores late photos and drops queued lookups",
    async (reset) => {
      const store = memoryStore<AvatarEntry>();
      const email = "ada@acme.dev";
      const { fetch } = fakeWorker(logo);
      let finish!: (result: Record<string, Avatar | null>) => void;
      fetch.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const cache = new AvatarCache(fetch, { store, batchDelayMs: 60_000 });
      cache.request("u:p", [email]);
      const old = cache.flush();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      cache.request("u:p", ["queued@acme.dev"]);
      await cache[reset]();
      cache.request("u:p", [email]);
      await cache.flush();
      finish({ [email]: { kind: "photo", url: "https://sync.akatsuki.vc/v1/av/old" } });
      await old;
      expect(fetch.mock.calls.map(([batch]) => batch)).toEqual([[email], [email]]);
      expect(cache.peek("u:p", email)).toEqual(logo(email));
      expect((await store.entries()).map(([, entry]) => entry.v)).toEqual([logo(email)]);
    },
  );
});

function signedIn(contactPhotos: boolean) {
  const backend = createMockBackend({ signedIn: true, onboarded: true, persist: false, latencyMs: 0 });
  backend.store.updatePrefs({ contactPhotos });
  const spy = vi.spyOn(backend.worker, "avatars");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <BackendProvider backend={backend} syncOrigin={null}>
      {children}
    </BackendProvider>
  );
  return { backend, spy, wrapper };
}

describe("useAvatars", () => {
  it("refreshes the current addresses when the grant changes", async () => {
    const { backend, spy, wrapper } = signedIn(true);
    const email = "mara@example.com";
    spy.mockResolvedValueOnce({ [email]: null });
    const { result } = renderHook(() => useAvatars([email]), { wrapper });
    await waitFor(() => expect(result.current.get(email)).toBeNull());
    await act(() => avatarCacheFor(backend.worker).clear());
    await waitFor(() => expect(result.current.get(email)?.kind).toBe("photo"));
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("answers logos for everyone and photos only with the setting on, in one request", async () => {
    const emails = ["mara@example.com", "updates@builds.example.org", "Jun@Example.net"];
    const off = signedIn(false);
    const { result } = renderHook(() => useAvatars(emails), { wrapper: off.wrapper });
    await waitFor(() => expect(result.current.size).toBe(3));
    expect(result.current.get("updates@builds.example.org")?.kind).toBe("logo");
    expect(result.current.get("mara@example.com")).toBeNull();
    expect(result.current.get("jun@example.net")).toBeNull();
    expect(off.spy).toHaveBeenCalledTimes(1);

    const on = signedIn(true);
    const hook = renderHook(() => useAvatars(emails), { wrapper: on.wrapper });
    await waitFor(() => expect(hook.result.current.get("mara@example.com")?.kind).toBe("photo"));
  });

  it("SenderAvatar shows the picture, falls back to initials, and marks unread", async () => {
    const { wrapper, spy } = signedIn(true);
    render(
      <>
        <SenderAvatar name="Mara Ito" email="mara@example.com" unread />
        <SenderAvatar name="Jun Park" email="jun@example.net" />
      </>,
      { wrapper },
    );
    // The tile remounts when its picture arrives, so look it up again each time.
    const mara = () => screen.getByRole("img", { name: "Mara Ito" });
    await waitFor(() => expect(mara().querySelector("img")?.getAttribute("src")).toBe(MOCK_AVATAR_PHOTO));
    expect(mara().parentElement?.hasAttribute("data-unread")).toBe(true);
    const jun = screen.getByRole("img", { name: "Jun Park" });
    expect(jun.querySelector("img")).toBeNull();
    expect(jun.textContent).toBe("JP");
    // Two avatars rendered in the same tick share one request.
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("Settings › Contact photos", () => {
  it("is off by default, names what each provider reads, and finishes an incremental consent", async () => {
    const backend = createMockBackend({ signedIn: true, onboarded: true, persist: false, latencyMs: 0 });
    window.history.replaceState(null, "", "/settings/accounts");
    const user = userEvent.setup();
    render(<App backend={backend} syncOrigin={null} bodyCache={new BodyCache({ store: memoryStore() })} />);
    const toggle = await screen.findByRole("switch", { name: "Show contact photos" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await user.click(toggle);
    await waitFor(() => expect(backend.store.me()?.profile.prefs.contactPhotos).toBe(true));
    const section = toggle.closest("section") ?? document.body;
    expect(within(section as HTMLElement).getByText(/contacts\.other\.readonly/)).toBeTruthy();
    expect(within(section as HTMLElement).getByText(/IMAP mailboxes have no contacts/)).toBeTruthy();

    const start = vi.spyOn(backend.worker, "connectStart");
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign } as Location);
    await user.click(
      screen.getByRole("button", { name: "Allow contact photos for you@example.com with Google" }),
    );
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(start).toHaveBeenCalledWith("google", {
      returnTo: `${window.location.origin}/settings/accounts`,
      loginHint: "you@example.com",
      accountId: "acc1",
      extraScopes: ["contact_photos"],
    });
    vi.restoreAllMocks();
  });

  it("records the grant when the provider sends the browser back", async () => {
    const backend = createMockBackend({ signedIn: true, onboarded: true, persist: false, latencyMs: 0 });
    backend.store.updatePrefs({ contactPhotos: true });
    window.history.replaceState(null, "", "/settings/accounts?status=pending&grant=mock-grant-photos-acc1");
    render(<App backend={backend} syncOrigin={null} bodyCache={new BodyCache({ store: memoryStore() })} />);
    await screen.findByText("Allowed");
    expect(backend.store.accounts.find((a) => a._id === "acc1")?.grantedScopes).toEqual([
      "contacts",
      "other_contacts",
    ]);
    expect(window.location.search).toBe("");
    await act(async () => undefined);
  });
});
