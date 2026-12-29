// What was found. The heading is the search itself, written as a sentence: every part of it that was understood can be
// pressed and changed, left out or turned round. The operators behind it stand underneath, for those who write them.
import type { QueryAst } from "@akatsuki/mail-model";
import { capitalize, countOf } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { errorMessage } from "@akatsuki/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import { useBackend } from "../../backend/context.tsx";
import type { ThreadId } from "../../backend/types.ts";
import { Item, Menu, useMenu } from "../kit/Menu.tsx";
import { usePhone } from "../kit/motion.ts";
import { notify } from "../kit/notices.tsx";
import { Unfold } from "../kit/Unfold.tsx";
import { Word } from "../kit/Word.tsx";
import { chooseSome, toggleChosen } from "../state/chosen.ts";
import { found } from "../state/found.ts";
import { useMail } from "../state/mail.tsx";
import {
  ASKS,
  isNot,
  type Kind,
  kindOf,
  PICKS,
  queryOf,
  rawOf,
  termFor,
  turned,
  understand,
  wordsOf,
} from "../state/terms.ts";
import { Conversation } from "./Conversation.tsx";
import { Entries } from "./Entries.tsx";
import { PhoneSheet } from "./PhoneSheet.tsx";
import { useList } from "./useList.tsx";
import { useFocusBack, useFoldOutside, useKeepFocus, useKeepInView, useNearEnd } from "./useStops.ts";

const goTo = (q: string) => navigate(`/search?q=${encodeURIComponent(q)}`);

export function Results({ q, threadId }: { q: string; threadId: string | null }) {
  const { now, tz } = useMail();
  const phone = usePhone();
  const page = useRef<HTMLElement>(null);
  const asked = useStore(found);
  const words = asked?.query === q ? asked : null;
  const result = useBackend().useSearch(useMemo(() => (q ? { q, nowAt: now } : null), [q, now]));
  const wide = useWholeMailbox(q);
  const rows = useMemo(() => {
    const seen = new Set(result.rows.map((r) => r._id));
    return [...result.rows, ...wide.rows.filter((r) => !seen.has(r._id))];
  }, [result.rows, wide.rows]);
  const loading = q !== "" && result.status === "loading";
  const more = result.status === "more";
  const end = useNearEnd(more, () => result.loadMore(50));
  const at = (t?: string) => `/search?q=${encodeURIComponent(q)}${t ? `&t=${encodeURIComponent(t)}` : ""}`;
  const fold = () => navigate(at());
  const open = phone ? null : threadId;
  const { ids, choosing, menus } = useList(page, {
    rows,
    complete: result.status === "done",
    loading,
    threadId,
    onOpen: (t) => navigate(at(t)),
    onBack: () => (threadId ? fold() : navigate("/home")),
  });
  useKeepInView(page, open);
  useFoldOutside(open !== null, fold);
  useKeepFocus(page);
  useFocusBack(page, threadId, phone);

  const { terms, lost } = useMemo(() => understand(q, now, tz), [q, now, tz]);
  const change = (next: readonly QueryAst[]) => goTo(queryOf(next, tz));
  const swap = (i: number, by: QueryAst | null) =>
    change(terms.flatMap((t, j) => (j === i ? (by ? [by] : []) : [t])));
  const n = rows.length;
  const count = loading
    ? "Conversations"
    : n === 0
      ? "No conversation"
      : `${capitalize(countOf(n, "conversation", "conversations"))}${more ? " so far" : ""}`;
  return (
    <main ref={page} className="pa-page pa-index pa-results" data-open={open || undefined}>
      <header className="pa-results__head pa-dims">
        <h1 className="pa-p">
          {terms.length === 0 ? (
            "What are you looking for?"
          ) : (
            <>
              <span role="status">{count}</span>
              {terms.map((t, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence, in order
                <Part key={i} t={t} first={i === 0} onChange={(by) => swap(i, by)} />
              ))}
              .
            </>
          )}
        </h1>
        {words?.guess && (
          <p className="pa-results__note">That was not something to do, so I looked for it in your mail.</p>
        )}
        {(lost || result.unsupported.length > 0) && (
          <p className="pa-results__note" role="status">
            {lost
              ? "A part of the line below was not understood and was left out."
              : "One part can only be answered by your provider. Look in the whole mailbox for that."}
          </p>
        )}
        <Line key={q} q={q} terms={terms} onAdd={(t) => change([...terms, t])} several={n > 1 && !choosing} />
      </header>
      {q && !loading && n === 0 && (
        <Nothing terms={terms} without={(i) => swap(i, null)} everywhere={(t) => change([...terms, t])} />
      )}
      <div className="pa-index__list" data-choosing={choosing || undefined}>
        <Entries
          label="Results"
          rows={rows}
          open={open}
          onOpen={(t) => navigate(t === threadId ? at() : at(t))}
          choosing={choosing}
          chosen={ids}
          onChoose={toggleChosen}
          unfolded={(t) => (
            <Unfold open={open === t}>
              <Conversation threadId={t} onDone={fold} named />
            </Unfold>
          )}
        />
      </div>
      <div ref={end} className="pa-index__more pa-dims">
        {more && <Word onClick={() => result.loadMore(50)}>Show more</Word>}
        {q && result.status === "done" && (
          <p className="pa-quiet">
            {wide.state === "done"
              ? "Your providers looked through the whole mailbox as well."
              : "This is the mail Akatsuki keeps at hand."}{" "}
            {wide.state !== "done" && (
              <Word inline disabled={wide.state === "busy"} onClick={wide.look}>
                {wide.state === "busy" ? "Looking in the whole mailbox" : "Look in the whole mailbox"}
              </Word>
            )}
          </p>
        )}
      </div>
      {menus}
      {phone && <PhoneSheet threadId={threadId} onClose={fold} />}
    </main>
  );
}

/** Older mail that only the provider has. */
function useWholeMailbox(q: string) {
  const { accounts } = useMail();
  const backend = useBackend();
  const [hits, setHits] = useState<{ q: string; ids: ThreadId[]; state: "busy" | "done" }>();
  const mine = hits?.q === q ? hits : undefined;
  const rows = backend.useThreadRows(useMemo(() => mine?.ids ?? [], [mine])) ?? [];
  const latest = useRef(q);
  latest.current = q;
  const look = async () => {
    setHits({ q, ids: [], state: "busy" });
    const all = await Promise.allSettled(accounts.map((a) => backend.worker.search(a._id, q)));
    if (latest.current !== q) return;
    const failed = all.find((r) => r.status === "rejected");
    if (failed) notify({ title: errorMessage((failed as PromiseRejectedResult).reason), tone: "error" });
    const ids = all.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (failed && ids.length === 0) return setHits(undefined);
    setHits({ q, ids: [...new Set(ids)], state: "done" });
  };
  return { rows, state: mine?.state ?? "idle", look: () => void look() };
}

/** The operators themselves, and one more part. */
function Line({
  q,
  terms,
  onAdd,
  several,
}: {
  q: string;
  terms: readonly QueryAst[];
  onAdd: (t: QueryAst) => void;
  several: boolean;
}) {
  const [text, setText] = useState(q);
  return (
    <form
      className="pa-results__query"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) goTo(text.trim());
      }}
    >
      <Add empty={terms.length === 0} onAdd={onAdd} />
      {several && <Word onClick={chooseSome}>Choose several</Word>}
      <input
        className="pa-field"
        aria-label="The search in operators"
        value={text}
        placeholder="from:mara has:attachment"
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => setText(e.target.value)}
      />
      {text.trim() !== q && text.trim() !== "" && (
        <Word full type="submit">
          Search
        </Word>
      )}
    </form>
  );
}

function Part({
  t,
  first,
  onChange,
}: {
  t: QueryAst;
  first: boolean;
  /** Null leaves it out. */
  onChange: (t: QueryAst | null) => void;
}) {
  const { now, tz } = useMail();
  const menu = useMenu();
  const { before, value } = wordsOf(t, now, tz);
  const kind = kindOf(t);
  const done = (by: QueryAst | null) => {
    menu.close();
    onChange(by);
  };
  return (
    <>
      {first && before ? " " : ", "}
      {before && `${before} `}
      <Word inline ref={menu.anchor} aria-haspopup="dialog" aria-expanded={menu.open} onClick={menu.toggle}>
        {value}
      </Word>
      {menu.open && (
        <Menu label="Change this part" anchor={menu.anchor.current} onClose={menu.close}>
          {kind && (
            <Ask
              kind={kind}
              value={rawOf(t, now, tz)}
              onDone={(next) => done(isNot(t) ? { not: next } : next)}
            />
          )}
          {kind && <div className="pa-menu__gap" />}
          <Item onSelect={() => done(turned(t))}>{isNot(t) ? "Exactly this" : "Everything but this"}</Item>
          <Item onSelect={() => done(null)}>Leave it out</Item>
        </Menu>
      )}
    </>
  );
}

/** Asks for the value of a part: one of a few, or something typed, with the people and labels one has at hand. */
function Ask({ kind, value, onDone }: { kind: Kind; value: string; onDone: (t: QueryAst) => void }) {
  const { now, tz, ownLabels, accounts } = useMail();
  const [text, setText] = useState(value);
  const [wrong, setWrong] = useState(false);
  const person = kind === "from" || kind === "to" || kind === "cc";
  const typed = text.trim().toLowerCase();
  const contacts = useBackend().useContacts(person && typed && text !== value ? typed : null) ?? [];
  const picks = PICKS[kind];
  if (picks)
    return picks.map((p) => (
      <Item
        key={p.value}
        checked={p.value === value}
        autoFocus={p.value === value}
        onSelect={() => onDone({ field: kind as "in", value: p.value })}
      >
        {p.label}
      </Item>
    ));
  const near = person
    ? contacts.slice(0, 5).map((c) => ({ value: c.email, label: c.name ?? c.email, hint: c.name && c.email }))
    : (kind === "label"
        ? ownLabels.map((l) => l.name)
        : kind === "account"
          ? accounts.map((a) => a.email)
          : []
      )
        .filter((x) => text === value || x.toLowerCase().includes(typed))
        .map((x) => ({ value: x, label: x, hint: undefined }));
  const take = (s: string) => {
    const t = termFor(kind, s, now, tz);
    if (t) onDone(t);
    else setWrong(true);
  };
  return (
    <>
      <p className="pa-menu__title">{ASKS[kind]}</p>
      <div className="pa-menu__field">
        <input
          className="pa-field"
          data-autofocus
          aria-label={ASKS[kind]}
          value={text}
          onFocus={(e) => e.target.select()}
          placeholder={kind === "after" || kind === "before" ? "1 December" : undefined}
          onChange={(e) => {
            setWrong(false);
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            take(text);
          }}
        />
      </div>
      {wrong && (
        <p className="pa-menu__text" role="alert">
          {kind === "after" || kind === "before"
            ? "That is not a day I know. Try “1 December”."
            : "Type something."}
        </p>
      )}
      {near.map((x) => (
        <Item key={x.value} hint={x.hint} onSelect={() => take(x.value)}>
          {x.label}
        </Item>
      ))}
    </>
  );
}

const MORE: readonly [string, Kind | QueryAst][] = [
  ["From someone", "from"],
  ["To someone", "to"],
  ["That says something", "text"],
  ["With a file", { field: "has", value: "attachment" }],
  ["Since a day", "after"],
  ["Before a day", "before"],
  ["Unread, starred or waiting", "is"],
  ["In a place", "in"],
  ["With a label", "label"],
  ["Of a kind", "category"],
];

function Add({ empty, onAdd }: { empty: boolean; onAdd: (t: QueryAst) => void }) {
  const menu = useMenu();
  const [kind, setKind] = useState<Kind | null>(null);
  useEffect(() => {
    if (!menu.open) setKind(null);
  }, [menu.open]);
  const done = (t: QueryAst) => {
    menu.close();
    onAdd(t);
  };
  return (
    <>
      <Word
        ref={menu.anchor}
        full={empty}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        {empty ? "Say what it is" : "Add to it"}
      </Word>
      {menu.open && (
        <Menu key={kind ?? "all"} label="Add to the search" anchor={menu.anchor.current} onClose={menu.close}>
          {kind ? (
            <Ask kind={kind} value="" onDone={done} />
          ) : (
            MORE.map(([label, x]) => (
              <Item key={label} onSelect={() => (typeof x === "string" ? setKind(x) : done(x))}>
                {label}
              </Item>
            ))
          )}
        </Menu>
      )}
    </>
  );
}

/** Nothing was found: the ways on are the same search with less in it. */
function Nothing({
  terms,
  without,
  everywhere,
}: {
  terms: readonly QueryAst[];
  without: (i: number) => void;
  everywhere: (t: QueryAst) => void;
}) {
  const { now, tz } = useMail();
  const placed = terms.some((t) => "field" in t && t.field === "in");
  return (
    <div className="pa-results__none">
      {terms.length > 1 && (
        <p>
          Try it without{" "}
          {terms.map((t, i) => {
            const w = wordsOf(t, now, tz);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence, in order
              <span key={i}>
                {i > 0 && (i === terms.length - 1 ? " or " : ", ")}
                <Word inline onClick={() => without(i)}>
                  {w.before ? `${w.before} ${w.value}` : w.value}
                </Word>
              </span>
            );
          })}
          .
        </p>
      )}
      {!placed && (
        <p>
          <Word inline onClick={() => everywhere({ field: "in", value: "anywhere" })}>
            Look in spam and trash too
          </Word>
          .
        </p>
      )}
    </div>
  );
}
