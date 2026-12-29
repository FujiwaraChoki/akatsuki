// The AI layer (packages/ai: AI SDK 7, providers, prompt pack) is loaded on demand in its own chunk, so the
// mail client's first paint never pays for it (D-282). `loadAi()` starts the import; `useAiModule()` renders
// with it once it is there (it is requested on idle after sign-in, so it is normally ready before any AI
// action is shown).
import { useEffect, useSyncExternalStore } from "react";

export type AiModule = typeof import("@akatsuki/ai") & { promptVersion: (feature: string) => number };

let mod: AiModule | null = null;
let loading: Promise<AiModule> | null = null;
/** The last try failed and none is running: say so instead of "loading" for ever. */
let failed = false;
/** Tries after the first failure. After the last one a new connection, or anyone asking, starts again. */
const RETRY_MS = [3_000, 10_000, 30_000, 60_000];
let tries = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export function loadAi(): Promise<AiModule> {
  if (mod) return Promise.resolve(mod);
  if (!loading)
    loading = Promise.all([import("@akatsuki/ai"), import("@akatsuki/prompts")])
      .then(([ai, prompts]) => {
        mod = { ...ai, promptVersion: (f: string) => prompts.promptVersion(f as never) };
        failed = false;
        tries = 0;
        for (const l of [...listeners]) l();
        return mod;
      })
      .catch((e) => {
        loading = null;
        failed = true;
        for (const l of [...listeners]) l();
        const wait = RETRY_MS[tries++];
        clearTimeout(timer);
        if (wait !== undefined) timer = setTimeout(again, wait);
        throw e;
      });
  return loading;
}

const again = () => void loadAi().catch(() => undefined);
if (typeof window !== "undefined")
  window.addEventListener("online", () => {
    if (!failed) return;
    tries = 0;
    again();
  });

/** True when the module could not be downloaded. It is tried again by itself. */
export const aiModuleFailed = (): boolean => failed && !mod;

export function aiModule(): AiModule | null {
  return mod;
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/** The AI module, or null while it loads (the hook starts the load). */
export function useAiModule(): AiModule | null {
  const m = useSyncExternalStore(subscribe, aiModule, aiModule);
  useEffect(() => {
    if (!m) void loadAi().catch(() => undefined);
  }, [m]);
  return m;
}

export const useAiModuleFailed = (): boolean =>
  useSyncExternalStore(subscribe, aiModuleFailed, aiModuleFailed);

/** Warms the chunk when the browser is idle (called once after sign-in). */
export function preloadAi(): void {
  const run = () => void loadAi().catch(() => undefined);
  const w = globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}
