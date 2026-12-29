// All mail: one place at a time as a list, its name large at the top, the search where the thumb is. The name opens
// the other places. Holding a row picks several.
import { api, type Id } from "@akatsuki/convex";
import { useStore } from "@akatsuki/pilot/react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type FlatList, Platform, Pressable, View } from "react-native";
import Animated, { FadeOut, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { useShortcuts } from "../../src/state/keyboard";
import { useMail } from "../../src/state/mail";
import { SCHEDULED_STATES, type ScheduledSendLike } from "../../src/vm/scheduled";
import {
  addSelected,
  EMPTY_SELECTION,
  extendSelection,
  isSelecting,
  pruneSelection,
  selectAll,
  toggleSelected,
} from "../../src/vm/selection";
import { GoButton, Row, TextAction } from "../kit/Button";
import { Fade } from "../kit/Fade";
import { Glyph } from "../kit/Glyph";
import { FloatingLine } from "../kit/Line";
import { GlassButton, Menu } from "../kit/Menu";
import { SwipeRow } from "../kit/SwipeRow";
import { TimeSheet } from "../kit/TimeSheet";
import { TopBar } from "../kit/TopBar";
import { Txt } from "../kit/Txt";
import {
  type DraftRow,
  dayOf,
  draftRows,
  inDays,
  isArchived,
  type ListItem,
  type MailLike,
  momentOf,
  placeOf,
  type RowWords,
  rowWords,
  whoOf,
} from "../logic/mail";
import { suggestions } from "../logic/search";
import { accountName, askSentence, callName } from "../logic/words";
import { DayHead, MailRow, Waiting } from "../mail/MailRow";
import { PickBar } from "../mail/PickBar";
import { PlacesSheet } from "../mail/PlacesSheet";
import { ScheduledSheet, sendTrouble, sendWho } from "../mail/Scheduled";
import { DOCK, type DockHandle, SearchDock } from "../mail/SearchDock";
import { SearchHead } from "../mail/SearchHead";
import { useSearch } from "../mail/useSearch";
import { placesMenu } from "../stage/Card";
import { complain, say, useFocusActions } from "../state/actions";
import { useOnline } from "../state/conversation";
import { deleteDraft, leaving, localDrafts, openDraft } from "../state/drafts";
import { useRun } from "../state/run";
import { useShown } from "../state/show";
import { kept, letters, loadKept } from "../state/stores";
import { MOTION, RADIUS, SPACE, useFocus } from "../theme";

type Item =
  | ListItem<MailLike>
  | { kind: "draft"; key: string; row: DraftRow }
  | { kind: "send"; key: string; send: ScheduledSendLike }
  | { kind: "reminder"; key: string; timer: { _id: string; threadId: string; fireAt: number } }
  | { kind: "found"; key: string; threadId: string };

const PAGE = 40;

export function MailScreen() {
  const params = useLocalSearchParams<{ place?: string; account?: string; q?: string }>();
  const { c } = useFocus();
  const mail = useMail();
  const insets = useSafeAreaInsets();
  const act = useFocusActions();
  const online = useOnline();
  const reduced = useReducedMotion();
  const labels = mail.labelsReady ? mail.labels : undefined;
  const place = placeOf(params.place, labels);
  const placeKey = place.id === "label" ? place.labelKey : place.id;
  // A mailbox that was removed meanwhile has no places any more.
  const account = params.account && mail.accountById.has(params.account) ? params.account : null;
  const search = useSearch(params.q ?? "", account);
  const dock = useRef<DockHandle>(null);
  const list = useRef<FlatList<Item>>(null);
  const [typing, setTyping] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [sheet, setSheet] = useState<"places" | "menu" | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [picked, setPicked] = useState(EMPTY_SELECTION);
  const [picking, setPicking] = useState(false);
  const [later, setLater] = useState<{ row: MailLike; who: string } | null>(null);
  const [send, setSend] = useState<ScheduledSendLike | null>(null);
  const [cursor, setCursor] = useState(-1);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => void loadKept(), []);

  const searching = search.active;
  const isDrafts = !searching && place.id === "drafts";
  const isSends = !searching && place.id === "scheduled";
  const isLater = !searching && place.id === "snoozed";

  // ───────────── what is in the place ─────────────
  const view = useMemo(
    () => ({
      labelKey: place.labelKey,
      ...(account && { accountId: account as Id<"mailAccounts"> }),
      ...(unreadOnly && { unreadOnly: true }),
    }),
    [place.labelKey, account, unreadOnly],
  );
  const threads = usePaginatedQuery(
    api.mail.listThreads,
    mail.entitled && !searching && !isSends ? { view } : "skip",
    { initialNumItems: PAGE },
  );
  const metas = usePaginatedQuery(api.drafts.list, mail.entitled && isDrafts ? {} : "skip", {
    initialNumItems: 50,
  });
  const sends = useQuery(
    api.sends.list,
    mail.entitled && isSends ? { states: [...SCHEDULED_STATES] } : "skip",
  );
  const reminders = useQuery(api.mail.listTimers, mail.entitled && isLater ? { kind: "reminder" } : "skip");
  const keptHere = useStore(kept);
  const open = useStore(letters.store);
  const gone = useStore(leaving);

  const rows = useMemo((): MailLike[] => {
    if (searching) return search.results.results as MailLike[];
    if (isDrafts || isSends) return [];
    const all = threads.results as MailLike[];
    return place.id === "archive" ? all.filter(isArchived) : all;
  }, [searching, isDrafts, isSends, search.results.results, threads.results, place.id]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` changes what localDrafts reads
  const drafts = useMemo(
    () =>
      isDrafts
        ? draftRows(
            localDrafts(keptHere),
            metas.results,
            threads.results as MailLike[],
            mail.selfEmails,
          ).filter((d) => !gone.has(d._id) && (!account || d.accountId === account))
        : [],
    [isDrafts, keptHere, metas.results, threads.results, mail.selfEmails, gone, account, open],
  );

  const items = useMemo((): Item[] => {
    const tz = mail.timeZone;
    if (isDrafts)
      return drafts.flatMap((row, i): Item[] => {
        const { title } = dayOf(row.at, now, tz);
        const before = i > 0 ? dayOf(drafts[i - 1]!.at, now, tz).title : null;
        return [
          ...(title === before ? [] : [{ kind: "day" as const, key: `day:${title}:${i}`, title }]),
          { kind: "draft", key: row._id, row },
        ];
      });
    if (isSends) {
      const mine = (sends ?? []).filter((s) => s.kind === "later" || s.state !== "scheduled");
      const trouble = mine.filter((s) => s.state === "failed" || s.state === "unknown");
      const rest = mine
        .filter((s) => !trouble.includes(s) && s.state !== "cancelled" && s.state !== "sent")
        .sort((a, b) => a.sendAt - b.sendAt);
      const out: Item[] = trouble.length ? [{ kind: "day", key: "trouble", title: "Needs a look" }] : [];
      for (const s of trouble) out.push({ kind: "send", key: s._id, send: s });
      let last = "";
      for (const s of rest) {
        const { title } = dayOf(s.sendAt, now, tz);
        if (title !== last) out.push({ kind: "day", key: `day:${title}`, title });
        last = title;
        out.push({ kind: "send", key: s._id, send: s });
      }
      return out;
    }
    const out: Item[] = inDays(rows, (r) => (searching ? r.lastMessageAt : momentOf(r, place.id)), now, tz);
    if (isLater && !unreadOnly && reminders?.length) {
      out.push({ kind: "day", key: "reminders", title: "Reminders" });
      for (const timer of [...reminders].sort((a, b) => a.fireAt - b.fireAt))
        if (!account || timer.accountId === account) out.push({ kind: "reminder", key: timer._id, timer });
    }
    if (searching && search.more.ids.length) {
      out.push({ kind: "day", key: "found", title: "At your provider" });
      for (const threadId of search.more.ids) out.push({ kind: "found", key: `found:${threadId}`, threadId });
    }
    return out;
  }, [
    isDrafts,
    isSends,
    isLater,
    drafts,
    sends,
    reminders,
    rows,
    searching,
    search.more.ids,
    place.id,
    now,
    mail.timeZone,
    unreadOnly,
    account,
  ]);

  const status = searching ? search.results.status : isSends ? null : threads.status;
  const reading = search.reading.state === "busy";
  const loading = searching
    ? reading || status === "LoadingFirstPage"
    : isSends
      ? sends === undefined
      : status === "LoadingFirstPage";
  const loadMore = useCallback(() => {
    if (searching) {
      if (search.results.status === "CanLoadMore") search.results.loadMore(PAGE);
    } else if (threads.status === "CanLoadMore") threads.loadMore(PAGE);
  }, [searching, search.results, threads]);
  // The archive is what is left of all mail: a page of it can hold very little.
  useEffect(() => {
    if (!searching && place.id === "archive" && rows.length < 15 && threads.status === "CanLoadMore")
      threads.loadMore(PAGE);
  }, [searching, place.id, rows.length, threads]);

  // ───────────── going somewhere ─────────────
  const go = useCallback((next: string, nextAccount: string | null) => {
    haptics.tick();
    setPicked(EMPTY_SELECTION);
    setPicking(false);
    setUnreadOnly(false);
    setCursor(-1);
    router.setParams({ place: next, account: nextAccount ?? "", q: "" });
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, []);
  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const endSearch = () => {
    if (search.active) search.clear();
    else setTyping(false);
    dock.current?.blur();
  };

  // ───────────── picking several ─────────────
  const order = useMemo(
    () => (isDrafts ? drafts.map((d) => d._id) : rows.map((r) => r._id)),
    [isDrafts, drafts, rows],
  );
  // Whatever left the list is no longer picked.
  const live = useMemo(() => pruneSelection(picked, order), [picked, order]);
  const pickedRows = useMemo(() => rows.filter((r) => live.ids.has(r._id)), [rows, live]);
  const pickable = !isSends && order.length > 0;
  const stopPicking = useCallback(() => {
    setPicked(EMPTY_SELECTION);
    setPicking(false);
  }, []);
  const pick = useCallback((id: string) => {
    haptics.tick();
    setPicking(true);
    setPicked((s) => toggleSelected(s, id));
  }, []);
  const begin = useCallback((id: string) => {
    haptics.impact();
    setPicking(true);
    setPicked((s) => addSelected(s, id));
  }, []);
  // Going to another place or a new search ends it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what ends it
  useEffect(stopPicking, [search.query, placeKey, account, stopPicking]);

  // ───────────── the rows ─────────────
  const whoIs = useCallback(
    (row: MailLike) => {
      const other =
        row.lastFrom && !mail.selfEmails.has(row.lastFrom.email.toLowerCase()) ? row.lastFrom : null;
      return other ? callName(other) : whoOf(row, mail.selfEmails, "inbox");
    },
    [mail.selfEmails],
  );
  const rightOf = (row: MailLike) => {
    const has = (k: string) => row.labelKeys.includes(k);
    if (place.id === "snoozed" && !searching)
      return { label: "Bring back", onSwipe: () => void act.bringBack([row], "snoozed") };
    if (has("sys:trash")) return { label: "Put back", onSwipe: () => void act.bringBack([row], "trash") };
    if (has("sys:spam")) return { label: "Not spam", onSwipe: () => void act.bringBack([row], "spam") };
    if (has("sys:inbox")) return { label: "Done", onSwipe: () => void act.done(row, whoIs(row)) };
    if (has("sys:sent") && row.labelKeys.length === 1) return undefined;
    return { label: "To the inbox", onSwipe: () => void act.bringBack([row], "archive") };
  };
  const leftOf = (row: MailLike) =>
    row.labelKeys.includes("sys:trash") || row.labelKeys.includes("sys:spam")
      ? undefined
      : { label: "Later", returns: true, onSwipe: () => setLater({ row, who: whoIs(row) }) };

  // The inbox says what each person waits for, in the same words as the stage.
  const { run } = useRun();
  const asks = useMemo(
    () =>
      new Map(
        (place.id === "inbox" && !searching ? (run?.decisions ?? []) : []).flatMap((d) =>
          d.ask ? [[d.threadId, askSentence(d.ask, d.deadline?.due, now, mail.timeZone)]] : [],
        ),
      ),
    [run, place.id, searching, now, mail.timeZone],
  );
  const day = items.length > 0 && items[0]!.kind === "day" ? items[0]!.key : null;
  const renderItem = ({ item }: { item: Item }): ReactElement | null => {
    if (item.kind === "day") return <DayHead title={item.title} first={item.key === day} />;
    if (item.kind === "send")
      return (
        <MailRow
          testID={`send-${item.send.clientSendId}`}
          words={sendWords(item.send, now, mail.timeZone)}
          picking={false}
          picked={false}
          current={false}
          onPress={() => setSend(item.send)}
        />
      );
    if (item.kind === "reminder") return <Reminder timer={item.timer} now={now} />;
    if (item.kind === "found") return <Found threadId={item.threadId} now={now} />;
    if (item.kind === "draft") {
      const d = item.row;
      const remove = () =>
        deleteDraft(d, (id, accountId) => void act.trash({ _id: id, accountId, labelKeys: [] }));
      const row = (
        <MailRow
          testID={`draft-${d._id}`}
          words={draftWords(d, now, mail.timeZone)}
          picking={picking}
          picked={live.ids.has(d._id)}
          current={order[cursor] === d._id}
          onPress={() => (picking ? pick(d._id) : void openDraft(d))}
          onLongPress={() => begin(d._id)}
          actions={[{ name: "left", label: "Delete" }]}
          onAction={remove}
        />
      );
      return picking ? row : <SwipeRow left={{ label: "Delete", onSwipe: remove }}>{row}</SwipeRow>;
    }
    const { row } = item;
    const right = rightOf(row);
    const left = leftOf(row);
    const content = (
      <MailRow
        testID={`row-${row._id}`}
        words={rowWords(row, {
          now,
          tz: mail.timeZone,
          mine: mail.selfEmails,
          place: searching ? "all" : place.id,
          asks,
        })}
        picking={picking}
        picked={live.ids.has(row._id)}
        current={order[cursor] === row._id}
        onPress={() => (picking ? pick(row._id) : act.openThread(row._id))}
        onLongPress={() => begin(row._id)}
        actions={[
          ...(right ? [{ name: "right", label: right.label }] : []),
          ...(left ? [{ name: "left", label: left.label }] : []),
        ]}
        onAction={(name) => (name === "right" ? right : left)?.onSwipe()}
      />
    );
    if (picking) return content;
    return (
      <SwipeRow right={right} left={left}>
        {content}
      </SwipeRow>
    );
  };

  // ───────────── a hardware keyboard ─────────────
  const at = () => rows.find((r) => r._id === order[cursor]);
  const step = (by: 1 | -1) => () => {
    if (!order.length) return;
    const next = Math.min(order.length - 1, Math.max(0, cursor + by));
    setCursor(next);
    const index = items.findIndex((i) => i.key === order[next]);
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.4, animated: !reduced });
  };
  /** Does it to everything that is picked, or to the row the keyboard is on. */
  const each = (many: (r: readonly MailLike[]) => void) => () => {
    const on = pickedRows.length ? pickedRows : [at()].filter((r) => r !== undefined);
    if (!on.length) return;
    many(on);
    stopPicking();
  };
  useShortcuts("list", {
    "nav.next": step(1),
    "nav.prev": step(-1),
    "nav.open": () => {
      const draft = drafts[cursor];
      if (isDrafts) return void (draft && openDraft(draft));
      const row = at();
      if (row) act.openThread(row._id);
    },
    "nav.back": () => {
      if (sheet) setSheet(null);
      else if (picking) stopPicking();
      else if (searching || typing) endSearch();
      else back();
    },
    "search.open": () => dock.current?.focus(),
    "select.toggle": () => order[cursor] && pick(order[cursor]!),
    "select.all": () => {
      setPicking(true);
      setPicked((s) => selectAll(s, order));
    },
    "select.extendDown": () => extend(1),
    "select.extendUp": () => extend(-1),
    "thread.archive": each((r) => void act.doneMany(r)),
    "thread.trash": each((r) => void act.trashMany(r)),
    "thread.spam": each((r) => void act.spamMany(r)),
    "thread.moveToInbox": each((r) => void act.bringBack(r, "archive")),
    "thread.toggleRead": each(
      (r) => void act.markMany(r, r.some((t) => t.unreadCount > 0) ? "markRead" : "markUnread"),
    ),
    "thread.star": each(
      (r) => void act.markMany(r, r.every((t) => t.labelKeys.includes("sys:starred")) ? "unstar" : "star"),
    ),
    "thread.snooze": () => {
      const row = at();
      if (row) setLater({ row, who: whoIs(row) });
    },
  });
  const extend = (by: 1 | -1) => {
    const next = extendSelection(live, order, cursor, by);
    setPicking(true);
    setPicked(next.selection);
    setCursor(next.cursor);
  };

  // ───────────── demo links ─────────────
  useShown("places", !loading, () => setSheet("places"));
  useShown("menu", !loading, () => setSheet("menu"));
  useShown("pick", order.length > 2, () => {
    setPicking(true);
    setPicked(order.slice(0, 3).reduce(addSelected, EMPTY_SELECTION));
  });
  useShown("search", !loading, () => dock.current?.focus());
  useShown("ask", search.canRead && searching, () => void search.submit());
  useShown("send", isSends && !!sends?.length, () =>
    setSend(items.flatMap((i) => (i.kind === "send" ? [i.send] : []))[0]!),
  );

  // ───────────── the page ─────────────
  const bottom = Math.max(insets.bottom, 16) + DOCK + 24;
  const suggest = typing && !searching;
  const unread = !searching && place.id === "inbox" && !unreadOnly;
  const heading = picking ? (live.ids.size === 0 ? "Select some" : `${live.ids.size} selected`) : place.title;
  const whose = account ? accountName(mail.accountById.get(account)) : null;
  const under = picking
    ? null
    : [whose && `Only ${whose}`, unreadOnly && "Only unread"].filter(Boolean).join(", ");
  const head = searching ? (
    <SearchHead search={search} />
  ) : suggest ? (
    <Suggest
      search={search}
      rows={threads.results as MailLike[]}
      account={account}
      onPick={() => dock.current?.blur()}
    />
  ) : (
    <View style={{ paddingHorizontal: SPACE.edge, paddingBottom: 8 }}>
      <Pressable
        testID="places"
        accessibilityRole="header"
        accessibilityLabel={picking ? heading : `${heading}. Shows the other places`}
        disabled={picking}
        onPress={() => setSheet("places")}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          alignSelf: "flex-start",
          maxWidth: "100%",
          opacity: pressed ? 0.5 : 1,
        })}
      >
        <Txt size="title" medium numberOfLines={2} style={{ flexShrink: 1 }}>
          {heading}
        </Txt>
        {picking ? null : (
          <View style={{ marginTop: 6 }}>
            <Glyph name="down" size={17} color={c.faint} strong />
          </View>
        )}
      </Pressable>
      {!online && !picking && items.length > 0 ? (
        <Txt
          testID="offline"
          tone="soft"
          accessibilityLiveRegion="polite"
          style={{ maxWidth: 320, marginTop: 6 }}
        >
          No connection. This is what your phone kept.
        </Txt>
      ) : null}
      {under ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <Txt tone="soft">{under}</Txt>
          <TextAction
            label="Show all"
            tone="ink"
            onPress={() => {
              setUnreadOnly(false);
              if (account) go(place.id === "label" ? "inbox" : placeKey, null);
            }}
          />
        </View>
      ) : null}
    </View>
  );

  const empty = loading ? (
    <Waiting />
  ) : (
    <View style={{ paddingHorizontal: SPACE.edge, paddingTop: 16 }}>
      <Txt testID="empty" size="body" tone="soft" style={{ maxWidth: 320 }}>
        {!online && !searching
          ? "There is no connection, and this place was not kept on this device."
          : searching
            ? search.problems.length
              ? ""
              : "Nothing matches all of this. Take one part out, or say it differently."
            : unreadOnly
              ? "Everything here is read."
              : place.empty}
      </Txt>
    </View>
  );
  const foot =
    searching && !loading && search.lookFurther && !search.problems.length ? (
      <View style={{ paddingHorizontal: SPACE.edge, paddingTop: 16 }}>
        {search.more.state === "done" ? (
          <Txt tone="faint">{search.more.ids.length ? "" : "Your provider has nothing more either."}</Txt>
        ) : (
          <TextAction
            testID="further"
            label={
              search.more.state === "busy" ? "Searching at your provider" : "Search all mail at your provider"
            }
            tone="ink"
            disabled={search.more.state === "busy"}
            onPress={() => void search.lookFurther?.()}
            style={{ alignSelf: "flex-start" }}
          />
        )}
        {search.more.text ? <Txt tone="alert">{search.more.text}</Txt> : null}
      </View>
    ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <Animated.FlatList
        ref={list as never}
        testID="list"
        data={suggest ? [] : items}
        keyExtractor={(i: Item) => i.key}
        renderItem={renderItem}
        extraData={[picking, live, cursor, now, asks]}
        ListHeaderComponent={head}
        ListEmptyComponent={suggest ? undefined : empty}
        ListFooterComponent={foot ?? undefined}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onScrollToIndexFailed={() => {}}
        itemLayoutAnimation={
          reduced || Platform.OS === "web" ? undefined : LinearTransition.duration(MOTION.base)
        }
        contentContainerStyle={{ paddingTop: insets.top + 68, paddingBottom: bottom, flexGrow: 1 }}
        scrollIndicatorInsets={{ top: 52, bottom: DOCK }}
        initialNumToRender={14}
        windowSize={9}
      />
      <Fade edge="top" />
      <Fade edge="bottom" />
      <TopBar
        left={
          picking ? (
            <TextAction
              testID="pick-all"
              label={live.ids.size === order.length && order.length > 0 ? "Select none" : "Select all"}
              tone="ink"
              onPress={() => setPicked((s) => selectAll(s, order))}
            />
          ) : (
            <View style={{ marginLeft: -8 }}>
              <GlassButton testID="back" icon="back" label="Back" onPress={back} />
            </View>
          )
        }
        right={
          picking ? (
            <GlassButton testID="pick-stop" icon="close" label="Stop selecting" onPress={stopPicking} />
          ) : (
            <GlassButton testID="menu" icon="more" label="Menu" onPress={() => setSheet("menu")} />
          )
        }
      />
      {picking ? null : (
        <SearchDock
          ref={dock}
          search={search}
          open={typing}
          onFocus={() => {
            setTyping(true);
            list.current?.scrollToOffset({ offset: 0, animated: false });
          }}
          onBlur={() => setTimeout(() => setTyping(false), 120)}
          onClose={endSearch}
        />
      )}
      {picking && !isDrafts && isSelecting(live) ? (
        <PickBar rows={pickedRows} place={searching ? "all" : place.id} onDone={stopPicking} />
      ) : null}
      {picking && isDrafts && isSelecting(live) ? (
        <Animated.View
          exiting={FadeOut.duration(MOTION.quick)}
          style={{
            position: "absolute",
            right: SPACE.inset,
            bottom: Math.max(insets.bottom - 8, SPACE.inset),
            padding: 8,
            borderRadius: RADIUS.paper,
            zIndex: 13,
          }}
        >
          <GoButton
            testID="pick-main"
            label={`Delete ${live.ids.size}`}
            spoken={`Delete ${live.ids.size} drafts`}
            onPress={() => {
              const chosen = drafts.filter((d) => live.ids.has(d._id));
              stopPicking();
              deleteDraft(chosen, (id, accountId) => void act.trash({ _id: id, accountId, labelKeys: [] }));
            }}
          />
        </Animated.View>
      ) : null}
      <FloatingLine bottom={DOCK + 12} />
      <PlacesSheet
        open={sheet === "places"}
        onClose={() => setSheet(null)}
        place={placeKey}
        accountId={account}
        onPick={go}
      />
      <Menu
        open={sheet === "menu"}
        onClose={() => setSheet(null)}
        groups={[
          [
            ...(pickable
              ? [
                  {
                    id: "pick",
                    label: "Select several",
                    icon: "select" as const,
                    onPress: () => setPicking(true),
                  },
                ]
              : []),
            ...(unread || unreadOnly || (!isSends && !isDrafts && !searching)
              ? [
                  {
                    id: "unread",
                    label: unreadOnly ? "Show read mail too" : "Only unread",
                    icon: "unread" as const,
                    onPress: () => setUnreadOnly((u) => !u),
                  },
                ]
              : []),
          ],
          placesMenu().filter((i) => i.id !== "mail"),
        ]}
      />
      <TimeSheet
        use={later ? "later" : null}
        who={later?.who ?? ""}
        onClose={() => setLater(null)}
        onPick={(when) => {
          if (later) act.later(later.row, later.who, when);
          setLater(null);
        }}
      />
      <ScheduledSheet send={send} onClose={() => setSend(null)} />
    </View>
  );
}

// ───────────── the other rows ─────────────

const plainWords = { unread: true, starred: false, file: false };

function sendWords(s: ScheduledSendLike, now: number, tz: string): RowWords {
  const { title, time } = dayOf(s.sendAt, now, tz);
  const trouble = sendTrouble(s);
  const who = sendWho(s);
  const subject = s.preview.subject.trim() || "No subject";
  return {
    ...plainWords,
    who,
    subject,
    text: "",
    time: trouble ?? time,
    spoken: `${who}. ${subject}. ${trouble ?? `Goes out ${title}, ${time}`}`,
  };
}

function draftWords(d: DraftRow, now: number, tz: string): RowWords {
  const { title, time } = dayOf(d.at, now, tz);
  return {
    ...plainWords,
    who: d.who,
    subject: d.subject,
    text: d.text,
    time,
    spoken: `Draft. ${d.who}. ${d.subject}. ${title}, ${time}`,
  };
}

/** A conversation that comes back by itself, or only if nobody answers. */
function Reminder({ timer, now }: { timer: { _id: string; threadId: string; fireAt: number }; now: number }) {
  const mail = useMail();
  const act = useFocusActions();
  const cancel = useMutation(api.mail.cancelReminder);
  const remind = useMutation(api.mail.setReminder);
  const data = useQuery(api.mail.getThread, { threadId: timer.threadId as Id<"threads"> });
  if (!data) return <View style={{ height: 66 }} />;
  const found = data.timers.find((t) => t._id === timer._id);
  const { title } = dayOf(timer.fireAt, now, mail.timeZone);
  const words = rowWords(data.thread as MailLike, {
    now,
    tz: mail.timeZone,
    mine: mail.selfEmails,
    place: "all",
  });
  const short = title.replace(/^\w+day (?=\d)/, "");
  const stop = () => {
    cancel({ timerId: timer._id as Id<"timers"> })
      .then(() =>
        say("No reminder", () => {
          remind({
            threadId: timer.threadId as Id<"threads">,
            at: timer.fireAt,
            condition: found?.condition ?? "if_no_reply",
            ...(found?.note && { note: found.note }),
          }).catch((e) => complain("remind", errorText(e)));
        }),
      )
      .catch((e) => complain("remind", errorText(e)));
  };
  return (
    <SwipeRow left={{ label: "No reminder", onSwipe: stop }}>
      <MailRow
        testID={`reminder-${timer.threadId}`}
        words={{ ...words, time: short, spoken: `${words.who}. ${words.subject}. Reminder ${title}` }}
        picking={false}
        picked={false}
        current={false}
        onPress={() => act.openThread(timer.threadId)}
        actions={[{ name: "left", label: "No reminder" }]}
        onAction={stop}
      />
    </SwipeRow>
  );
}

/** Found at the provider, outside of what Akatsuki keeps. */
function Found({ threadId, now }: { threadId: string; now: number }) {
  const mail = useMail();
  const act = useFocusActions();
  const data = useQuery(api.mail.getThread, { threadId: threadId as Id<"threads"> });
  if (!data) return null;
  return (
    <MailRow
      testID={`row-${threadId}`}
      words={rowWords(data.thread as MailLike, {
        now,
        tz: mail.timeZone,
        mine: mail.selfEmails,
        place: "all",
      })}
      picking={false}
      picked={false}
      current={false}
      onPress={() => act.openThread(threadId)}
    />
  );
}

/** Before anything is typed: a few searches made from this person's own mail. */
function Suggest({
  search,
  rows,
  account,
  onPick,
}: {
  search: ReturnType<typeof useSearch>;
  rows: readonly MailLike[];
  account: string | null;
  onPick: () => void;
}) {
  const mail = useMail();
  const list = useMemo(() => {
    const people = new Map<string, { name: string; email: string }>();
    for (const r of rows) {
      const p = r.lastFrom;
      if (p?.name && !r.isBulk && !mail.selfEmails.has(p.email.toLowerCase()) && !people.has(p.email))
        people.set(p.email, { name: callName(p), email: p.email });
    }
    const labels = mail.labels
      .filter(
        (l) =>
          l.labelKey.startsWith("l:") && !l.exclusive && !l.hidden && (!account || l.accountId === account),
      )
      .map((l) => l.name);
    return suggestions([...people.values()], labels).slice(0, 4);
  }, [rows, mail.labels, mail.selfEmails, account]);
  return (
    <View>
      <Txt size="title" medium accessibilityRole="header" style={{ paddingHorizontal: SPACE.edge }}>
        Search
      </Txt>
      <Txt
        size="body"
        tone="soft"
        style={{ paddingHorizontal: SPACE.edge, marginTop: 10, marginBottom: 12, maxWidth: 340 }}
      >
        {search.canRead
          ? "Say it as you would to a person, like “the contract from last week”."
          : "By name, by word, or like this."}
      </Txt>
      {list.map((s, i) => (
        <Row
          key={s.query}
          testID={`suggest-${i}`}
          title={s.title}
          last={i === list.length - 1}
          onPress={() => {
            search.type(s.query);
            onPick();
          }}
        />
      ))}
    </View>
  );
}
