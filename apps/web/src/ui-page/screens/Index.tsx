// Every conversation, set like the index of a book: one line each, by date or by person. The places stand in the
// margin like a table of contents; what the list shows is one sentence whose words can be changed.
import { capitalize, createStore, nameOf } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { navigate, useLocation } from "../../app/router.tsx";
import type { MailboxView } from "../../app/routes.ts";
import { useBackend } from "../../backend/context.tsx";
import type { AccountId, ListResult, ThreadRow } from "../../backend/types.ts";
import type { LocalDraft } from "../../compose/model.ts";
import { hasContent } from "../../compose/model.ts";
import { uuidv7 } from "../../lib/ids.ts";
import { Contents, ContentsTitle, type Entry } from "../kit/Contents.tsx";
import { Choice } from "../kit/Inline.tsx";
import { usePhone } from "../kit/motion.ts";
import { DONE, notify } from "../kit/notices.tsx";
import { entryDate, moment } from "../kit/text.ts";
import { Unfold } from "../kit/Unfold.tsx";
import { Word } from "../kit/Word.tsx";
import { chooseSome, toggleChosen } from "../state/chosen.ts";
import { localDrafts } from "../state/desk.ts";
import { byDate, byPerson } from "../state/groups.ts";
import { resumeLetter } from "../state/letter.ts";
import { useMail } from "../state/mail.tsx";
import { labelPlace, PLACES, type Place, pathOf, placeOf } from "../state/places.ts";
import { Conversation } from "./Conversation.tsx";
import { Entries } from "./Entries.tsx";
import { PhoneSheet } from "./PhoneSheet.tsx";
import { Timed } from "./Timed.tsx";
import { useList } from "./useList.tsx";
import { useFocusBack, useFoldOutside, useKeepFocus, useKeepInView, useNearEnd } from "./useStops.ts";

type By = "date" | "person";
/** How the index is set stays that way from place to place. */
const by = createStore<By>("date");
/** Places where it makes a difference whether something was read. */
const HAS_UNREAD: ReadonlySet<string> = new Set(["inbox", "starred", "archive", "all", "label"]);
/** Enough for an index by person. Beyond that it says that it is not all. */
const ENOUGH = 600;

export function Index({
  view,
  threadId,
  accountId,
}: {
  view: MailboxView;
  threadId: string | null;
  accountId: string | undefined;
}) {
  const { labels } = useMail();
  const search = useLocation().split("?")[1] ?? "";
  const place = placeOf(view, search, labels);
  return <List key={`${place.id}:${accountId ?? ""}`} {...{ place, threadId, accountId }} />;
}

/** The rows of a place, whichever way they are found. */
function useRows(place: Place, accountId: string | undefined, unread: boolean): ListResult {
  const { now } = useMail();
  const backend = useBackend();
  const { rows } = place;
  const labelKey = typeof rows === "object" && "labelKey" in rows ? rows.labelKey : null;
  const q = typeof rows === "object" && "q" in rows ? rows.q : null;
  const scope = useMemo(() => (accountId ? { accountId: accountId as AccountId } : {}), [accountId]);
  const list = backend.useThreadList(
    useMemo(
      () => (labelKey ? { labelKey, ...scope, ...(unread && { unreadOnly: true }) } : null),
      [labelKey, scope, unread],
    ),
  );
  const hits = backend.useSearch(
    useMemo(
      () => (q ? { q: unread ? `${q} is:unread` : q, nowAt: now, ...scope } : null),
      [q, scope, unread, now],
    ),
  );
  return q ? hits : list;
}

function List({
  place,
  threadId,
  accountId,
}: {
  place: Place;
  threadId: string | null;
  accountId: string | undefined;
}) {
  const { accounts, myEmails, now, tz } = useMail();
  const phone = usePhone();
  const page = useRef<HTMLElement>(null);
  const order = useStore(by);
  const [unread, setUnread] = useState(false);
  const timed = place.rows === "timed";
  const { rows, status, loadMore } = useRows(place, accountId, unread);
  const open = phone ? null : threadId;
  const person = order === "person" && !timed;
  const complete = status === "done";

  // By person the whole place is needed, or the letters would not be true.
  useEffect(() => {
    if (person && status === "more" && rows.length < ENOUGH) loadMore(100);
  }, [person, status, rows.length, loadMore]);
  const more = status === "more" && !(person && rows.length < ENOUGH);
  const end = useNearEnd(more && !person, () => loadMore(50));

  // Put off mail is sorted by when it comes back, everything else by what happened last.
  const later = place.id === "snoozed";
  const groups = useMemo(() => {
    if (person) return byPerson(rows, myEmails);
    if (!later) return byDate(rows, (r) => r.sortAt, now, tz);
    const back = (r: ThreadRow) => r.snoozedUntil ?? r.sortAt;
    return byDate(
      [...rows].sort((a, b) => back(a) - back(b)),
      back,
      now,
      tz,
    );
  }, [rows, person, later, myEmails, now, tz]);
  const inOrder = useMemo(() => groups.flatMap((g) => g.rows), [groups]);

  const at = (t?: string) => pathOf(place, { accountId, ...(t && { threadId: t }) });
  const fold = () => navigate(at());

  const { ids, choosing, menus } = useList(page, {
    rows: inOrder,
    complete,
    loading: status === "loading",
    threadId,
    onOpen: (t) => navigate(at(t)),
    onBack: () => (threadId ? fold() : navigate("/home")),
    fixed: timed,
  });
  useKeepInView(page, open);
  useFoldOutside(open !== null, fold);
  useKeepFocus(page);
  useFocusBack(page, threadId, phone);

  // A conversation that is not in the list any more (or was opened by its address) still opens, above it.
  const loose = threadId !== null && !phone && status !== "loading" && !rows.some((r) => r._id === threadId);

  const places = usePlaces(accountId);
  const box = accounts.find((a) => a._id === accountId);
  /** The sentence under the title: what it is set by, and what is left out. */
  const settings: { word: string; choice: () => ReactNode }[] = [];
  if (!timed && !later)
    settings.push({
      word: "by",
      choice: () => (
        <Choice
          label="Set the index"
          value={order}
          options={[
            { value: "date", label: "date" },
            { value: "person", label: "person" },
          ]}
          onChange={(v) => by.set(v)}
        />
      ),
    });
  if (!timed && accounts.length > 1)
    settings.push({
      word: "from",
      choice: () => (
        <Choice
          label="Which mailbox"
          value={accountId ?? ""}
          options={[
            { value: "", label: "every mailbox" },
            ...accounts.map((a) => ({
              value: a._id as string,
              label: a.displayName || a.email,
              ...(a.displayName && a.displayName !== a.email && { hint: a.email }),
            })),
          ]}
          onChange={(v) => navigate(pathOf(place, { accountId: v || undefined }))}
        />
      ),
    });
  if (HAS_UNREAD.has(place.id.split(":")[0]!))
    settings.push({
      word: "",
      choice: () => (
        <Choice
          label="Read or unread"
          value={unread}
          options={[
            { value: false, label: "read and unread" },
            { value: true, label: "unread only" },
          ]}
          onChange={setUnread}
        />
      ),
    });
  const loading = !timed && status === "loading";
  const empty = !timed && !loading && rows.length === 0;
  return (
    <main ref={page} className="pa-page pa-index" data-open={open || undefined}>
      <Contents label="Places" lists={places} at={place.id} />
      <header className="pa-date pa-dims">
        <ContentsTitle label="Places" lists={places} at={place.id}>
          {place.name}
        </ContentsTitle>
        <p className="pa-date__rest">
          {settings.map((x, i) => (
            <Fragment key={x.word}>
              {i > 0 ? `, ${x.word}` : capitalize(x.word)}
              {x.word && " "}
              {x.choice()}
              {i === settings.length - 1 && ". "}
            </Fragment>
          ))}
          {!timed && rows.length > 1 && !choosing && (
            <>
              <Word inline onClick={chooseSome}>
                Choose several
              </Word>
              .
            </>
          )}
          {timed && "What leaves or comes back by itself."}
        </p>
      </header>
      {loose && (
        <div className="pa-index__loose">
          <Conversation threadId={threadId} onDone={fold} />
        </div>
      )}
      {place.id === "drafts" && !accountId && <OnThisDevice rows={rows} loaded={!loading} />}
      {timed ? (
        <Timed
          open={open}
          onOpen={(t) => navigate(t === threadId ? at() : at(t))}
          fold={fold}
          empty={place.empty}
        />
      ) : loading ? (
        <p className="pa-quiet pa-index__wait" role="status">
          Opening
        </p>
      ) : empty ? (
        <p className="pa-p pa-ink--faint">
          {unread
            ? "Nothing here is unread."
            : box
              ? `Nothing from ${box.displayName || box.email} is here.`
              : place.empty}
        </p>
      ) : (
        <div className="pa-index__list" data-choosing={choosing || undefined}>
          {groups.map((g) => (
            <section key={g.title} className="pa-group">
              <h2 className="pa-pastday__title pa-dims">{g.title}</h2>
              <Entries
                label={g.title}
                rows={g.rows}
                open={open}
                onOpen={(t) => navigate(t === threadId ? at() : at(t))}
                choosing={choosing}
                chosen={ids}
                onChoose={toggleChosen}
                once={person}
                {...(later && {
                  when: (r: ThreadRow) => (r.snoozedUntil ? moment(r.snoozedUntil, now, tz) : "Soon"),
                })}
                unfolded={(t) => (
                  <Unfold open={open === t}>
                    <Conversation threadId={t} onDone={fold} named />
                  </Unfold>
                )}
              />
            </section>
          ))}
        </div>
      )}
      {!timed && (
        <div ref={end} className="pa-index__more pa-dims">
          {more && (
            <>
              {person && (
                <span className="pa-quiet">
                  Only the newest {rows.length} conversations are in this index so far.{" "}
                </span>
              )}
              <Word onClick={() => loadMore(person ? 200 : 50)}>Show more</Word>
            </>
          )}
          {status === "loading_more" && <span className="pa-quiet">Loading more</span>}
        </div>
      )}
      {menus}
      {phone && <PhoneSheet threadId={threadId} onClose={fold} />}
    </main>
  );
}

// ───────────── where one can go ─────────────

function usePlaces(accountId: string | undefined): readonly (readonly Entry[])[] {
  const { labels, accounts } = useMail();
  return useMemo(() => {
    const own = labels.filter((l) => l.kind !== "system" && !l.role);
    const count = new Map<string, number>();
    for (const l of own) count.set(l.name.toLowerCase(), (count.get(l.name.toLowerCase()) ?? 0) + 1);
    return [
      PLACES.map((p) => ({ id: p.id, name: p.name, href: pathOf(p, { accountId }) })),
      own
        .map((l) => {
          const place = labelPlace(l);
          const box = accounts.find((a) => a._id === l.accountId);
          // Two mailboxes may have a label of the same name.
          const twice = (count.get(l.name.toLowerCase()) ?? 0) > 1 && box;
          return {
            id: place.id,
            name: twice ? `${l.name}, ${box.displayName || box.email}` : l.name,
            href: pathOf(place),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    ];
  }, [labels, accounts, accountId]);
}

// ───────────── drafts that never left this device ─────────────

function OnThisDevice({ rows, loaded }: { rows: readonly ThreadRow[]; loaded: boolean }) {
  const { now, tz, m } = useMail();
  const metas = useBackend().useDrafts();
  const [kept, setKept] = useState<LocalDraft[]>([]);
  const [turn, setTurn] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when one was thrown away or the list changed
  useEffect(() => {
    let live = true;
    void localDrafts()
      .entries()
      .then((list) => live && setKept(list.map(([, d]) => d).filter(hasContent)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [turn, rows.length]);
  if (!loaded || metas === undefined) return null;
  const there = new Set<string>(rows.map((r) => r._id));
  // One that is in the mailbox already stands in the list below.
  const known = new Set(metas.filter((d) => d.threadId && there.has(d.threadId)).map((d) => d.clientDraftId));
  const list = kept
    .filter((d) => !known.has(d.clientDraftId) && !(d.threadId && there.has(d.threadId)))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  if (list.length === 0) return null;
  const throwAway = async (d: LocalDraft) => {
    await localDrafts().delete(d.clientDraftId);
    if (d.version > 0)
      await m.discardDraft({ clientOpId: uuidv7(), clientDraftId: d.clientDraftId }).catch(() => undefined);
    setTurn((t) => t + 1);
    notify({
      id: DONE,
      title: "The draft is thrown away.",
      durationMs: 10_000,
      action: {
        label: "Undo",
        onAction: () => {
          const back = { ...d, clientDraftId: uuidv7(), version: 0 };
          void localDrafts()
            .put(back.clientDraftId, back)
            .then(() => setTurn((t) => t + 1));
        },
      },
    });
  };
  return (
    <section className="pa-group">
      <h2 className="pa-pastday__title">On this device</h2>
      <ul className="pa-entries" aria-label="On this device">
        {list.map((d) => (
          <li key={d.clientDraftId} className="pa-entry">
            <div className="pa-entry__line">
              <button
                type="button"
                className="pa-entry__link"
                data-pa-nav
                data-pa-stop
                onClick={() => {
                  if (d.mode !== "new" && d.threadId)
                    return navigate(`/home/t/${encodeURIComponent(d.threadId)}`);
                  resumeLetter(d);
                  navigate("/compose");
                }}
              >
                <span className="pa-entry__who">{d.to[0] ? nameOf(d.to[0]) : "Nobody yet"}</span>
                <span className="pa-entry__what">{d.subject || d.body.slice(0, 120) || "No subject"}</span>
              </button>
              <span className="pa-entry__end">
                <Word className="pa-entry__choose" onClick={() => void throwAway(d)}>
                  Throw away
                </Word>
                <time className="pa-entry__date">{entryDate(d.updatedAt, now, tz)}</time>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
