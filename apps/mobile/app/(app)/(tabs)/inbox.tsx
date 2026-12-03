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
import { Header, HeaderButton } from "../../../src/components/Header";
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
import { countKeys, cycleTab, mailboxById, splitTabs, type ThreadRowLike } from "../../../src/vm/threadList";

const PAGE = 30; // mobile page size (§1.5)

function useCachedFirstPage(key: string, live: readonly ThreadRowLike[], liveReady: boolean) {
  const [cached, setCached] = useState<ThreadRowLike[] | null>(null);
  useEffect(() => {
    let alive = true;
    setCached(null);
    kvGet<ThreadRowLike[]>(`list:${key}`).then((rows) => {
      if (alive) setCached(rows);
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
  return liveReady ? live : (cached ?? []);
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
      <Button title="Settings" onPress={() => router.navigate("/settings")} />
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
  const mailbox = mailboxById(params.mailbox);
  const isInbox = !params.labelKey && mailbox.id === "inbox";
  const splits = useQuery(api.splits.list, mail.entitled && isInbox ? {} : "skip");
  const baseTabs = useMemo(() => (isInbox ? splitTabs(splits, undefined) : []), [isInbox, splits]);
  const counts = useQuery(
    api.mail.unreadCounts,
    mail.entitled && baseTabs.length > 0 ? { labelKeys: countKeys(baseTabs) } : "skip",
  );
  const tabs = useMemo(() => (isInbox ? splitTabs(splits, counts) : []), [isInbox, splits, counts]);
  const [tab, setTab] = useState<string | null>(null);
  const activeTab = tabs.find((x) => x.key === tab)?.key ?? tabs[0]?.key ?? SYS.inbox;
  const labelKey = params.labelKey ?? (isInbox ? activeTab : mailbox.labelKey);
  const title = params.title ?? mailbox.title;

  const list = usePaginatedQuery(api.mail.listThreads, mail.entitled ? { view: { labelKey } } : "skip", {
    initialNumItems: PAGE,
  });
  const liveReady = list.status !== "LoadingFirstPage";
  const rows = useCachedFirstPage(labelKey, list.results as ThreadRowLike[], liveReady);
  const order = useMemo(() => rows.map((r) => r._id as string), [rows]);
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

  useHideTabBar(selecting);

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
        <Header variant="large" title="Akatsuki" />
        <NotEntitled />
      </Screen>
    );

  // Splits as quiet words under the title: ink for the one you are in, muted for the rest, a count only when
  // there is something unread. No underline, no hairline.
  const splitBar =
    tabs.length > 1 ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 20 }}
        style={{ flexGrow: 0, marginBottom: t.space[1] }}
        accessibilityRole="tablist"
      >
        {tabs.map((x) => {
          const on = x.key === activeTab;
          return (
            <Pressable
              key={x.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={x.count ? `${x.title}, ${x.count} unread` : x.title}
              onPress={() => setTab(x.key)}
              hitSlop={{ top: 8, bottom: 8, left: 10, right: 10 }}
              style={({ pressed }) => ({
                minHeight: 36,
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                opacity: pressed ? 0.55 : 1,
              })}
            >
              <Txt variant={on ? "bodyStrong" : "body"} tone={on ? "text" : "muted"}>
                {x.title}
              </Txt>
              {x.count ? (
                <Txt
                  variant="caption"
                  tone={on ? "secondary" : "muted"}
                  style={{ fontVariant: ["tabular-nums"] }}
                >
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
      <EmptyState title="Connect a mailbox" body="Add Gmail, Outlook or any IMAP account to start.">
        <Button title="Connect a mailbox" variant="primary" onPress={() => router.navigate("/settings")} />
      </EmptyState>
    ) : (
      <EmptyState
        title={mailbox.emptyTitle}
        body={mailbox.emptyBody}
        zero={mailbox.id === "inbox" && labelKey === SYS.inbox}
      />
    );

  return (
    <ReadingSplit owner="inbox" order={order}>
      <Screen>
        <Header
          variant="large"
          title={title}
          onTitlePress={() => router.push("/mailboxes")}
          onTitleLongPress={() => router.push({ pathname: "/palette", params: { scopes: "list" } })}
          titleHint="Choose a mailbox. Long press for the command palette"
          right={
            selecting ? null : (
              <HeaderButton label="Compose" icon="compose" onPress={() => router.push("/compose")} />
            )
          }
        />
        {splitBar}
        <View style={{ flex: 1 }}>
          <ThreadList
            rows={rows}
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
      </Screen>
    </ReadingSplit>
  );
}
