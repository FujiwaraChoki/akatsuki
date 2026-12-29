// Everything that is not the run: every place mail can be in, on one page. The title is the way from one place to
// another, and the line above it finds anything in your own words.
import { listSome, nameOf } from "@akatsuki/pilot";
import { useMemo } from "react";
import { navigate, useLocation } from "../../app/router.tsx";
import { formatRoute, type Route } from "../../app/routes.ts";
import type { AccountId, ListResult, ThreadId, ThreadRow } from "../../backend/types.ts";
import { minuteNow } from "../../lib/format.ts";
import { desk, type Mailbox, useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { Icon } from "../kit/Icon.tsx";
import { Menu, type MenuEntry } from "../kit/Layer.tsx";
import { Words } from "../kit/Rows.tsx";
import { shortWhen } from "../kit/TimePicker.tsx";
import { SearchLine } from "../search/SearchLine.tsx";
import { accountName, labelPlaces, PLACES, type Place, placeOf } from "./places.ts";
import { Rows } from "./Rows.tsx";
import { Scheduled } from "./Scheduled.tsx";

type MailRoute = Extract<Route, { name: "mail" }>;

export function MailPage({ route }: { route: MailRoute }) {
  const { labels } = useMailbox();
  const place = placeOf(route.view, labels);
  return (
    <PlacePage
      place={place}
      href={(row) => formatRoute({ ...route, threadId: row._id })}
      account={route.accountId ?? null}
    />
  );
}

export function PlacePage({
  place,
  href,
  account,
}: {
  place: Place;
  href: (row: ThreadRow) => string;
  account: string | null;
}) {
  const mb = useMailbox();
  const path = useLocation();
  const several = mb.accounts.length > 1 && (place.source.kind === "list" || place.source.kind === "search");
  // Labels belong to one account already.
  const filter = several && !(place.source.kind === "list" && place.source.labelKey.startsWith("l:"));
  const to = (id: string) => {
    const url = new URL(path, window.location.origin);
    if (id === "all") url.searchParams.delete("account");
    else url.searchParams.set("account", id);
    navigate(url.pathname + url.search, { replace: true });
  };
  return (
    <article className="fo-stage fo-all">
      <SearchLine />
      <header className="fo-all__head">
        <h1 className="fo-display">
          <Menu
            label="Places"
            entries={() => places(mb, place)}
            trigger={(p) => (
              <button type="button" className="fo-all__title" {...p}>
                {place.name}
                <Icon name="down" width={22} height={22} />
              </button>
            )}
          />
        </h1>
        {filter && (
          <Words
            label="Whose mail"
            options={[
              { id: "all", label: mb.accounts.length === 2 ? "Both" : "Every account" },
              ...mb.accounts.map((a) => ({ id: a._id as string, label: accountName(a) })),
            ]}
            value={account ?? "all"}
            onPick={to}
          />
        )}
      </header>
      {place.source.kind === "scheduled" ? (
        <Scheduled place={place} />
      ) : (
        <Content key={`${place.id}|${account}`} place={place} account={account} href={href} />
      )}
    </article>
  );
}

function places(mb: Mailbox, now: Place): MenuEntry[] {
  const entry = (p: Place): MenuEntry => ({
    label: p.name,
    checked: p.path === now.path,
    onSelect: () => navigate(p.path),
  });
  const own = labelPlaces(mb.labels);
  const twice = (name: string) => own.filter((p) => p.name === name).length > 1;
  const whose = (id: string) => {
    const l = mb.labels.find((x) => x._id === id);
    const a = mb.accounts.find((x) => x._id === l?.accountId);
    return a && accountName(a);
  };
  return [
    ...PLACES.map(entry),
    ...(own.length > 0
      ? [
          "rule" as const,
          { title: "Labels" },
          ...own.map(
            (p) => ({ ...(entry(p) as object), ...(twice(p.name) && { hint: whose(p.id) }) }) as MenuEntry,
          ),
        ]
      : []),
  ];
}

/** The rows of a place, from whichever query has them. */
function useRows(place: Place, account: string | null): ListResult {
  const { backend } = useMailbox();
  const { source } = place;
  const accountId = (account ?? undefined) as AccountId | undefined;
  const nowAt = useMemo(() => minuteNow(), []);
  const list = backend.useThreadList(
    source.kind === "list" ? { labelKey: source.labelKey, ...(accountId && { accountId }) } : null,
  );
  const found = backend.useSearch(
    source.kind === "search" ? { q: source.q, nowAt, ...(accountId && { accountId }) } : null,
  );
  const timers = backend.useTimers("reminder");
  const ids = useMemo(
    () =>
      source.kind === "reminders"
        ? [...(timers ?? [])].sort((a, b) => a.fireAt - b.fireAt).map((t) => t.threadId as ThreadId)
        : [],
    [source.kind, timers],
  );
  const reminded = backend.useThreadRows(ids);
  if (source.kind === "list") return list;
  if (source.kind === "search") return found;
  return {
    rows: reminded ?? [],
    status: timers === undefined || reminded === undefined ? "loading" : "done",
    loadMore: () => undefined,
  };
}

function Content({
  place,
  account,
  href,
}: {
  place: Place;
  account: string | null;
  href: (row: ThreadRow) => string;
}) {
  const { tz } = useMailbox();
  const list = useRows(place, account);
  const now = Date.now();
  const when =
    place.id === "snoozed"
      ? (r: ThreadRow) => (r.snoozedUntil ? shortWhen(r.snoozedUntil, now, tz) : "")
      : place.id === "reminders"
        ? (r: ThreadRow) => (r.reminderAt ? shortWhen(r.reminderAt, now, tz) : "")
        : undefined;
  const here = place.id === "drafts" ? desk.here() : [];
  const onTheWay = place.id === "drafts" ? desk.onTheWay(list.rows) : [];
  if (list.rows.length === 0 && here.length + onTheWay.length === 0)
    return list.status === "done" ? <Nothing text={place.empty} /> : <Lines />;
  return (
    <>
      {here.length > 0 && <Here title="Only on this device" drafts={here} />}
      {onTheWay.length > 0 && <Here title="Just now" drafts={onTheWay} />}
      <Rows list={list} href={href} when={when} label={place.name} />
    </>
  );
}

/** Drafts this device has and the provider's list does not show yet. */
function Here({ title, drafts }: { title: string; drafts: ReturnType<typeof desk.here> }) {
  return (
    <section className="fo-list" aria-label={title}>
      <h2 className="fo-list__day">{title}</h2>
      <ul>
        {drafts.map((d) => (
          <li key={d.clientDraftId} className="fo-mail">
            <a
              className="fo-mail__open"
              href={d.threadId ? `/all/t/${d.threadId}` : `/compose?letter=${d.clientDraftId}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(e.currentTarget.getAttribute("href")!);
              }}
            >
              <span className="fo-mail__who">{listSome(d.to.map(nameOf), 2) || "To nobody yet"}</span>
              <span className="fo-mail__line">
                <span className="fo-mail__subject">{d.subject || "No subject"}</span>
                <span className="fo-mail__snippet"> {d.body.slice(0, 160)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Nothing({ text }: { text: string }) {
  return (
    <div className="fo-nothing">
      <p className="fo-lead fo-soft">{text}</p>
      <TextAction ink underline onClick={() => navigate("/")}>
        Back to your run
      </TextAction>
    </div>
  );
}

/** The shape of a list on its way. */
export function Lines() {
  return (
    <div className="fo-lines" role="status" aria-label="Loading">
      {[62, 84, 71, 90, 66, 78].map((w) => (
        <span key={w}>
          <span className="fo-bone" style={{ width: "24%" }} />
          <span className="fo-bone" style={{ width: `${w}%` }} />
        </span>
      ))}
    </div>
  );
}
