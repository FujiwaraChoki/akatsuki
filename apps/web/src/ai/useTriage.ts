// BYO and local triage while this tab is visible (ARCHITECTURE §12.5); managed triage runs in the worker instead.
import { useEffect, useMemo, useRef } from "react";
import { useBackend } from "../backend/context.tsx";
import { deviceId } from "../lib/ids.ts";
import { loadAi } from "./module.ts";
import type { UseAi } from "./useAi.ts";

export function useTriage(ai: UseAi): void {
  const m = useBackend().useMutations();
  const enabled = ai.settings.consent.autoTriage && ai.status("triage") === "ready";
  const managed = useMemo(() => {
    const r = ai.ai?.resolveFeature("triage", ai.settings as never);
    return r?.status === "ok" && r.managed;
  }, [ai.ai, ai.settings]);
  const busy = useRef(false);
  useEffect(() => {
    if (!enabled || managed) return;
    const tick = async () => {
      if (busy.current || document.visibilityState !== "visible") return;
      busy.current = true;
      try {
        const items = await m.claimTriage({ deviceId: deviceId(), limit: 25 });
        if (items.length === 0) return;
        const mod = await loadAi();
        const { text, keys } = mod.renderTriageItems(items);
        let object: unknown = null;
        let model = "unknown";
        for await (const e of ai.run("triage", { items: text })) {
          if (e.event === "meta") model = e.data.model;
          if (e.event === "done") object = e.data.object;
          if (e.event === "error") return;
        }
        if (!object) return;
        const results = mod.triageResults(keys, object as never, model);
        if (results.length) await m.setTriage({ results: results as never });
      } catch {
        /* the lease expires and another device (or the next tick) tries again */
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const t = setInterval(() => void tick(), 60_000);
    return () => clearInterval(t);
  }, [enabled, managed, m, ai]);
}
