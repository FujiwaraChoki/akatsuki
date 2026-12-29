// Live queries as one-time questions, for the command line: a search and a look into the contacts.

import type { Addr } from "@akatsuki/pilot";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import type { ThreadRow } from "../../backend/types.ts";
import { minuteNow } from "../../lib/format.ts";

const ENOUGH = 200;
const GIVE_UP_MS = 12_000;

interface Question<T> {
  q: string;
  answer: (value: T) => void;
  fail: (e: Error) => void;
}

/** One question at a time; a newer one drops the older. */
function useQuestion<T>(): [Question<T> | null, (q: string) => Promise<T>, () => void] {
  const [question, setQuestion] = useState<Question<T> | null>(null);
  const current = useRef<Question<T> | null>(null);
  const ask = useCallback(
    (q: string) =>
      new Promise<T>((answer, fail) => {
        current.current?.fail(new Error("Another question came first."));
        const next = { q, answer, fail };
        current.current = next;
        setQuestion(next);
      }),
    [],
  );
  const done = useCallback(() => {
    current.current = null;
    setQuestion(null);
  }, []);
  useEffect(() => {
    if (!question) return;
    const t = setTimeout(() => {
      question.fail(new Error("No answer in time."));
      done();
    }, GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [question, done]);
  return [question, ask, done];
}

export function useAskMail(): (query: string) => Promise<ThreadRow[]> {
  const [question, ask, done] = useQuestion<ThreadRow[]>();
  const result = useBackend().useSearch(question ? { q: question.q, nowAt: minuteNow() } : null);
  useEffect(() => {
    if (!question || result.status === "loading" || result.status === "loading_more") return;
    if (result.status === "more" && result.rows.length < ENOUGH) return result.loadMore(100);
    question.answer([...result.rows]);
    done();
  }, [question, result, done]);
  return ask;
}

export function useAskContacts(): (name: string) => Promise<Addr[]> {
  const [question, ask, done] = useQuestion<Addr[]>();
  const result = useBackend().useContacts(question ? question.q : null);
  useEffect(() => {
    if (!question || !result) return;
    question.answer(result);
    done();
  }, [question, result, done]);
  return ask;
}
