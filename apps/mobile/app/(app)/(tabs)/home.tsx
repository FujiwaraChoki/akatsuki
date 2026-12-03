// Home (D-140): the first screen after sign-in. The greeting (the screen's one serif) with the dawn dot and the
// mono date; the AI brief with its names linking to the items, and a quiet provenance line, or with AI off the
// local count sentence; then "Waiting on you", "Important" and "Back today" from `mail.home`, each item with its
// why line and the brief's "what" line (the snippet without a brief). Reply opens an inline reply that can move
// to the full composer; Done archives; Tomorrow snoozes to tomorrow morning. Handled items fold into "Handled N"
// with Undo; "Also today" counts the rest. Layout per the approved mockup "B · Briefing v3" in phone mode.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { useQuery } from "convex/react";
import { Redirect, router } from "expo-router";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { EgressLine } from "../../../src/components/Egress";
import { EmptyState } from "../../../src/components/EmptyState";
import { Header, HeaderButton } from "../../../src/components/Header";
import { type HomeAction, HomeItem } from "../../../src/components/HomeItem";
import { Icon } from "../../../src/components/Icon";
import { SenderAvatar } from "../../../src/components/SenderAvatar";
import { openThread } from "../../../src/components/ThreadList";
import { Button, Screen, Spinner, Txt } from "../../../src/components/ui";
import { useAvatars } from "../../../src/lib/avatars";
import { worker } from "../../../src/lib/clients";
import { kvGet, kvSet } from "../../../src/lib/db";
import { errorText } from "../../../src/lib/errors";
import * as haptics from "../../../src/lib/haptics";
import { useHomeBrief } from "../../../src/lib/homeBrief";
import { openReplyInComposer, sendQuickReply } from "../../../src/lib/quickReply";
import { useThreadActions } from "../../../src/state/actions";
import { useShortcuts } from "../../../src/state/keyboard";
import { useMail } from "../../../src/state/mail";
import { showToast } from "../../../src/state/toasts";
import { useTheme } from "../../../src/theme/ThemeProvider";
import {
  addHandled,
  briefSegments,
  countSentence,
  dayStartOf,
  greeting,
  greetingName,
  type HandledEntry,
  type HandledVerb,
  type HomeData,
  type HomeItemModel,
  handledText,
  homeDate,
  homeSections,
  nextDayStart,
  removeHandled,
  restLine,
} from "../../../src/vm/home";
import { snoozePresets } from "../../../src/vm/snooze";
import { moveSelection } from "../../../src/vm/threadList";
import { wallTime } from "../../../src/vm/zoned";

const CACHE_KEY = "home:last";

/** The last Home seen on this device, so a cold start shows it at once (like the inbox's first page). */
function useCachedHome(dayStart: number, live: HomeData | undefined): HomeData | undefined {
  const [cached, setCached] = useState<HomeData | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    kvGet<{ dayStart: number; data: HomeData }>(CACHE_KEY).then((c) => {
      if (alive && c && c.dayStart === dayStart) setCached(c.data);
    });
    return () => {
      alive = false;
    };
  }, [dayStart]);
  useEffect(() => {
    if (!live) return;
    const id = setTimeout(() => kvSet(CACHE_KEY, { dayStart, data: live }).catch(() => {}), 1500);
    return () => clearTimeout(id);
  }, [dayStart, live]);
  return live ?? cached;
}

export default function Home() {
  const t = useTheme();
  const mail = useMail();
  const actions = useThreadActions();
  const [now, setNow] = useState(() => Date.now());
  const dayStart = useMemo(() => dayStartOf(now, mail.timeZone), [now, mail.timeZone]);

  // The why lines age by the minute; the day rolls over at local midnight.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const ms = Math.max(1000, nextDayStart(now, mail.timeZone) - now + 500);
    const id = setTimeout(() => setNow(Date.now()), Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [now, mail.timeZone]);

  const live = useQuery(api.mail.home, mail.entitled ? { dayStart } : "skip") as HomeData | undefined;
  const data = useCachedHome(dayStart, live);

  const [handled, setHandled] = useState<HandledEntry[]>([]);
  const [handledOpen, setHandledOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [replying, setReplying] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // A new day starts with nothing handled.
  // biome-ignore lint/correctness/useExhaustiveDependencies: dayStart is the trigger
  useEffect(() => {
    setHandled([]);
    setHandledOpen(false);
  }, [dayStart]);

  const brief = useHomeBrief(data?.items, { dayStart, selfEmails: mail.selfEmails, timeZone: mail.timeZone });
  const what = brief.state !== "off" ? brief.brief?.what : undefined;

  const sections = useMemo(
    () => homeSections(data, { now, selfEmails: mail.selfEmails, what, handled }),
    [data, now, mail.selfEmails, what, handled],
  );
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const byId = useMemo(() => new Map(flat.map((m) => [m.id, m])), [flat]);
  const visibleIds = useMemo(() => new Set(flat.map((m) => m.id)), [flat]);
  const avatars = useAvatars([...flat.map((m) => m.email), ...handled.map((h) => h.item.email)]);

  const scrolledFor = useRef<string | null>(null);
  // Drop a selection or an open reply whose item left Home.
  useEffect(() => {
    if (!replying) scrolledFor.current = null;
    if (selected && !visibleIds.has(selected)) setSelected(null);
    if (replying && !visibleIds.has(replying)) setReplying(null);
  }, [visibleIds, selected, replying]);

  // ───────────── scrolling to an item (brief links, the keyboard) ─────────────
  const scroll = useRef<ScrollViewInstance>(null);
  const sectionY = useRef(new Map<string, number>());
  const itemY = useRef(new Map<string, { section: string; y: number; h: number }>());
  const scrollTo = useCallback((id: string, extra = 0) => {
    const it = itemY.current.get(id);
    if (!it) return;
    const top = (sectionY.current.get(it.section) ?? 0) + it.y;
    scroll.current?.scrollTo({ y: Math.max(0, top - 80 + extra), animated: true });
  }, []);
  const onItemLayout = useCallback(
    (id: string, e: LayoutChangeEvent) => {
      const m = byId.get(id);
      if (!m) return;
      itemY.current.set(id, {
        section: m.section,
        y: e.nativeEvent.layout.y,
        h: e.nativeEvent.layout.height,
      });
    },
    [byId],
  );
  // Keep a newly opened reply box above the keyboard: bring the item's top near the top of the screen, once
  // (the box grows as the user types; that must not scroll the page again).
  const onReplyLayout = useCallback(
    (id: string, e: LayoutChangeEvent) => {
      if (e.nativeEvent.layout.height <= 0 || scrolledFor.current === id) return;
      scrolledFor.current = id;
      scrollTo(id, 40);
    },
    [scrollTo],
  );

  // ───────────── actions ─────────────
  const handle = useCallback(
    async (
      m: HomeItemModel,
      verb: HandledVerb,
      run: (onUndo: () => void) => Promise<(() => void) | null>,
    ) => {
      const unhandle = () => setHandled((h) => removeHandled(h, m.id));
      setHandled((h) => addHandled(h, { id: m.id, item: m, verb, undo: null }));
      if (replying === m.id) setReplying(null);
      if (selected === m.id) setSelected(null);
      const undo = await run(unhandle);
      // The action did not run (not available for this account): the item stays on Home.
      if (!undo && verb !== "Replied") return unhandle();
      setHandled((h) => h.map((x) => (x.id === m.id ? { ...x, undo } : x)));
    },
    [replying, selected],
  );

  const tomorrowAt = useCallback(() => {
    const at = snoozePresets(Date.now(), mail.timeZone).find((p) => p.id === "tomorrow")?.at;
    return at ?? Date.now() + 24 * 3_600_000;
  }, [mail.timeZone]);

  const onAction = useCallback(
    (id: string, action: HomeAction) => {
      const m = byId.get(id);
      if (!m) return;
      const ref = { _id: m.id, accountId: m.accountId };
      if (action === "open") return openThread(id);
      if (action === "reply") {
        setSelected(id);
        setReplying(id);
        return;
      }
      if (action === "done")
        return void handle(m, "Done", (onUndo) => actions.run("archive", [ref], { onUndo }));
      return void handle(m, "Snoozed until tomorrow", async (onUndo) =>
        actions.snooze([ref], tomorrowAt(), { onUndo }),
      );
    },
    [byId, actions, handle, tomorrowAt],
  );

  const onSelect = useCallback((id: string) => setSelected((s) => (s === id ? null : id)), []);
  const onDraft = useCallback((id: string, text: string) => setDrafts((d) => ({ ...d, [id]: text })), []);
  const onCancelReply = useCallback((id: string) => setReplying((r) => (r === id ? null : r)), []);
  const onOpenInComposer = useCallback(
    (id: string) => {
      const text = drafts[id] ?? "";
      setReplying(null);
      setDrafts((d) => ({ ...d, [id]: "" }));
      openReplyInComposer(id, text);
    },
    [drafts],
  );
  const onSend = useCallback(
    (id: string) => {
      const m = byId.get(id);
      const text = drafts[id] ?? "";
      if (!m || !text.trim() || sending) return;
      setSending(id);
      sendQuickReply(id, text, mail)
        .then(() => {
          setDrafts((d) => ({ ...d, [id]: "" }));
          // A sent reply cannot be undone from Handled: the send toast has its own Undo, which reopens it.
          return handle(m, "Replied", async () => null);
        })
        .catch((e) => {
          haptics.warning();
          showToast({ id: "home-reply", text: errorText(e), tone: "error" });
        })
        .finally(() => setSending(null));
    },
    [byId, drafts, sending, mail, handle],
  );

  const jump = useCallback(
    (id: string) => {
      haptics.tick();
      setSelected(id);
      scrollTo(id);
    },
    [scrollTo],
  );

  const refresh = useCallback(async () => {
    if (!worker) return;
    setRefreshing(true);
    await Promise.allSettled(mail.accounts.map((a) => worker!.syncAccount(a._id as Id<"mailAccounts">)));
    setTimeout(() => setRefreshing(false), 600);
  }, [mail.accounts]);

  // iPad keyboard: J/K move, Enter opens, E done, H tomorrow, R reply (Z undo is global).
  const cursor = selected ? flat.findIndex((m) => m.id === selected) : -1;
  const move = (delta: number) => {
    const next = moveSelection(flat.length, cursor, delta);
    const m = flat[next];
    if (m) jump(m.id);
  };
  const onCursor = (action: HomeAction) => () => {
    if (selected) onAction(selected, action);
  };
  useShortcuts(
    "list",
    replying
      ? {}
      : {
          "nav.next": () => move(1),
          "nav.prev": () => move(-1),
          "nav.open": onCursor("open"),
          "thread.archive": onCursor("done"),
          "thread.snooze": onCursor("tomorrow"),
          "thread.reply": onCursor("reply"),
        },
  );
  // While the inline reply is open: ⌘↵ sends, ⌘⇧E moves it to the composer, Esc closes it.
  useShortcuts(
    "compose",
    replying
      ? {
          "compose.send": () => onSend(replying),
          "compose.expand": () => onOpenInComposer(replying),
          "compose.close": () => onCancelReply(replying),
        }
      : {},
  );

  const headerRight = (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Search"
        accessibilityHint="Long press for the command palette"
        onPress={() => router.push("/search")}
        onLongPress={() => router.push({ pathname: "/palette", params: { scopes: "list" } })}
        hitSlop={8}
        style={({ pressed }) => ({
          minWidth: 44,
          minHeight: 44,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.55 : 1,
        })}
      >
        <Icon name="search" />
      </Pressable>
      <HeaderButton label="Compose" icon="compose" onPress={() => router.push("/compose")} />
    </>
  );

  // `me` is null until the first sign-in has created the user's rows (the shell's bootstrap).
  if (mail.me === undefined || mail.me === null)
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Spinner />
        </View>
      </Screen>
    );
  // The inbox explains a missing plan (and offers Settings and Sign out).
  if (!mail.entitled) return <Redirect href="/inbox" />;

  const hour = wallTime(now, mail.timeZone).hour;
  const showBrief = brief.state !== "off" && !!brief.brief && brief.brief.segments.length > 0;
  const segments = showBrief ? briefSegments(brief.brief!.segments, visibleIds) : [];
  const rest = restLine(data?.rest);
  const noAccounts = mail.accounts.length === 0 && data !== undefined && flat.length === 0;

  return (
    <Screen>
      <Header variant="bar" title="Home" onTitlePress={() => router.push("/mailboxes")} right={headerRight} />
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: t.space[3], paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.colors.muted} />
        }
      >
        {/* The greeting: the screen's one serif (D-482), with the brand's dawn dot. */}
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${greeting(hour, greetingName(mail.me?.name))}.`}
          style={{ flexDirection: "row", alignItems: "flex-end" }}
        >
          <Txt
            variant="heading"
            style={{ fontSize: 38, lineHeight: 42, letterSpacing: -0.57, flexShrink: 1 }}
          >
            {greeting(hour, greetingName(mail.me?.name))}
          </Txt>
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: t.colors.dawn,
              marginLeft: 3,
              marginBottom: 9,
            }}
          />
        </View>
        <Txt variant="code" tone="muted" style={{ marginTop: 12 }}>
          {homeDate(now, mail.timeZone)}
        </Txt>

        {data === undefined ? (
          <View style={{ paddingVertical: t.space[4], alignItems: "flex-start" }}>
            <Spinner />
          </View>
        ) : noAccounts ? (
          <EmptyState title="Connect a mailbox" body="Add Gmail, Outlook or any IMAP account to start.">
            <Button title="Connect a mailbox" variant="primary" onPress={() => router.push("/settings")} />
          </EmptyState>
        ) : (
          <>
            <View style={{ marginTop: 22 }} accessibilityLiveRegion="polite">
              {showBrief ? (
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={[t.text.body, { color: t.colors.secondary, lineHeight: 25 }]}
                >
                  {segments.map((s, i) =>
                    s.threadId ? (
                      <Text
                        // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
                        key={i}
                        accessibilityRole="link"
                        onPress={() => jump(s.threadId!)}
                        style={{
                          color: t.colors.text,
                          textDecorationLine: "underline",
                          textDecorationColor: t.colors.border,
                        }}
                      >
                        {s.text}
                      </Text>
                    ) : (
                      // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
                      <Fragment key={i}>{s.text}</Fragment>
                    ),
                  )}
                </Text>
              ) : (
                <Txt variant="body" tone="secondary" style={{ lineHeight: 25 }}>
                  {countSentence(sections)}
                </Txt>
              )}
              {showBrief && brief.egress ? (
                <View style={{ marginTop: 10 }}>
                  <EgressLine text={brief.egress} what="Brief" />
                </View>
              ) : brief.state === "running" ? (
                <Txt variant="caption" tone="muted" style={{ marginTop: 10 }}>
                  Writing the brief…
                </Txt>
              ) : null}
            </View>

            {sections.map((s) => (
              <View
                key={s.id}
                onLayout={(e) => sectionY.current.set(s.id, e.nativeEvent.layout.y)}
                style={{ marginTop: 40 }}
              >
                <View
                  accessibilityRole="header"
                  accessible
                  accessibilityLabel={`${s.title}, ${s.items.length}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}
                >
                  <Txt variant="meta" tone="secondary" style={{ fontFamily: t.text.bodyStrong.fontFamily }}>
                    {s.title}
                  </Txt>
                  <Txt variant="code" tone="muted" style={{ fontSize: 11 }}>
                    {s.items.length}
                  </Txt>
                  <View
                    style={{
                      flex: 1,
                      height: StyleSheet.hairlineWidth,
                      backgroundColor: t.colors.borderSubtle,
                    }}
                  />
                </View>
                {s.items.map((m, i) => (
                  <Fragment key={m.id}>
                    {i > 0 && selected !== m.id && selected !== s.items[i - 1]!.id ? (
                      <View
                        style={{
                          height: StyleSheet.hairlineWidth,
                          marginLeft: 48,
                          backgroundColor: t.colors.borderSubtle,
                        }}
                      />
                    ) : i > 0 ? (
                      <View style={{ height: StyleSheet.hairlineWidth }} />
                    ) : null}
                    <HomeItem
                      model={m}
                      avatar={m.email ? avatars.get(m.email) : null}
                      selected={selected === m.id}
                      replying={replying === m.id}
                      draft={drafts[m.id] ?? ""}
                      sending={sending === m.id}
                      onAction={onAction}
                      onSelect={onSelect}
                      onDraft={onDraft}
                      onSend={onSend}
                      onOpenInComposer={onOpenInComposer}
                      onCancelReply={onCancelReply}
                      onLayout={onItemLayout}
                      onReplyLayout={onReplyLayout}
                    />
                  </Fragment>
                ))}
              </View>
            ))}

            {handled.length > 0 ? (
              <View style={{ marginTop: 40 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: handledOpen }}
                  accessibilityLabel={`Handled, ${handled.length}`}
                  onPress={() => setHandledOpen((o) => !o)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 }}
                >
                  <Txt variant="caption" tone="tertiary" style={{ fontFamily: t.text.bodyStrong.fontFamily }}>
                    Handled
                  </Txt>
                  <Txt variant="code" tone="muted" style={{ fontSize: 11 }}>
                    {handled.length}
                  </Txt>
                  <Icon name={handledOpen ? "chevron-up" : "chevron-down"} size={14} color={t.colors.muted} />
                </Pressable>
                {handledOpen
                  ? handled.map((h) => (
                      <View
                        key={h.id}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          minHeight: 44,
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: t.colors.borderSubtle,
                        }}
                      >
                        <SenderAvatar
                          name={h.item.name}
                          email={h.item.email}
                          avatar={h.item.email ? avatars.get(h.item.email) : null}
                          size={20}
                        />
                        <Txt variant="meta" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                          <Txt
                            variant="meta"
                            tone="tertiary"
                            style={{ fontFamily: t.text.bodyStrong.fontFamily }}
                          >
                            {h.item.name}
                          </Txt>
                          {`  ${handledText(h)}`}
                        </Txt>
                        {h.undo ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Undo: ${h.verb}, ${h.item.name}`}
                            onPress={() => h.undo?.()}
                            hitSlop={8}
                            style={({ pressed }) => ({
                              minHeight: 44,
                              justifyContent: "center",
                              opacity: pressed ? 0.55 : 1,
                            })}
                          >
                            <Txt variant="meta" tone="tertiary" style={{ textDecorationLine: "underline" }}>
                              Undo
                            </Txt>
                          </Pressable>
                        ) : null}
                      </View>
                    ))
                  : null}
              </View>
            ) : null}

            {rest ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint="Opens the inbox"
                onPress={() => router.navigate({ pathname: "/inbox", params: { mailbox: "inbox" } })}
                style={({ pressed }) => ({
                  marginTop: 40,
                  paddingTop: 14,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: t.colors.borderSubtle,
                  opacity: pressed ? 0.55 : 1,
                })}
              >
                <Txt variant="meta" tone="tertiary">
                  {rest}
                </Txt>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
