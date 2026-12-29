// Finding mail by saying what it was. The sentence becomes a search whose parts stand under it as words: press one to
// change it, turn it round or leave it out.
import type { QueryAst } from "@akatsuki/mail-model";
import { nameOf } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadAi } from "../../ai/module.ts";
import { navigate, useLocation } from "../../app/router.tsx";
import { formatRoute } from "../../app/routes.ts";
import type { AccountId, ThreadId } from "../../backend/types.ts";
import { minuteNow } from "../../lib/format.ts";
import { ownLabels, useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { useKeys } from "../kit/keys.tsx";
import { type Anchor, Menu, type MenuEntry } from "../kit/Layer.tsx";
import { Picker, type PickOption } from "../kit/Picker.tsx";
import { Lines, PlacePage } from "../list/MailPage.tsx";
import { ARCHIVE, accountName, SCHEDULED } from "../list/places.ts";
import { Rows } from "../list/Rows.tsx";
import { queryPath, SearchLine, useFind } from "./SearchLine.tsx";
import { remember, said } from "./said.ts";
import { ASKS, dayOf, itsWords, queryOf, same, termWords, understand } from "./terms.ts";

export function SearchPage({ q, account }: { q: string; account: string | null }) {
  const params = new URLSearchParams(useLocation().split("?")[1] ?? "");
  const say = params.get("say");
  const place = [ARCHIVE, SCHEDULED].find((p) => p.source.kind !== "list" && q.trim() === `in:${p.id}`);
  if (place)
    return (
      <PlacePage
        place={place}
        account={account}
        href={(row) =>
          formatRoute({ name: "search", q, threadId: row._id, ...(account && { accountId: account }) })
        }
      />
    );
  return (
    <article className="fo-stage fo-all fo-search">
      <h1 className="fo-sr">Search</h1>
      <SearchLine key="line" query={q} say={say ?? undefined} autoFocus={!q && !say} />
      {say && !q ? <Reading sentence={say} /> : q ? <Results q={q} /> : <Examples />}
    </article>
  );
}

const EXAMPLES = [
  "Who is waiting for an answer from me?",
  "Receipts from this month",
  "Unread newsletters from last week",
  "Mail I sent with a file attached",
];

function Examples() {
  const find = useFind();
  const { ai } = useMailbox();
  const reads = ai.status("nl_search") === "ready";
  const lines = reads
    ? EXAMPLES
    : ["is:unread in:inbox", "from:anna has:attachment", "subject:invoice newer_than:30d"];
  return (
    <section className="fo-examples" aria-label="Examples">
      <p className="fo-soft">
        {reads ? "Say what you remember about it." : "Write words, a name, or operators like these."}
      </p>
      <ul>
        {lines.map((x) => (
          <li key={x}>
            <TextAction ink onClick={() => find(x)}>
              {x}
            </TextAction>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** While the sentence is read. When it cannot be, its own words are looked for. */
function Reading({ sentence }: { sentence: string }) {
  const { ai, tz, labels, backend } = useMailbox();
  const splits = backend.useSplits();
  const latest = useRef({ ai, tz, labels, splits });
  latest.current = { ai, tz, labels, splits };
  const ready = ai.status("nl_search");
  useEffect(() => {
    if (ready === "loading") return;
    const stop = new AbortController();
    const words = (note?: string) => {
      const q = itsWords(sentence);
      remember(q, { sentence, note });
      navigate(queryPath(q), { replace: true });
    };
    if (ready !== "ready") return words();
    const { ai, tz, labels, splits } = latest.current;
    void (async () => {
      try {
        const lib = ai.ai ?? (await loadAi());
        const out = await lib.collectFeature(
          ai.run(
            "nl_search",
            {
              query: sentence,
              today: new Intl.DateTimeFormat("en-CA", {
                timeZone: tz,
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
              }).format(new Date()),
              timezone: tz,
              labels: ownLabels(labels)
                .map((l) => l.name)
                .join("\n"),
              splits: (splits ?? []).map((s) => s.name).join("\n"),
            },
            stop.signal,
          ),
        );
        if (stop.signal.aborted) return;
        const found = out.object as { query?: string } | null;
        const query = found?.query?.trim();
        if (!query) return words();
        remember(query, { sentence });
        navigate(queryPath(query), { replace: true });
      } catch {
        if (!stop.signal.aborted) words("Akatsuki could not read the sentence, so this looks for its words.");
      }
    })();
    return () => stop.abort();
  }, [sentence, ready]);
  return (
    <>
      <p className="fo-terms__note fo-soft" role="status">
        Reading your sentence
      </p>
      <Lines />
    </>
  );
}

function Results({ q }: { q: string }) {
  const mb = useMailbox();
  const { backend, tz } = mb;
  const now = useMemo(() => minuteNow(), []);
  const { terms, problems } = useMemo(() => understand(q, now, tz), [q, now, tz]);
  const known = useStore(said).get(q);
  const list = backend.useSearch({ q, nowAt: now });
  const thin = list.status === "done" && (list.rows.length === 0 || list.unsupported.length > 0);
  const [deeper, setDeeper] = useState(false);
  const far = useProviderSearch(q, thin || deeper);
  const here = new Set(list.rows.map((r) => r._id));
  const extra = far.rows.filter((r) => !here.has(r._id));
  const rows = extra.length > 0 ? [...list.rows, ...extra] : list.rows;
  const change = (next: QueryAst[]) => {
    const to = queryOf(next, tz);
    // The sentence stays in the field, with the search it has become.
    if (known && to) remember(to, { sentence: known.sentence });
    navigate(queryPath(to), { replace: true });
  };
  const waiting = list.status === "loading" || (rows.length === 0 && (thin ? !far.done : false));
  useKeys({ "nav.back": () => navigate("/all") });
  return (
    <>
      <Terms terms={terms} q={q} onChange={change} />
      {(known?.note || problems.length > 0) && (
        <p className="fo-terms__note fo-soft" role="status">
          {problems.length > 0 ? problems.join(" ") : known?.note}
        </p>
      )}
      {waiting ? (
        <Lines />
      ) : rows.length === 0 ? (
        <NoResults terms={terms} onChange={change} failed={far.failed} />
      ) : (
        <>
          <Rows
            key={q}
            label={`Search ${q}`}
            list={{ ...list, rows }}
            href={(r) => formatRoute({ name: "search", q, threadId: r._id })}
          />
          {list.status === "done" && (
            <p className="fo-list__end fo-soft">
              {far.done ? (
                far.failed ? (
                  "Your provider did not answer, so older mail may be missing."
                ) : (
                  "That is everything, also at your provider."
                )
              ) : deeper || thin ? (
                "Looking through your whole mailbox"
              ) : (
                <TextAction onClick={() => setDeeper(true)}>Look through the whole mailbox</TextAction>
              )}
            </p>
          )}
        </>
      )}
    </>
  );
}

/** The provider's own search: it reads whole messages and mail older than what is kept here. */
function useProviderSearch(q: string, on: boolean) {
  const { backend, accounts } = useMailbox();
  const [found, setFound] = useState<{ q: string; ids: ThreadId[]; failed: boolean } | null>(null);
  const ids = accounts.map((a) => a._id).join();
  useEffect(() => {
    if (!on) return;
    let alive = true;
    void Promise.allSettled(
      ids
        .split(",")
        .filter(Boolean)
        .map((id) => backend.worker.search(id as AccountId, q)),
    ).then((all) => {
      if (!alive) return;
      setFound({
        q,
        ids: [...new Set(all.flatMap((r) => (r.status === "fulfilled" ? r.value : [])))],
        failed: all.some((r) => r.status === "rejected"),
      });
    });
    return () => {
      alive = false;
    };
  }, [q, on, ids, backend.worker]);
  const current = found?.q === q ? found : null;
  const rows = backend.useThreadRows(current?.ids ?? NONE);
  return {
    rows: current ? [...(rows ?? [])].sort((a, b) => b.lastMessageAt - a.lastMessageAt) : [],
    done: current !== null && rows !== undefined,
    failed: current?.failed ?? false,
  };
}
const NONE: ThreadId[] = [];

function NoResults({
  terms,
  onChange,
  failed,
}: {
  terms: QueryAst[];
  onChange: (t: QueryAst[]) => void;
  failed: boolean;
}) {
  const { tz } = useMailbox();
  const now = Date.now();
  return (
    <div className="fo-nothing">
      <p className="fo-lead">{terms.length > 1 ? "Nothing matches all of this." : "Nothing matches this."}</p>
      {failed && (
        <p className="fo-soft">Your provider did not answer, so only mail that is here was looked through.</p>
      )}
      {terms.length > 1 ? (
        <>
          <p className="fo-soft">Try it without one part.</p>
          <ul>
            {terms.map((t) => (
              <li key={JSON.stringify(t)}>
                <TextAction ink underline onClick={() => onChange(terms.filter((x) => x !== t))}>
                  Without “{"text" in t ? t.text : termWords(t, now, tz)}”
                </TextAction>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="fo-soft">Try fewer letters, another name, or a word from the message.</p>
      )}
    </div>
  );
}

// ───────────── the parts ─────────────

const field = (
  f: "from" | "to" | "subject" | "in" | "is" | "has" | "label" | "filename",
  value: string,
): QueryAst => ({
  field: f,
  value,
});
const RECENT = [
  { days: 7, label: "The last week" },
  { days: 30, label: "The last month" },
  { days: 365, label: "The last year" },
];

type Edit = { at: Anchor; index: number | null; of: string; not: boolean; term: QueryAst | null };

function Terms({ terms, q, onChange }: { terms: QueryAst[]; q: string; onChange: (t: QueryAst[]) => void }) {
  const { tz } = useMailbox();
  const now = Date.now();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [raw, setRaw] = useState<string | null>(null);
  const add = useRef<HTMLSpanElement>(null);
  const put = (index: number | null, t: QueryAst | null) => {
    const next =
      index === null ? [...terms] : terms.map((x, i) => (i === index ? t : x)).filter((x) => x !== null);
    if (index === null && t && !next.some((x) => same(x, t))) next.push(t);
    onChange(next as QueryAst[]);
  };
  const press = (t: QueryAst, index: number, at: Element) => {
    const inner = "not" in t ? t.not : t;
    const of = "text" in inner ? "text" : "field" in inner ? inner.field : "group";
    setEdit({ at, index, of, not: "not" in t, term: inner });
  };
  const more = (): MenuEntry[] => {
    const ask = (of: string) => () => setEdit({ at: add.current, index: null, of, not: false, term: null });
    const has = (t: QueryAst) => terms.some((x) => same(x, t));
    const plain = (label: string, t: QueryAst): MenuEntry[] =>
      has(t) ? [] : [{ label, onSelect: () => put(null, t) }];
    return [
      { label: "From someone", onSelect: ask("from") },
      { label: "To someone", onSelect: ask("to") },
      { label: "With a label", onSelect: ask("label") },
      { label: "With words in the subject", onSelect: ask("subject") },
      "rule",
      ...plain("With a file", field("has", "attachment")),
      ...plain("Unread", field("is", "unread")),
      ...plain("Starred", field("is", "starred")),
      ...plain("Waiting for your answer", field("is", "needs_reply")),
      ...plain("In the inbox", field("in", "inbox")),
      ...plain("Spam and Trash too", field("in", "anywhere")),
      "rule",
      { label: "The last week", onSelect: () => put(null, { field: "newer_than", days: 7 }) },
      { label: "Another time", onSelect: ask("after") },
    ];
  };
  if (raw !== null)
    return (
      <div className="fo-terms">
        <input
          // biome-ignore lint/a11y/noAutofocus: opened by pressing "Edit as text"
          autoFocus
          className="fo-field fo-terms__raw"
          aria-label="The search as text"
          spellCheck={false}
          autoComplete="off"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setRaw(null);
            if (e.key !== "Enter") return;
            setRaw(null);
            navigate(queryPath(raw.trim()), { replace: true });
          }}
        />
        <TextAction small onClick={() => setRaw(null)}>
          Keep it as it was
        </TextAction>
      </div>
    );
  return (
    <section className="fo-terms" aria-label="What this search looks for">
      {terms.map((t, i) => (
        <TextAction
          key={JSON.stringify(t)}
          ink
          underline
          aria-haspopup="dialog"
          onClick={(e) => press(t, i, e.currentTarget)}
        >
          {termWords(t, now, tz)}
        </TextAction>
      ))}
      <span ref={add} className="fo-terms__add">
        <Menu
          label="Narrow it down"
          entries={more}
          trigger={(p) => (
            <button type="button" className="fo-text" {...p}>
              <span className="fo-text__label">Narrow it down</span>
            </button>
          )}
        />
        <TextAction onClick={() => setRaw(q)}>Edit as text</TextAction>
      </span>
      <TermPicker
        edit={edit}
        onClose={() => setEdit(null)}
        onPut={(t) => {
          if (edit) put(edit.index, t && edit.not ? { not: t } : t);
        }}
        onTurn={() => {
          if (edit?.term) put(edit.index, edit.not ? edit.term : { not: edit.term });
        }}
      />
    </section>
  );
}

function TermPicker({
  edit,
  onClose,
  onPut,
  onTurn,
}: {
  edit: Edit | null;
  onClose: () => void;
  onPut: (t: QueryAst | null) => void;
  onTurn: () => void;
}) {
  const { backend, labels, accounts, tz } = useMailbox();
  const [typed, setTyped] = useState("");
  const of = edit?.of ?? "";
  const people = of === "from" || of === "to" || of === "cc";
  const contacts = backend.useContacts(edit && people ? typed : null) ?? [];
  const now = Date.now();
  const dates = of === "after" || of === "before" || of === "newer_than" || of === "older_than";
  const fixed = of === "is" || of === "in" || of === "has" || of === "category" || of === "group";
  const option = (id: string, label: string, t: QueryAst, hint?: string): PickOption => ({
    id,
    label,
    hint,
    checked: edit?.term ? same(edit.term, t) : false,
    onPick: () => onPut(t),
  });
  const options = (query: string): PickOption[] => {
    // The contacts are a live query: it follows the field.
    if (query !== typed) queueMicrotask(() => setTyped(query));
    const s = query.trim();
    const near = (x: string) => x.toLowerCase().includes(s.toLowerCase());
    const out: PickOption[] = [];
    if (dates) {
      const day = dayOf(s, now, tz);
      if (day !== null)
        out.push(
          option("since", termWords({ field: "after", at: day }, now, tz), { field: "after", at: day }),
          option("before", termWords({ field: "before", at: day }, now, tz), { field: "before", at: day }),
        );
      else
        out.push(
          ...RECENT.filter((r) => near(r.label)).map((r) =>
            option(r.label, r.label, { field: "newer_than", days: r.days }),
          ),
          ...(near("Older than a year")
            ? [option("old", "Older than a year", { field: "older_than", days: 365 })]
            : []),
        );
    } else if (of === "label")
      out.push(
        ...ownLabels(labels)
          .filter((l) => near(l.name))
          .map((l) => option(l._id, l.name, field("label", l.name))),
      );
    else if (of === "account")
      out.push(
        ...accounts
          .filter((a) => near(a.email))
          .map((a) => option(a._id, a.email, { field: "account", value: a.email }, accountName(a))),
      );
    else if (!fixed) {
      if (people)
        out.push(
          ...contacts
            .slice(0, 6)
            .map((c) =>
              option(c.email, nameOf(c), { field: of as "from", value: c.email }, c.name && c.email),
            ),
        );
      if (s)
        out.unshift(
          option(
            "typed",
            people ? `Anyone called “${s}”` : `“${s}”`,
            of === "text" ? { text: s, phrase: /\s/.test(s) } : { field: of as "subject", value: s },
          ),
        );
      // Enter takes a person that is really there before the bare letters.
      if (people && s && contacts.length > 0) out.push(out.shift()!);
    }
    if (edit?.index !== null && !s) {
      const turn = { id: "turn", label: edit?.not ? "Only this" : "Everything but this", onPick: onTurn };
      out.push(...(of === "in" || of === "group" ? [] : [turn]), {
        id: "drop",
        label: "Leave this out",
        onPick: () => onPut(null),
      });
    }
    return out;
  };
  return (
    <Picker
      open={edit !== null}
      onClose={() => {
        setTyped("");
        onClose();
      }}
      anchor={edit?.at}
      label="Change this part"
      placeholder={
        dates
          ? "1 December, or 2026-12-01"
          : fixed
            ? "What to do with it"
            : (ASKS[of as "from"] ?? "Another value")
      }
      options={options}
      empty={() =>
        dates ? "Write a day, like 1 December." : of === "label" ? "No label has that name." : null
      }
    />
  );
}
