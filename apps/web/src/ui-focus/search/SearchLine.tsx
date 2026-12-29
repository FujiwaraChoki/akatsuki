// One line to find anything: a sentence, a name, or the search operators for those who know them.
import { useStore } from "@akatsuki/pilot/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import { useMailbox } from "../data/mailbox.tsx";
import { IconAction } from "../kit/controls.tsx";
import { Key } from "../kit/keys.tsx";
import { remember, said } from "./said.ts";
import { isPlainQuery, itsWords } from "./terms.ts";

export const sayPath = (sentence: string) => `/search?say=${encodeURIComponent(sentence)}`;
export const queryPath = (q: string) => (q ? `/search?q=${encodeURIComponent(q)}` : "/search");

/** Where a line leads: to its results, or first to Akatsuki, which turns the sentence into a search. */
export function useFind(): (line: string) => void {
  const { ai, offline } = useMailbox();
  const reads = ai.status("nl_search") === "ready" && !offline;
  return (line) => {
    const s = line.trim();
    if (isPlainQuery(s) || !s) return navigate(queryPath(s));
    if (reads) return navigate(sayPath(s));
    const words = itsWords(s);
    remember(words, { sentence: s });
    navigate(queryPath(words));
  };
}

export function SearchLine({
  query = "",
  say,
  autoFocus,
}: {
  query?: string;
  say?: string;
  autoFocus?: boolean;
}) {
  const find = useFind();
  const known = useStore(said).get(query)?.sentence;
  const shown = say ?? known ?? query;
  const [line, setLine] = useState(shown);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => setLine(shown), [shown]);
  useEffect(() => {
    if (autoFocus) field.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      find(line);
      field.current?.blur();
    } else if (e.key === "Escape") {
      if (line !== shown) setLine(shown);
      else field.current?.blur();
    }
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: <search> has no support in the test DOM
    <div className="fo-say fo-find" role="search">
      <input
        ref={field}
        className="fo-field"
        type="text"
        enterKeyHint="search"
        aria-label="Find mail"
        autoComplete="off"
        placeholder="Find a message in your own words"
        value={line}
        onChange={(e) => setLine(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {line ? (
        <IconAction
          icon="close"
          label="Clear"
          onClick={() => {
            setLine("");
            if (query || say) navigate("/search");
            field.current?.focus();
          }}
        />
      ) : (
        <Key id="search.open" />
      )}
    </div>
  );
}
