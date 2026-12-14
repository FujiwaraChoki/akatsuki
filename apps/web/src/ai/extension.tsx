// AI in the mail client (ARCHITECTURE §12): an open thread is prepared automatically (the brief, `Brief.tsx`:
// summary, asks, deadlines and three replies, §12.9); "Search with AI" turns a sentence into the one search
// grammar (§11) shown as editable chips before it runs; client-side triage for BYO and local routes while the
// tab is in the foreground (§12.5). Every action is in the command palette.
import { Button, Dialog, errorMessage, Kbd, type PaletteItem, Spinner } from "@akatsuki/ui";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { registerExtension } from "../app/extensions.ts";
import { navigate } from "../app/router.tsx";
import { useBackend } from "../backend/context.tsx";
import type { MeView, ThreadDetail } from "../backend/types.ts";
import { deviceId } from "../lib/ids.ts";
import { requestBrief, ThreadBrief } from "./Brief.tsx";
import { EgressNote } from "./Egress.tsx";
import { loadAi, preloadAi } from "./module.ts";
import { type UseAi, useAi, useAiStream } from "./useAi.ts";

const reqListeners = new Set<() => void>();
const subscribeReq = (cb: () => void) => {
  reqListeners.add(cb);
  return () => {
    reqListeners.delete(cb);
  };
};

let nlOpen = false;
function setNlOpen(v: boolean) {
  nlOpen = v;
  for (const l of [...reqListeners]) l();
}

const todayFmtCache = new Map<string, Intl.DateTimeFormat>();
const todayIn = (tz: string) => {
  let fmt = todayFmtCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    if (todayFmtCache.size >= 32) {
      const oldest = todayFmtCache.keys().next().value;
      if (oldest !== undefined) todayFmtCache.delete(oldest);
    }
    todayFmtCache.set(tz, fmt);
  }
  return fmt.format(new Date());
};

function ThreadAiFooter({ thread }: { thread: ThreadDetail }) {
  return <ThreadBrief key={thread.thread._id} detail={thread} />;
}

function AiError({ error, what, onRetry }: { error: unknown; what: string; onRetry: () => void }) {
  return (
    <p className="ak-ai__error" role="alert">
      <span className="ak-ai__bang" aria-hidden="true">
        !
      </span>
      Couldn't {what}: {errorMessage(error)} ·{" "}
      <button type="button" className="ak-textbutton" onClick={onRetry}>
        Retry
      </button>
    </p>
  );
}

/** Splits a grammar string into chips, keeping quoted phrases together. */
export function queryChips(q: string): string[] {
  return [...q.matchAll(/(?:-?[a-z_]+:)?"(?:[^"\\]|\\.)*"|\S+/gi)].map((m) => m[0]);
}

function NlSearchDialog({ me }: { me: MeView }) {
  const open = useSyncExternalStore(
    subscribeReq,
    () => nlOpen,
    () => nlOpen,
  );
  const ai = useAi();
  const backend = useBackend();
  const labels = backend.useLabels();
  const splits = backend.useSplits();
  const stream = useAiStream(ai);
  const [sentence, setSentence] = useState("");
  const [query, setQuery] = useState("");
  const id = useId();
  useEffect(() => {
    if (open) {
      setSentence("");
      setQuery("");
      stream.cancel();
    }
  }, [open, stream.cancel]);
  const out = stream.state.object as { query?: string; explanation?: string } | null;
  useEffect(() => {
    if (stream.state.status === "done" && out?.query) setQuery(out.query);
  }, [stream.state.status, out?.query]);
  const ask = () => {
    if (!sentence.trim()) return;
    const tz = me.profile.timezone;
    void stream.start("nl_search", {
      query: sentence.trim(),
      today: todayIn(tz),
      timezone: tz,
      labels: (labels ?? [])
        .filter((l) => l.kind !== "system")
        .map((l) => l.name)
        .join("\n"),
      splits: (splits ?? []).map((s) => s.name).join("\n"),
    });
  };
  const runSearch = () => {
    if (!query.trim()) return;
    setNlOpen(false);
    navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  };
  const chips = queryChips(query);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && setNlOpen(false)} title="Search with AI" size="md">
      <label className="ak-field__label" htmlFor={id}>
        Describe what you are looking for
      </label>
      <div className="ak-compose__ai-row">
        <input
          id={id}
          className="ak-input"
          value={sentence}
          placeholder="unread mail from Mara with a PDF last week"
          onChange={(e) => setSentence(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              ask();
            }
          }}
        />
        <Button
          variant="primary"
          onClick={ask}
          loading={stream.state.status === "running"}
          disabled={ai.status("nl_search") !== "ready"}
        >
          Translate
        </Button>
      </div>
      <EgressNote ai={ai} feature="nl_search" />
      {stream.state.status === "error" && (
        <AiError error={stream.state.error} what="translate" onRetry={ask} />
      )}
      {stream.state.status === "running" && <Spinner size="sm" label="Translating" />}
      {(query || out?.query) && (
        <div className="ak-nl">
          {out?.explanation && <p className="ak-settings__hint">{out.explanation}</p>}
          <ul className="ak-nl__chips" aria-label="Search operators">
            {chips.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: chips may repeat
              <li key={`${c}-${i}`} className="ak-chip">
                <span className="ak-chip__text">{c}</span>
                <button
                  type="button"
                  className="ak-chip__remove"
                  aria-label={`Remove ${c}`}
                  onClick={() => setQuery(chips.filter((_, j) => j !== i).join(" "))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <label className="ak-field__label" htmlFor={`${id}-q`}>
            Search
          </label>
          <input
            id={`${id}-q`}
            className="ak-input ak-input--mono"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runSearch();
              }
            }}
          />
          <div className="ak-dialog__actions">
            <Button variant="primary" onClick={runSearch} disabled={!query.trim()}>
              Search <Kbd keys="enter" />
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** BYO / local triage while this tab is visible (§12.5); managed triage runs in the worker instead. */
function TriageRunner() {
  const ai = useAi();
  const backend = useBackend();
  const m = backend.useMutations();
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
  return null;
}

function AiOverlay({ me }: { me: MeView }) {
  useEffect(() => preloadAi(), []);
  return (
    <>
      <NlSearchDialog me={me} />
      <TriageRunner />
    </>
  );
}

export function registerAi(): void {
  registerExtension({
    id: "ai",
    overlay: AiOverlay,
    threadFooter: ThreadAiFooter,
    commands: (ctx) => {
      const id = ctx.openThread?.thread._id;
      return id
        ? {
            // The brief holds the summary and the replies: both keys prepare the conversation.
            "ai.summarize": () => requestBrief(id),
            "ai.instantReply": () => requestBrief(id),
          }
        : {};
    },
    paletteItems: (ctx) => {
      const items: PaletteItem[] = [
        {
          id: "ai:search",
          label: "Search with AI",
          section: "AI",
          keywords: ["natural language", "find", "ask"],
          run: () => setNlOpen(true),
        },
        {
          id: "ai:settings",
          label: "AI settings",
          section: "AI",
          keywords: ["provider", "model", "key", "ollama", "local"],
          run: () => navigate("/settings/ai"),
        },
      ];
      const id = ctx.openThread?.thread._id;
      if (id)
        items.push({
          id: "ai:prepare",
          label: "Prepare this conversation",
          section: "AI",
          keywords: ["summary", "summarize", "replies", "suggest", "todo", "tasks", "deadlines", "brief"],
          run: () => requestBrief(id),
        });
      return items;
    },
  });
}

export type { UseAi };
