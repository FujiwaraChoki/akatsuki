// The index of the book: every conversation on one line, by date or by person, of one place, label or mailbox. The
// heading says which, and is where that is changed.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { useStore } from "@akatsuki/pilot/react";
import { useMutation, useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshControl, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glass } from "../../src/components/Glass";
import { convex, worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import { useOverlayFrame } from "../../src/lib/fold";
import * as haptics from "../../src/lib/haptics";
import { useShortcuts } from "../../src/state/keyboard";
import { useMail } from "../../src/state/mail";
import { showToast } from "../../src/state/toasts";
import { emptyCompose } from "../../src/vm/compose";
import { SCHEDULED_STATES, type ScheduledRow, scheduledRows } from "../../src/vm/scheduled";
import { accountName } from "../logic/accounts";
import { useStaged } from "../logic/demo";
import { draftEntries, type Kept } from "../logic/drafts";
import { growFrom } from "../logic/heading";
import { openDraft } from "../logic/openDraft";
import { type Row, usePageState } from "../logic/PageProvider";
import {
  capitalize,
  countOf,
  firstNameOf,
  letterKey,
  listSome,
  nameOf,
  numberWord,
  onPhrase,
  personOf,
} from "../logic/pilot";
import { byDate, byPerson, headOf, type Item, lineOf, type PlaceInfo, placeOfRoute } from "../logic/places";
import { dropScheduled, scheduledCopy } from "../logic/scheduledCopy";
import { adopted, kept, letters, replies } from "../logic/state";
import { useActs } from "../logic/useActs";
import { useCommand } from "../logic/useCommand";
import { useThreads } from "../logic/useThreads";
import { entryDate, leaves } from "../logic/when";
import { ActionLeaf } from "../parts/ActionLeaf";
import { Appear } from "../parts/Appear";
import { Button } from "../parts/Button";
import { CHAPTER_TOP, ChapterTop, useChapterScroll } from "../parts/Chapter";
import { CommandLine, LINE_ROOM } from "../parts/CommandLine";
import { Entry } from "../parts/Entry";
import { LabelLeaf, MoveLeaf } from "../parts/LabelLeaf";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { PlacesLeaf } from "../parts/PlacesLeaf";
import { Screen } from "../parts/Screen";
import type { SwipeAct } from "../parts/Swipe";
import { TimeLeaf } from "../parts/TimeLeaf";
import { Inline, Type, Word } from "../parts/Type";
import { edge, LINE, MARGIN, MEASURE, MOTION, usePage } from "../theme";

/** How far back "by person" reads by itself. */
const FAR = 300;

export function Index() {
  const params = useLocalSearchParams<{ place?: string; label?: string; account?: string; by?: string }>();
  // Another place starts at its top, with nothing chosen.
  return (
    <Screen>
      <Book key={`${params.place}:${params.label}:${params.account}`} />
    </Screen>
  );
}

const MAIN: Record<PlaceInfo["main"], string> = {
  archive: "Archive",
  trash: "Move to trash",
  moveToInbox: "Move to inbox",
  unsnooze: "Bring back",
  notSpam: "Not spam",
  untrash: "Put back",
};
/** Beside a count the button has less room. */
const MAIN_SHORT: Record<PlaceInfo["main"], string> = { ...MAIN, trash: "Trash", moveToInbox: "To inbox" };

function Book() {
  const p = usePage();
  const mail = useMail();
  const page = usePageState();
  const acts = useActs();
  const leaf = useLeaf();
  const insets = useSafeAreaInsets();
  const frame = useOverlayFrame();
  const staged = useStaged();
  const command = useCommand(acts, { elsewhere: true });
  const params = useLocalSearchParams<{ place?: string; label?: string; account?: string; by?: string }>();
  const place = placeOfRoute(params, mail.labels);
  const label = params.label ? mail.labels.find((l) => l._id === params.label) : undefined;
  const accountId = params.account ?? (label?.accountId as string | undefined) ?? null;
  const account = accountId ? mail.accountById.get(accountId) : undefined;
  const people = params.by === "person" && !["scheduled", "drafts", "snoozed"].includes(place.id);
  const list = useThreads(place, accountId, people ? FAR : 20);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const { y, onScroll } = useChapterScroll();
  const { now } = page;
  const { timeZone, selfEmails } = mail;

  const go = (to: Partial<typeof params>) => router.setParams(to);
  const items = useMemo<Item<Row>[]>(
    () =>
      people
        ? byPerson(list.rows, selfEmails, open)
        : place.id === "snoozed"
          ? byDate(
              [...list.rows].sort((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0)),
              now,
              timeZone,
              (r) => r.snoozedUntil ?? r.lastMessageAt,
            )
          : byDate(list.rows, now, timeZone),
    [people, list.rows, selfEmails, open, place.id, now, timeZone],
  );

  // ───────────── what an entry can do ─────────────
  const openThread = useCallback((threadId: string) => {
    growFrom(null);
    router.navigate({ pathname: "/thread/[threadId]", params: { threadId } });
  }, []);
  const doMain = (rows: readonly Row[]) => {
    if (place.main === "archive") void acts.archive(rows, undefined, true);
    else if (place.main === "trash") void acts.trash(rows, true);
    else acts.bringBack(rows, place.main);
  };
  const later = (rows: readonly Row[], then?: () => void) =>
    leaf.open(
      <TimeLeaf
        purpose="later"
        note={
          rows.length === 1 ? lineOf(rows[0] as Row) : countOf(rows.length, "conversation", "conversations")
        }
        onPick={(at) => {
          acts.later(rows, at, true);
          then?.();
        }}
      />,
      { label: "Later" },
    );
  const choose = (id: string) =>
    setChosen((c) => {
      const next = new Set(c ?? []);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const more = (row: Row) =>
    leaf.open(
      <ActionLeaf
        row={row}
        acts={acts}
        away
        first={place.main === "archive"}
        title={nameOf(personOf(row, selfEmails))}
        extra={[
          ...(place.main !== "archive" && place.main !== "trash"
            ? [{ title: MAIN[place.main], onPress: () => doMain([row]) }]
            : []),
          { title: "Choose several", onPress: () => choose(row._id) },
        ]}
      />,
      { label: "Actions" },
    );
  const near = (row: Row): SwipeAct | undefined =>
    place.id === "spam" || place.id === "trash" || place.id === "sent"
      ? undefined
      : { title: "Later", run: () => later([row]) };
  const far = (row: Row): SwipeAct | undefined =>
    place.main === "archive" && !row.labelKeys.includes(SYS.inbox)
      ? undefined
      : { title: MAIN[place.main], run: () => doMain([row]) };

  // ───────────── several at once ─────────────
  const picked = chosen ? list.rows.filter((r) => chosen.has(r._id)) : [];
  const done = () => setChosen(null);
  const several = () =>
    leaf.open(
      <SeveralLeaf
        rows={picked}
        place={place}
        onLater={() => later(picked, done)}
        onRun={(run) => {
          leaf.close();
          run();
          done();
        }}
        acts={acts}
        onLeft={done}
      />,
      { label: "What to do with them" },
    );
  const can = !["scheduled", "drafts"].includes(place.id) && list.rows.length > 0;

  useShortcuts("list", {
    "thread.archive": () => {
      if (picked.length === 0) return;
      doMain(picked);
      done();
    },
  });

  const stagedOnce = useRef(false);
  useEffect(() => {
    if (stagedOnce.current || list.loading) return;
    if (staged.leaf === "places") {
      stagedOnce.current = true;
      places();
    } else if (staged.choose && list.rows.length > 0) {
      stagedOnce.current = true;
      setChosen(new Set(list.rows.slice(0, Number(staged.choose)).map((r) => r._id)));
    }
  });

  // ───────────── the heading ─────────────
  const places = () =>
    leaf.open(
      <PlacesLeaf
        accountId={accountId}
        current={params.label ?? place.id}
        onPick={(to) => {
          leaf.close();
          router.setParams({
            place: to.place,
            label: to.label ?? undefined,
            // A label belongs to its mailbox already.
            ...(to.label ? { account: undefined } : {}),
          });
        }}
      />,
      { label: "Where to look" },
    );
  const mailboxes = () =>
    leaf.open(
      <LeafBody title="Which mailbox?">
        {[null, ...mail.accounts].map((a) => (
          <LeafLine
            key={a?._id ?? "all"}
            title={a ? accountName(a, mail.accounts) : "All of them"}
            note={a && accountName(a, mail.accounts) !== a.email ? a.email : null}
            ink={(a?._id ?? null) === accountId ? "full" : "soft"}
            selected={(a?._id ?? null) === accountId}
            onPress={() => {
              leaf.close();
              go({ account: a?._id, ...(params.label ? { label: undefined, place: "inbox" } : {}) });
            }}
          />
        ))}
      </LeafBody>,
      { label: "Which mailbox" },
    );
  const orders = !["scheduled", "drafts", "snoozed"].includes(place.id);
  const head = (
    <View style={{ paddingHorizontal: MARGIN, paddingTop: insets.top + CHAPTER_TOP, paddingBottom: 6 }}>
      <Type as="title" accessibilityRole="header">
        <Inline accessibilityHint="Changes the place" onPress={places}>
          {place.title}
        </Inline>
      </Type>
      <Type as="past" ink="faint" style={{ paddingTop: 6 }}>
        {place.id === "snoozed"
          ? "by when it comes back"
          : place.id === "scheduled"
            ? "by when it leaves"
            : orders
              ? "by "
              : "newest first"}
        {orders ? (
          <Inline
            ink="soft"
            accessibilityHint={people ? "Sorts by date" : "Sorts by person"}
            onPress={() => {
              haptics.tick();
              go({ by: people ? undefined : "person" });
            }}
          >
            {people ? "person" : "date"}
          </Inline>
        ) : null}
        {mail.accounts.length > 1 ? (
          <>
            {", from "}
            <Inline ink="soft" onPress={mailboxes}>
              {account
                ? accountName(account, mail.accounts)
                : mail.accounts.length === 2
                  ? "both mailboxes"
                  : `all ${numberWord(mail.accounts.length)} mailboxes`}
            </Inline>
          </>
        ) : null}
      </Type>
    </View>
  );

  const [fetching, setFetching] = useState(false);
  const refresh = () => {
    const w = worker;
    if (!w) return;
    setFetching(true);
    void Promise.allSettled(mail.accounts.map((a) => w.syncAccount(a._id as Id<"mailAccounts">))).finally(
      () => setFetching(false),
    );
  };

  const special =
    place.id === "scheduled" ? (
      <Scheduled accountId={accountId} />
    ) : place.id === "drafts" ? (
      <Drafts rows={list.rows} loading={list.loading} onDiscard={(r) => void acts.trash([r], true)} />
    ) : null;
  const none = !special && !list.loading && !list.older && list.rows.length === 0;

  return (
    <View style={{ flex: 1 }}>
      <Animated.FlatList
        data={special ? [] : items}
        keyExtractor={(i) => i.key}
        onScroll={onScroll}
        scrollEventThrottle={16}
        extraData={chosen}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        scrollsToTop
        initialNumToRender={18}
        windowSize={9}
        onEndReachedThreshold={1.2}
        onEndReached={() => !people && list.more()}
        refreshControl={
          <RefreshControl
            refreshing={fetching}
            onRefresh={refresh}
            tintColor={p.ink.faint}
            progressViewOffset={insets.top + 30}
          />
        }
        style={{ width: "100%", maxWidth: MEASURE, alignSelf: "center" }}
        contentContainerStyle={{ paddingBottom: insets.bottom + LINE_ROOM + 24 }}
        ListHeaderComponent={
          <>
            {head}
            {special}
            {place.id === "snoozed" ? <Reminders onOpen={openThread} accountId={accountId} /> : null}
            {none ? <Empty place={place} /> : null}
          </>
        }
        ListFooterComponent={
          list.rows.length > 0 && list.older ? (
            <View style={{ paddingHorizontal: MARGIN, paddingTop: 28 }}>
              {people ? (
                <>
                  <Type as="note" ink="faint">
                    {`These are the newest ${list.rows.length} conversations.`}
                  </Type>
                  <Word ink="soft" disabled={list.fetching} onPress={list.more}>
                    Read further back
                  </Word>
                </>
              ) : null}
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          switch (item.kind) {
            case "head":
              return <Head title={item.title} />;
            case "person":
              return (
                <View style={{ paddingHorizontal: MARGIN, paddingTop: 18, marginBottom: -5 }}>
                  <Type as="past" accessibilityRole="header" numberOfLines={1}>
                    {nameOf(item.who.email ? item.who : null)}
                  </Type>
                </View>
              );
            case "more":
              return (
                <Word
                  as="note"
                  ink="faint"
                  style={{ paddingHorizontal: MARGIN }}
                  onPress={() => setOpen((o) => new Set(o).add(item.person))}
                >
                  {`${capitalize(numberWord(item.count))} more`}
                </Word>
              );
            case "entry": {
              const r = item.row;
              return (
                <Entry
                  id={r._id}
                  name={item.under ? undefined : nameOf(personOf(r, selfEmails))}
                  line={lineOf(r)}
                  date={entryDate(item.at, now, timeZone, item.under)}
                  fresh={r.unreadCount > 0}
                  chosen={chosen ? chosen.has(r._id) : undefined}
                  onOpen={() => (chosen ? choose(r._id) : openThread(r._id))}
                  onHold={() => more(r)}
                  near={near(r)}
                  far={far(r)}
                />
              );
            }
          }
        }}
      />
      <ChapterTop
        y={y}
        title={place.title}
        {...(chosen && { onEscape: done })}
        {...(chosen ? { back: picked.length === list.rows.length ? "Choose none" : "Choose all" } : {})}
        {...(chosen && {
          onBack: () =>
            setChosen(picked.length === list.rows.length ? new Set() : new Set(list.rows.map((r) => r._id))),
        })}
        right={
          chosen ? (
            <Word onPress={done}>Done</Word>
          ) : can ? (
            <Word onPress={() => setChosen(new Set())}>Choose</Word>
          ) : null
        }
      />
      {chosen ? (
        <View
          pointerEvents="none"
          style={[
            { position: "absolute", left: 0, right: 0, bottom: 0, height: insets.bottom + LINE + 40 },
            edge(p, "bottom", insets.bottom + LINE - 6, insets.bottom + LINE + 34),
          ]}
        />
      ) : null}
      {chosen ? (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: frame.left + 12,
            right: frame.right + 12,
            bottom: Math.max(insets.bottom - 8, 12),
            alignItems: "center",
          }}
        >
          <View style={{ width: "100%", maxWidth: MEASURE, flexDirection: "row", gap: 8 }}>
            <Glass
              style={{
                flex: 1,
                minHeight: LINE,
                borderRadius: LINE / 2,
                borderCurve: "continuous",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingLeft: 20,
                paddingRight: 20,
              }}
            >
              <Type ink={picked.length > 0 ? "full" : "faint"} accessibilityLiveRegion="polite">
                {picked.length > 0 ? `${capitalize(numberWord(picked.length))} chosen` : "Tap to choose"}
              </Type>
              {picked.length > 0 ? <Word onPress={several}>More</Word> : null}
            </Glass>
            {picked.length > 0 ? (
              <Button
                title={`${MAIN_SHORT[place.main]} ${picked.length}`}
                onPress={() => {
                  doMain(picked);
                  done();
                }}
              />
            ) : null}
          </View>
        </View>
      ) : (
        <CommandLine
          command={command}
          placeholder="Find something"
          examples={[
            "The contract from Halden",
            "Unread newsletters",
            "Files from last month",
            "Open drafts",
          ]}
          initial={{ text: staged.line, focus: staged.focus === "line" }}
        />
      )}
    </View>
  );
}

function Head({ title }: { title: string }) {
  return (
    <View style={{ paddingHorizontal: MARGIN, paddingTop: 30, paddingBottom: 6 }}>
      <Type as="past" ink="faint" accessibilityRole="header">
        {title}
      </Type>
    </View>
  );
}

function Empty({ place }: { place: PlaceInfo }) {
  return (
    <Appear duration={MOTION.turn} style={{ paddingHorizontal: MARGIN, paddingTop: 48 }}>
      <Type as="page">{place.empty}</Type>
      <Type as="page" ink="faint">
        {place.hint}
      </Type>
    </Appear>
  );
}

/** What can be done to everything that was chosen, besides the crimson button. */
function SeveralLeaf({
  rows,
  place,
  acts,
  onLater,
  onRun,
  onLeft,
}: {
  rows: readonly Row[];
  place: PlaceInfo;
  acts: ReturnType<typeof useActs>;
  onLater: () => void;
  onRun: (run: () => void) => void;
  onLeft: () => void;
}) {
  const leaf = useLeaf();
  const anyUnread = rows.some((r) => r.unreadCount > 0);
  const anyPlain = rows.some((r) => !r.labelKeys.includes(SYS.starred));
  const gone = place.id === "trash" || place.id === "spam";
  return (
    <LeafBody title={capitalize(countOf(rows.length, "conversation", "conversations"))}>
      {gone ? null : <LeafLine title="Later" onPress={onLater} />}
      <LeafLine
        title={anyUnread ? "Mark as read" : "Mark as unread"}
        onPress={() => onRun(() => acts.mark(anyUnread ? "markRead" : "markUnread", rows))}
      />
      <LeafLine
        title={anyPlain ? "Star" : "Remove the stars"}
        onPress={() => onRun(() => acts.mark(anyPlain ? "star" : "unstar", rows))}
      />
      <LeafLine
        title="Labels"
        onPress={() => leaf.open(<LabelLeaf rows={rows} acts={acts} />, { label: "Labels" })}
      />
      <LeafLine
        title="Move to a folder"
        onPress={() =>
          leaf.open(<MoveLeaf rows={rows} acts={acts} onLeft={onLeft} />, { label: "Move to a folder" })
        }
      />
      {place.id === "spam" ? null : (
        <LeafLine
          title="Report as spam"
          ink="faint"
          onPress={() => onRun(() => void acts.spam(rows, true))}
        />
      )}
      {place.id === "trash" || place.main === "trash" ? null : (
        <LeafLine
          title="Move to trash"
          ink="faint"
          onPress={() => onRun(() => void acts.trash(rows, true))}
        />
      )}
    </LeafBody>
  );
}

// ───────────── drafts ─────────────

function Drafts({
  rows,
  loading,
  onDiscard,
}: {
  rows: readonly Row[];
  loading: boolean;
  onDiscard: (row: Row) => void;
}) {
  const mail = useMail();
  const page = usePageState();
  const here = useStore(kept);
  const map = useStore(adopted);
  const [busy, setBusy] = useState<string | null>(null);
  const list = draftEntries(here, rows, map);
  if (list.length === 0) return loading ? null : <Empty place={placeOfRoute({ place: "drafts" }, [])} />;
  const open = async (id: string, run: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(id);
    try {
      await run();
    } catch (e) {
      showToast({ id: "draft", text: `This draft could not be opened. ${errorText(e)}`, tone: "error" });
    }
    setBusy(null);
  };
  const openKept = (k: Kept) =>
    k.threadId
      ? router.navigate({ pathname: "/thread/[threadId]", params: { threadId: k.threadId } })
      : router.navigate({ pathname: "/compose", params: { letter: k.key } });
  const discardKept = async (k: Kept) => {
    // The letter comes back from this phone first: discarding needs all of it, for its undo.
    await letters.open(k.key, () => emptyCompose(k.key.slice(letterKey("").length), null, null));
    const restore = letters.discard(k.key);
    kept.set((l) => l.filter((x) => x.key !== k.key));
    showToast({
      id: "kept",
      text: "The letter is gone.",
      durationMs: 7500,
      actions: [
        {
          label: "Undo",
          run: () => {
            restore();
            kept.set((l) => [k, ...l.filter((x) => x.key !== k.key)]);
          },
        },
      ],
    });
  };
  const to = (all: readonly { name?: string; email: string }[]) => {
    const names = all.filter((a) => !mail.selfEmails.has(a.email.toLowerCase())).map(nameOf);
    return names.length > 0 ? `To ${listSome(names, 2)}` : "To nobody yet";
  };
  return (
    <View style={{ paddingTop: 18 }}>
      {list.map((d) =>
        d.kind === "kept" ? (
          <Entry
            key={d.id}
            id={d.id}
            name={to(d.kept.to)}
            line={d.kept.subject || d.kept.text || "No subject"}
            date={entryDate(d.at, page.now, mail.timeZone, true)}
            onOpen={() => openKept(d.kept)}
            far={{ title: "Discard", run: () => void discardKept(d.kept) }}
          />
        ) : (
          <Entry
            key={d.id}
            id={d.id}
            name={to(d.row.participants)}
            line={lineOf(d.row)}
            date={entryDate(d.at, page.now, mail.timeZone, true)}
            onOpen={() => void open(d.id, () => openDraft(d.id))}
            far={{ title: "Discard", run: () => onDiscard(d.row) }}
          />
        ),
      )}
    </View>
  );
}

// ───────────── letters that wait for their time ─────────────

function Scheduled({ accountId }: { accountId: string | null }) {
  const mail = useMail();
  const page = usePageState();
  const leaf = useLeaf();
  const sends = useQuery(api.sends.list, mail.entitled ? { states: [...SCHEDULED_STATES] } : "skip");
  const { now } = page;
  const tz = mail.timeZone;
  if (sends === undefined) return null;
  const mine = accountId
    ? sends.filter((s) => !("accountId" in s) || (s as { accountId?: string }).accountId === accountId)
    : sends;
  const to = new Map(mine.map((s) => [s._id as string, s.preview.to]));
  const rows = scheduledRows(mine, (at) => onPhrase(at, now, tz)).map((r) => {
    const all = to.get(r.id) ?? [];
    // One person by their name, several by their first names: the subject needs its room.
    return { ...r, name: all.length === 1 ? nameOf(all[0]) : listSome(all.map(firstNameOf), 1) || r.to };
  });
  if (rows.length === 0) return <Empty place={placeOfRoute({ place: "scheduled" }, [])} />;
  let head = "";
  return (
    <View>
      {rows.map((r) => {
        const title = r.tone === "error" ? "Not sent" : headOf(r.sendAt, now, tz);
        const first = title !== head;
        head = title;
        return (
          <View key={r.id}>
            {first ? <Head title={title} /> : null}
            <Entry
              id={r.id}
              name={r.name}
              line={r.subject}
              date={entryDate(r.sendAt, now, tz)}
              fresh
              onOpen={() => leaf.open(<ScheduledLeaf row={r} />, { label: r.subject })}
              {...(r.tone === "error" && { note: r.status })}
            />
          </View>
        );
      })}
    </View>
  );
}

function ScheduledLeaf({ row }: { row: ScheduledRow }) {
  const mail = useMail();
  const page = usePageState();
  const leaf = useLeaf();
  const cancel = useMutation(api.sends.cancel);
  const reschedule = useMutation(api.sends.reschedule);
  const resolve = useMutation(api.sends.resolveUnknown);
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof scheduledCopy>>>(null);
  useEffect(() => {
    void scheduledCopy(row.clientSendId).then(setCopy);
  }, [row.clientSendId]);
  const say = (text: string, tone?: "error", action?: { label: string; run: () => void }) =>
    showToast({
      id: `sched:${row.clientSendId}`,
      text,
      ...(tone ? { tone } : {}),
      ...(action ? { actions: [action] } : {}),
    });
  const run = (job: () => Promise<unknown>) => {
    leaf.close();
    void job().catch((e) => say(errorText(e), "error"));
  };
  /** Takes it out of the queue; the words are a draft again. */
  const stop = async (): Promise<boolean> => {
    const r = await cancel({ clientSendId: row.clientSendId });
    if (r.result === "too_late") {
      say("It has left already. You will find it in Sent.", "error");
      return false;
    }
    return true;
  };
  const write = async () => {
    if (!(await stop())) return;
    void dropScheduled(row.clientSendId);
    if (!copy) return;
    const key = letterKey(copy.clientDraftId);
    await letters.open(key, () => {
      replies.load(key, { text: copy.text, author: "you" });
      return copy;
    });
    letters.change(key, (s) => ({ ...s }));
    router.navigate({ pathname: "/compose", params: { letter: key } });
  };
  const has = (id: ScheduledRow["actions"][number]["id"]) => row.actions.some((a) => a.id === id);
  return (
    <LeafBody title={row.subject}>
      <Type as="note" ink="faint" style={{ marginTop: -8, marginBottom: 10 }}>
        {row.tone === "error" || row.actions.length === 0
          ? `To ${row.to}. ${row.status}`
          : `To ${row.to}. It leaves ${leaves(row.sendAt, page.now, mail.timeZone)}.`}
      </Type>
      {copy?.text ? (
        <Type ink="soft" numberOfLines={8} style={{ marginBottom: 10 }}>
          {copy.text}
        </Type>
      ) : null}
      {has("reschedule") ? (
        <>
          <LeafLine
            title="Choose another time"
            onPress={() =>
              leaf.open(
                <TimeLeaf
                  purpose="send"
                  note={row.subject}
                  initial={row.sendAt}
                  onPick={(at) =>
                    void reschedule({ clientSendId: row.clientSendId, sendAt: at }).then(
                      () => say(`It leaves ${leaves(at, Date.now(), mail.timeZone)}.`),
                      (e) => say(errorText(e), "error"),
                    )
                  }
                />,
                { label: "Another time" },
              )
            }
          />
          {copy ? <LeafLine title="Change the letter" onPress={() => run(write)} /> : null}
          <LeafLine
            title="Do not send it"
            note={copy ? null : "The words stay in your Drafts folder."}
            ink="faint"
            onPress={() =>
              run(async () => {
                if (!(await stop())) return;
                if (copy) {
                  const key = letterKey(copy.clientDraftId);
                  await letters.open(key, () => {
                    replies.load(key, { text: copy.text, author: "you" });
                    return copy;
                  });
                  letters.change(key, (s) => ({ ...s }));
                  await letters.flush(key);
                  void dropScheduled(row.clientSendId);
                }
                say("It stays here. The letter is in Drafts.", undefined, {
                  label: "Open Drafts",
                  run: () => router.setParams({ place: "drafts" }),
                });
              })
            }
          />
        </>
      ) : null}
      {has("was_sent") ? (
        <>
          <LeafLine
            title="It was sent"
            onPress={() =>
              run(async () => {
                await resolve({ clientSendId: row.clientSendId, resolution: "was_sent" });
                say("Noted as sent.");
              })
            }
          />
          <LeafLine
            title="It was not sent"
            onPress={() =>
              run(async () => {
                await resolve({ clientSendId: row.clientSendId, resolution: "discard" });
                say("Kept as a draft.");
              })
            }
          />
        </>
      ) : null}
    </LeafBody>
  );
}

// ───────────── reminders, under what was put off ─────────────

function Reminders({ onOpen, accountId }: { onOpen: (id: string) => void; accountId: string | null }) {
  const mail = useMail();
  const page = usePageState();
  const cancel = useMutation(api.mail.cancelReminder);
  const setReminder = useMutation(api.mail.setReminder);
  const timers = useQuery(api.mail.listTimers, mail.entitled ? { kind: "reminder" } : "skip");
  const [far, setFar] = useState<Readonly<Record<string, Row>>>({});
  const { rowOf } = page;
  useEffect(() => {
    for (const t of timers ?? []) {
      const id = t.threadId as string;
      if (rowOf(id) || far[id]) continue;
      void convex
        ?.query(api.mail.getThread, { threadId: t.threadId })
        .then((r) => r && setFar((f) => ({ ...f, [id]: r.thread as unknown as Row })))
        .catch(() => {});
    }
  }, [timers, rowOf, far]);
  const rows = (timers ?? [])
    .map((t) => ({ t, row: rowOf(t.threadId as string) ?? far[t.threadId as string] }))
    .filter(
      (x): x is { t: (typeof x)["t"]; row: Row } => !!x.row && (!accountId || x.row.accountId === accountId),
    );
  if (rows.length === 0) return null;
  return (
    <View>
      <Head title="You will be reminded" />
      {rows.map(({ t, row }) => (
        <Entry
          key={t._id}
          id={t._id}
          name={nameOf(personOf(row, mail.selfEmails))}
          line={t.note || lineOf(row)}
          date={entryDate(t.fireAt, page.now, mail.timeZone, true)}
          onOpen={() => onOpen(row._id)}
          far={{
            title: "Forget it",
            run: () =>
              void cancel({ timerId: t._id })
                .then(() =>
                  showToast({
                    id: "remind",
                    text: "No reminder.",
                    actions: [
                      {
                        label: "Undo",
                        run: () =>
                          void setReminder({
                            threadId: t.threadId,
                            at: t.fireAt,
                            condition: t.condition ?? "if_no_reply",
                            ...(t.note ? { note: t.note } : {}),
                          }).catch(() => {}),
                      },
                    ],
                  }),
                )
                .catch((e) => showToast({ id: "remind", text: errorText(e), tone: "error" })),
          }}
        />
      ))}
    </View>
  );
}
