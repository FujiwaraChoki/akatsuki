// Split inbox and every other mailbox view (§3.4, §4.2 `mail.listThreads`, §16.2). The first page of each view is
// kept in SQLite so a cold start shows the last known list at once, then the live query takes over.

import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { usePaginatedQuery, useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { EmptyState } from "../../../src/components/EmptyState";
import { Header } from "../../../src/components/Header";
import { MailHeading, MailNavigation, useMailInset } from "../../../src/components/MailNavigation";
import { ReadingSplit } from "../../../src/components/ReadingSplit";
import { ThreadList } from "../../../src/components/ThreadList";
import { Button, Screen, Spinner, Txt } from "../../../src/components/ui";
import { convex, worker } from "../../../src/lib/clients";
import { kvGet, kvSet } from "../../../src/lib/db";
import { prefetchInbox } from "../../../src/lib/prefetch";
import { signOutEverywhereOnDevice } from "../../../src/lib/session";
import { useMail } from "../../../src/state/mail";
import { useHideTabBar } from "../../../src/state/tabBar";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { planStatus } from "../../../src/vm/plan";
import {
  countKeys,
  cycleTab,
  mailboxForRoute,
  splitTabs,
  type ThreadRowLike,
} from "../../../src/vm/threadList";

const PAGE = 30; // mobile page size (§1.5)

function useCachedFirstPage(key: string, live: readonly ThreadRowLike[], liveReady: boolean) {
  const [cached, setCached] = useState<{ key: string; rows: ThreadRowLike[] } | null>(null);
  useEffect(() => {
    let alive = true;
    kvGet<ThreadRowLike[]>(`list:${key}`)
      .then((rows) => {
        if (alive) setCached(rows ? { key, rows } : null);
      })
      .catch(() => {
        if (alive) setCached(null);
      });
    return () => {
      alive = false;
    };
  }, [key]);
  useEffect(() => {
    if (!liveReady) return;
    const id = setTimeout(() => kvSet(`list:${key}`, live.slice(0, PAGE)).catch(() => {}), 1500);
    return () => clearTimeout(id);
  }, [key, live, liveReady]);
  // The previous mailbox's cache can still be in state during the first render after a switch.
  return liveReady ? live : cached?.key === key ? cached.rows : [];
}

function NotEntitled() {
  const t = useTheme();
  const mail = useMail();
  const status = planStatus(mail.me?.entitlement, mail.me?.billing, Date.now(), mail.timeZone);
  return (
    <EmptyState title={status.title} body={status.detail ?? undefined}>
      <Txt variant="meta" tone="muted" style={{ textAlign: "center", maxWidth: 320 }}>
        Signed in as {mail.me?.email}.
      </Txt>
      <Button title="Settings" variant="primary" onPress={() => router.navigate("/settings")} />
      <Button
        title="Sign out"
        variant="ghost"
        onPress={() => signOutEverywhereOnDevice().then(() => router.replace("/sign-in"))}
      />
      <View style={{ height: t.space[1] }} />
    </EmptyState>
  );
}

export default function Inbox() {
  const t = useTheme();
  const mail = useMail();
  const params = useLocalSearchParams<{ mailbox?: string; labelKey?: string; title?: string }>();
  const mailbox = mailboxForRoute(params, mail.labelsReady ? mail.labels : undefined);
  const isInbox = mailbox.current === "inbox";
  const splits = useQuery(api.splits.list, mail.entitled && isInbox ? {} : "skip");
  const baseTabs = useMemo(() => (isInbox ? splitTabs(splits, undefined) : []), [isInbox, splits]);
  const counts = useQuery(
    api.mail.unreadCounts,
    mail.entitled && baseTabs.length > 0 ? { labelKeys: countKeys(baseTabs) } : "skip",
  );
  const tabs = useMemo(() => (isInbox ? splitTabs(splits, counts) : []), [isInbox, splits, counts]);
  const [tab, setTab] = useState<string | null>(null);
  useEffect(() => {
    if (!isInbox) setTab(null);
  }, [isInbox]);
  const activeTab = tabs.find((x) => x.key === tab)?.key ?? tabs[0]?.key ?? SYS.inbox;
  const labelKey = isInbox ? activeTab : mailbox.labelKey;

  const list = usePaginatedQuery(api.mail.listThreads, mail.entitled ? { view: { labelKey } } : "skip", {
    initialNumItems: PAGE,
  });
  const liveReady = list.status !== "LoadingFirstPage";
  const rows = useCachedFirstPage(labelKey, list.results as ThreadRowLike[], liveReady);
  const [refreshing, setRefreshing] = useState(false);
  const [selecting, setSelecting] = useState(false);

  // Wi-Fi prefetch of the newest inbox bodies (§16.2).
  useEffect(() => {
    if (!isInbox || !liveReady || !convex || list.results.length === 0) return;
    const ids = list.results.slice(0, 25).map((r) => r._id as string);
    const id = setTimeout(() => prefetchInbox(convex!, ids, mail.prefs?.cacheBodiesOnDevice ?? true), 2500);
    return () => clearTimeout(id);
  }, [isInbox, liveReady, list.results, mail.prefs?.cacheBodiesOnDevice]);

  const refresh = useCallback(async () => {
    if (!worker) return;
    setRefreshing(true);
    await Promise.allSettled(mail.accounts.map((a) => worker!.syncAccount(a._id as Id<"mailAccounts">)));
    setTimeout(() => setRefreshing(false), 600);
  }, [mail.accounts]);

  const loadMore = useCallback(() => {
    if (list.status === "CanLoadMore") list.loadMore(PAGE);
  }, [list]);

  const order = useMemo(() => rows.map((r) => r._id as string), [rows]);
  useHideTabBar(mail.entitled && selecting);
  const bottomInset = useMailInset();

  if (mail.me === undefined)
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Spinner />
        </View>
      </Screen>
    );

  if (!mail.entitled)
    return (
      <Screen>
        <Header title="Akatsuki" />
        <NotEntitled />
      </Screen>
    );

  const splitBar =
    tabs.length > 1 ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 18, gap: 4, paddingVertical: 4 }}
        style={{ flexGrow: 0 }}
        accessibilityRole="tablist"
      >
        {tabs.map((x) => {
          const on = x.key === activeTab;
          const label = x.key === SYS.inbox ? "All" : x.title;
          return (
            <Pressable
              key={x.key}
              hitSlop={{ top: 4, bottom: 4 }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={x.count ? `${label}, ${x.count} unread` : label}
              onPress={() => setTab(x.key)}
              style={{
                minHeight: 36,
                paddingHorizontal: 13,
                borderRadius: 22,
                backgroundColor: on ? t.colors.surfaceStrong : "transparent",
                justifyContent: "center",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Txt
                variant={on ? "unread" : "bodyStrong"}
                tone={on ? "text" : "muted"}
                style={{ fontSize: 15 }}
              >
                {label}
              </Txt>
              {x.count ? (
                <Txt variant="meta" tone={on ? "accent" : "muted"} style={{ fontVariant: ["tabular-nums"] }}>
                  {x.count}
                </Txt>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    ) : null;

  const empty =
    !liveReady && rows.length === 0 ? (
      <View style={{ padding: t.space[4], alignItems: "center" }}>
        <Spinner />
      </View>
    ) : mail.accounts.length === 0 ? (
      <EmptyState title="No mailboxes yet">
        <Button title="Connect a mailbox" variant="primary" onPress={() => router.navigate("/settings")} />
      </EmptyState>
    ) : isInbox && labelKey !== SYS.inbox ? (
      <EmptyState title="Empty split" body="No conversations match this split." />
    ) : (
      <EmptyState title={mailbox.emptyTitle} body={mailbox.emptyBody} zero={isInbox} />
    );

  return (
    <ReadingSplit owner="inbox" order={order}>
      <Screen>
        {!selecting ? (
          <View style={{ paddingHorizontal: 22 }}>
            <MailHeading current={mailbox.current} title={mailbox.title} />
          </View>
        ) : null}
        {!selecting ? splitBar : null}
        <View style={{ flex: 1 }}>
          <ThreadList
            key={labelKey}
            rows={rows}
            bottomInset={bottomInset}
            viewLabelKey={labelKey}
            onEndReached={loadMore}
            empty={empty}
            refreshing={refreshing}
            onRefresh={refresh}
            onSelectingChange={setSelecting}
            extraShortcuts={
              tabs.length > 1
                ? {
                    "split.next": () => setTab(cycleTab(tabs, activeTab, 1)),
                    "split.prev": () => setTab(cycleTab(tabs, activeTab, -1)),
                  }
                : {}
            }
          />
        </View>
        {!selecting ? (
          <MailNavigation active={isInbox ? "inbox" : "mailbox"} onReselect={() => setTab(null)} />
        ) : null}
      </Screen>
    </ReadingSplit>
  );
}
