// Searching: what is typed looks words up at once; a sentence sent off with Return is read by Akatsuki and comes back
// as a search in the product's own operators, which can then be changed part by part.
import { AiFeatureError, nlSearchToQuery } from "@akatsuki/ai";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { aiStatusText, useAiEnv } from "../../src/lib/ai";
import { worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { additionalHits, SEARCH_DEBOUNCE_MS, searchModel, searchNow } from "../../src/vm/search";
import { isSentence, partsOf, withPart } from "../logic/search";

type Reading =
  | { state: "no" }
  | { state: "busy" }
  | { state: "done"; explanation: string }
  | { state: "error"; text: string };

export function useSearch(first: string, accountId: string | null) {
  const mail = useMail();
  const ai = useAiEnv();
  const splits = useQuery(api.splits.list, mail.entitled ? {} : "skip");
  /** What stands in the field. */
  const [line, setLine] = useState(first);
  /** What is searched for: the line itself, or what Akatsuki made of it. */
  const [query, setQuery] = useState(first);
  const [nowAt, setNowAt] = useState(() => searchNow(Date.now()));
  const [reading, setReading] = useState<Reading>({ state: "no" });
  const [more, setMore] = useState<{ state: "no" | "busy" | "done" | "error"; ids: string[]; text?: string }>(
    {
      state: "no",
      ids: [],
    },
  );
  const turn = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const run = useCallback((q: string) => {
    clearTimeout(timer.current);
    setMore({ state: "no", ids: [] });
    setQuery(q);
    setNowAt(searchNow(Date.now()));
  }, []);
  const type = useCallback(
    (text: string) => {
      turn.current++;
      setLine(text);
      setReading({ state: "no" });
      clearTimeout(timer.current);
      if (!text.trim()) run("");
      else timer.current = setTimeout(() => run(text), SEARCH_DEBOUNCE_MS);
    },
    [run],
  );

  const canRead = ai.quickStatus("nl_search") === "ready";
  const submit = async (text = line) => {
    const said = text.trim();
    if (!said) return;
    if (!canRead || !isSentence(said)) return run(said);
    const mine = ++turn.current;
    clearTimeout(timer.current);
    haptics.tick();
    setReading({ state: "busy" });
    try {
      const status = await ai.check("nl_search");
      if (mine !== turn.current) return;
      if (status !== "ready") {
        setReading({ state: "error", text: aiStatusText(status) });
        return run(said);
      }
      const context = await ai.context();
      if (mine !== turn.current) return;
      const out = await nlSearchToQuery(
        {
          query: said,
          timezone: mail.timeZone,
          labels: [...new Set(mail.labels.filter((l) => l.labelKey.startsWith("l:")).map((l) => l.name))],
          splits: (splits ?? []).map((s) => s.name),
        },
        context,
      );
      if (mine !== turn.current) return;
      run(out.query);
      setReading({ state: "done", explanation: out.explanation });
    } catch (e) {
      if (mine !== turn.current) return;
      // The words themselves are still worth a look.
      setReading({
        state: "error",
        text: `Akatsuki could not read the sentence, so this looks for its words. ${
          e instanceof AiFeatureError ? e.message : errorText(e)
        }`,
      });
      run(said);
    }
  };

  /** Changes or takes out (`null`) one part. The sentence no longer says what is searched for, so it goes. */
  const change = (index: number, value: string | null) => {
    turn.current++;
    haptics.tick();
    const next = withPart(query, index, value);
    setReading({ state: "no" });
    setLine(next);
    run(next);
  };

  const model = useMemo(() => searchModel(query, nowAt, mail.timeZone), [query, nowAt, mail.timeZone]);
  const parts = useMemo(() => partsOf(model.query), [model.query]);
  const args =
    mail.entitled && !model.empty && !model.tooLong && reading.state !== "busy"
      ? { q: model.query, nowAt, ...(accountId && { accountId: accountId as Id<"mailAccounts"> }) }
      : null;
  const results = usePaginatedQuery(api.search.threads, args ?? "skip", { initialNumItems: 30 });
  const accounts = mail.accounts.filter((a) => a.caps.serverSearch && (!accountId || a._id === accountId));

  /** Akatsuki keeps the last months; the provider has everything. */
  const lookFurther = async () => {
    if (!worker || more.state === "busy") return;
    const w = worker;
    const mine = turn.current;
    setMore({ state: "busy", ids: [] });
    try {
      const all = await Promise.all(accounts.map((a) => w.search({ accountId: a._id, q: model.query })));
      if (mine !== turn.current) return;
      const known = results.results.map((r) => r._id as string);
      setMore({
        state: "done",
        ids: additionalHits(
          known,
          all.flatMap((r) => r.threadIds as string[]),
        ),
      });
    } catch (e) {
      if (mine === turn.current) setMore({ state: "error", ids: [], text: errorText(e) });
    }
  };

  return {
    line,
    type,
    submit,
    clear: () => type(""),
    query: model.query,
    parts,
    change,
    problems: model.tooLong ? ["A search can have at most 500 characters."] : model.errors,
    reading,
    canRead,
    egress: ai.egress("nl_search"),
    results,
    more,
    lookFurther: accounts.length > 0 ? lookFurther : null,
    active: !!line.trim(),
  };
}
export type Search = ReturnType<typeof useSearch>;
