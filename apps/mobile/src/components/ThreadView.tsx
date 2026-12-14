// One conversation (§4.2 `mail.getThread`, §7.2 bodies, §14.3 sandboxed rendering). Opening it marks it read.
// Shown full screen by the thread route, or in the reading pane beside the list on wide windows (iPhone Duo open,
// iPad): there it has no back button, and an action that takes it out of the list moves the pane to the next one.

import { finishSignOff } from "@akatsuki/ai/sender";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { formatKeys, getShortcut, keysFor } from "@akatsuki/shortcuts";
import { tokens } from "@akatsuki/tokens";
import { useMutation, useQuery } from "convex/react";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { ENV } from "../env";
import { useInlineImages, useThreadBodies } from "../lib/bodies";
import { worker } from "../lib/clients";
import { errorText } from "../lib/errors";
import { useThreadBrief } from "../lib/threadAi";
import { type ActionName, useThreadActions } from "../state/actions";
import { useKeyboard, useShortcuts } from "../state/keyboard";
import { useMail } from "../state/mail";
import { showToast } from "../state/toasts";
import { useTheme } from "../theme/ThemeProvider";
import { blend } from "../theme/theme";
import type { BriefPanel as BriefPanelModel } from "../vm/assistant";
import { initialsOf } from "../vm/avatar";
import { type DocMessage, initiallyExpanded, threadDocument } from "../vm/bodyDocument";
import { threadCodes } from "../vm/codes";
import { displayName, formatAddress, fullDate, listDate } from "../vm/format";
import { mailtoConfirmation } from "../vm/unsubscribe";
import { ActionMenu, type MenuItem } from "./ActionMenu";
import { CodeCards } from "./CodeCards";
import { EgressLine } from "./Egress";
import { Header, HeaderButton } from "./Header";
import { ThreadBody } from "./ThreadBody";
import { openCompose, openSnooze } from "./ThreadList";
import { Toolbar, ToolbarButton, ToolbarPill } from "./Toolbar";
import { Button, Crumb, Screen, Spinner, showKeyHints, Txt } from "./ui";

/** Quote rules and quoted text on the (always light) paper behind HTML bodies: the light theme's tones. */
const PAPER_MUTED = blend("light", tokens.opacity.foreground.muted);
const PAPER_BORDER = blend("light", tokens.opacity.foreground.border);

function mailboxName(keys: readonly string[]): string {
  if (keys.includes(SYS.trash)) return "Trash";
  if (keys.includes(SYS.spam)) return "Spam";
  if (keys.includes(SYS.inbox)) return "Inbox";
  if (keys.includes(SYS.snoozed)) return "Snoozed";
  if (keys.includes(SYS.sent)) return "Sent";
  return "Archive";
}

export interface ThreadPane {
  /** The conversation left the list (archive, trash, spam, snooze, move): show the next one. */
  onDone: () => void;
  /** Close the pane (Escape, Mark unread). */
  onClose: () => void;
}

export function ThreadView({ threadId, pane }: { threadId: string; pane?: ThreadPane }) {
  const t = useTheme();
  const mail = useMail();
  const keyboard = useKeyboard();
  const actions = useThreadActions();
  const back = pane ? undefined : () => router.back();
  const data = useQuery(
    api.mail.getThread,
    mail.entitled && threadId ? { threadId: threadId as Id<"threads"> } : "skip",
  );
  const [menu, setMenu] = useState(false);
  const [showImagesNow, setShowImagesNow] = useState(false);
  const [expandAll, setExpandAll] = useState(false);
  const markedRead = useRef(false);

  const messages = useMemo(() => (data?.messages ?? []).filter((m) => !m.isDraft), [data?.messages]);
  const messageIds = useMemo(() => messages.map((m) => m._id as string), [messages]);
  const lastSender = messages[messages.length - 1]?.from?.email;
  const senderPref = useQuery(
    api.senderPrefs.get,
    lastSender && mail.entitled ? { sender: lastSender } : "skip",
  );
  const setSenderPref = useMutation(api.senderPrefs.set);
  const persist = mail.prefs?.cacheBodiesOnDevice ?? true;
  const { bodies, retry } = useThreadBodies(threadId ?? "", messageIds, persist);
  const inlineImages = useInlineImages(bodies);
  // Unread messages and the newest start open. Decided once per message, so marking the thread read does not
  // collapse what was open; messages that arrive later get the same rule.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const fresh = messages.filter((m) => !seen.current.has(m._id as string));
    if (fresh.length === 0) return;
    for (const m of fresh) seen.current.add(m._id as string);
    const init = initiallyExpanded(messages.map((m) => ({ id: m._id as string, isUnread: m.isUnread })));
    const freshIds = new Set(fresh.map((m) => m._id as string));
    setOpened((prev) => new Set([...prev, ...[...init].filter((id) => freshIds.has(id))]));
  }, [messages]);
  const expanded = useMemo(() => (expandAll ? new Set(messageIds) : opened), [expandAll, messageIds, opened]);

  const thread = data?.thread;
  const ref = thread ? { _id: thread._id as string, accountId: thread.accountId as string } : null;

  // Opening a conversation marks it read (no undo toast; `u` marks it unread again).
  useEffect(() => {
    if (!thread || !ref || markedRead.current) return;
    markedRead.current = true;
    if (thread.labelKeys.includes(SYS.unread)) actions.run("markRead", [ref], { undo: false });
  }, [thread, ref, actions]);

  const remoteImages = Object.values(bodies).reduce((n, b) => n + (b.body?.remoteImageCount ?? 0), 0);
  const showImages =
    showImagesNow || mail.prefs?.remoteImages === "proxy" || senderPref?.allowRemoteImages === true;

  const accountEmail = data?.account.email;
  const html = useMemo(() => {
    const now = Date.now();
    const docMessages: DocMessage[] = messages.map((m) => {
      const b = bodies[m._id as string];
      const shortDate = listDate(m.date, now, mail.timeZone);
      return {
        id: m._id as string,
        from: displayName(m.from),
        fromEmail: m.from?.email ?? "",
        initials: initialsOf(m.from?.name, m.from?.email),
        // The user's own messages take the account's colour, whichever alias sent them.
        avatarKey: (m.isOutbound && accountEmail ? accountEmail : (m.from?.email ?? "")).toLowerCase(),
        to: `To ${[...m.to, ...m.cc].map(formatAddress).join(", ") || "undisclosed recipients"}`,
        date: fullDate(m.date, now, mail.timeZone),
        time: shortDate.includes(":") ? shortDate : undefined,
        snippet: m.snippet,
        expanded: expanded.has(m._id as string),
        state: b?.state ?? "loading",
        body: b?.body ?? null,
      };
    });
    return threadDocument(docMessages, {
      theme: {
        background: t.colors.background,
        foreground: t.colors.text,
        muted: t.colors.muted,
        border: t.colors.borderSubtle,
        accent: t.colors.accentText,
        paper: t.colors.paper,
        paperText: t.colors.paperText,
        paperMuted: PAPER_MUTED,
        paperBorder: PAPER_BORDER,
        dark: t.mode === "dark",
      },
      imageOrigin: ENV.env?.syncUrl ?? "",
      showImages,
      inlineImages,
    });
  }, [messages, bodies, expanded, mail.timeZone, t, showImages, inlineImages, accountEmail]);

  // Verification codes for the "Copy code" cards (newest first; detection memoized per body in vm/codes).
  const threadSubject = data?.thread.subject ?? "";
  const codes = useMemo(
    () =>
      threadCodes(
        messages.map((m) => {
          const b = bodies[m._id as string];
          return {
            id: m._id as string,
            subject: m.subject ?? threadSubject,
            body: b?.state === "ready" ? b.body : null,
          };
        }),
      ),
    [messages, bodies, threadSubject],
  );

  const after = useCallback(
    (name: ActionName) => {
      if (!ref) return;
      actions.run(name, [ref]);
      if (pane) pane.onDone();
      else router.back();
    },
    [ref, actions, pane],
  );

  // The brief (§12.9): prepared when the conversation opens, from the bodies this screen already holds.
  const briefMessages = useMemo(
    () =>
      messages.map((m) => ({
        id: m._id as string,
        from: m.from ?? null,
        to: m.to,
        cc: m.cc,
        date: m.date,
        snippet: m.snippet,
        isOutbound: m.isOutbound,
      })),
    [messages],
  );
  const bodyOf = useCallback((id: string) => bodies[id]?.body ?? null, [bodies]);
  const bodiesSettled =
    messageIds.length > 0 &&
    messageIds.every((id) => bodies[id]?.state === "ready" || bodies[id]?.state === "error");
  const brief = useThreadBrief({
    threadId,
    messages: briefMessages,
    bodyOf,
    bodiesSettled,
    triage: data?.thread.triage ?? null,
  });
  const prepare = useCallback(() => {
    void brief.prepare().then((problem) => {
      if (!problem) return;
      showToast({
        id: "thread-ai",
        text: problem,
        actions: [{ label: "Open AI settings", run: () => router.push("/settings/ai") }],
      });
    });
  }, [brief]);

  const latestBody = messageIds.length > 0 ? bodies[messageIds[messageIds.length - 1]!]?.body : undefined;
  const unsub = latestBody?.headers.listUnsubscribe ?? null;

  const unsubscribe = useCallback(() => {
    if (!ref || !unsub) return;
    if (unsub.oneClick && unsub.http) actions.unsubscribe(ref, "one_click_post");
    else if (unsub.mailto) {
      // An email goes out from the user's mailbox: say where before sending.
      const c = mailtoConfirmation(unsub.mailto, lastSender);
      if (!c) return;
      Alert.alert(c.foreign ? "Check the address" : "Unsubscribe by email", c.message, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send",
          style: c.foreign ? "destructive" : "default",
          onPress: () => actions.unsubscribe(ref, "mailto"),
        },
      ]);
    } else if (unsub.http) Linking.openURL(unsub.http).catch(() => {});
  }, [ref, unsub, actions, lastSender]);

  const openAttachment = useCallback((messageId: string, partId: string) => {
    if (!worker) return;
    worker
      .createLink(messageId as Id<"messages">, partId)
      .then((l) => Linking.openURL(l.url))
      .catch((err) => showToast({ id: `att:${partId}`, text: errorText(err), tone: "error" }));
  }, []);

  const { width } = useWindowDimensions();
  const hint = (id: string) => {
    if (!showKeyHints(width)) return null;
    const k = keysFor(getShortcut(id), keyboard.platform, keyboard.keymap)[0];
    return k ? formatKeys(k, keyboard.platform) : null;
  };
  const starred = thread?.labelKeys.includes(SYS.starred) ?? false;
  const inTrash = thread?.labelKeys.includes(SYS.trash) ?? false;
  const inInbox = thread?.labelKeys.includes(SYS.inbox) ?? false;
  const helpers = thread ? mail.actionsFor(thread.accountId) : null;

  const commands: Record<string, () => void> = {
    "nav.back": () => (pane ? pane.onClose() : router.back()),
    "thread.archive": () => after(inInbox ? "archive" : "moveToInbox"),
    "thread.moveToInbox": () => after("moveToInbox"),
    "thread.trash": () => after(inTrash ? "untrash" : "trash"),
    "thread.spam": () => after("spam"),
    // In the pane the sheet only closes itself; the pane moves on when the conversation leaves the list.
    "thread.snooze": () => ref && openSnooze(ref, "snooze", pane ? "list" : "thread"),
    "thread.remind": () => ref && openSnooze(ref, "remind", pane ? "list" : "thread"),
    "thread.reply": () => threadId && openCompose("reply", threadId),
    "thread.replyAll": () => threadId && openCompose("replyAll", threadId),
    "thread.forward": () => threadId && openCompose("forward", threadId),
    "thread.toggleRead": () => {
      if (!ref) return;
      actions.run("markUnread", [ref], { undo: false });
      if (pane) pane.onClose();
      else router.back();
    },
    "thread.star": () => ref && actions.run(starred ? "unstar" : "star", [ref], { undo: false }),
    "thread.label": () =>
      ref &&
      router.push({
        pathname: "/palette",
        params: { mode: "label", threadId: ref._id, accountId: ref.accountId },
      }),
    "thread.move": () =>
      ref &&
      router.push({
        pathname: "/palette",
        params: { mode: "move", threadId: ref._id, accountId: ref.accountId },
      }),
    "thread.unsubscribe": unsubscribe,
    "thread.expandAll": () => setExpandAll(true),
    "thread.showImages": () => setShowImagesNow(true),
    // One brief holds the summary and the replies: both keys bring it up (and run it when it is not automatic).
    "ai.summarize": prepare,
    "ai.instantReply": prepare,
  };
  useShortcuts("thread", commands);

  if (!data || !thread)
    return (
      <Screen>
        <Header title="" onBack={back} />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Spinner />
        </View>
      </Screen>
    );

  const menuItems: MenuItem[] = [
    ...(brief.showPrepare
      ? [
          {
            key: "prepare",
            icon: "message" as const,
            label: "Prepare this conversation",
            hint: hint("ai.summarize"),
            onPress: prepare,
          },
        ]
      : []),
    {
      key: "replyAll",
      icon: "reply" as const,
      label: "Reply all",
      hint: hint("thread.replyAll"),
      onPress: commands["thread.replyAll"]!,
    },
    {
      key: "forward",
      icon: "send" as const,
      label: "Forward",
      hint: hint("thread.forward"),
      onPress: commands["thread.forward"]!,
    },
    {
      key: "star",
      icon: "star" as const,
      label: starred ? "Unstar" : "Star",
      hint: hint("thread.star"),
      onPress: commands["thread.star"]!,
    },
    {
      key: "unread",
      icon: "message" as const,
      label: "Mark unread",
      hint: hint("thread.toggleRead"),
      onPress: commands["thread.toggleRead"]!,
    },
    {
      key: "remind",
      icon: "bell" as const,
      label: "Remind me if no reply",
      hint: hint("thread.remind"),
      onPress: commands["thread.remind"]!,
    },
    {
      key: "label",
      icon: "tag" as const,
      label: "Label",
      hint: hint("thread.label"),
      onPress: commands["thread.label"]!,
    },
    ...(helpers?.available("moveTo")
      ? [
          {
            key: "move",
            icon: "inbox" as const,
            label: "Move to folder",
            hint: hint("thread.move"),
            onPress: commands["thread.move"]!,
          },
        ]
      : []),
    ...(!inInbox
      ? [
          {
            key: "inbox",
            icon: "inbox" as const,
            label: "Move to Inbox",
            hint: hint("thread.moveToInbox"),
            onPress: commands["thread.moveToInbox"]!,
          },
        ]
      : []),
    ...(unsub
      ? [
          {
            key: "unsub",
            icon: "octagon" as const,
            label: "Unsubscribe",
            hint: hint("thread.unsubscribe"),
            onPress: unsubscribe,
          },
        ]
      : []),
    ...(remoteImages > 0 && !showImages
      ? [
          {
            key: "images",
            icon: "image" as const,
            label: "Show images",
            onPress: commands["thread.showImages"]!,
          },
        ]
      : []),
    {
      key: "spam",
      icon: "octagon" as const,
      label: "Report spam",
      hint: hint("thread.spam"),
      destructive: true,
      onPress: commands["thread.spam"]!,
    },
    {
      key: "trash",
      icon: "trash" as const,
      label: inTrash ? "Restore from Trash" : "Move to Trash",
      hint: hint("thread.trash"),
      destructive: !inTrash,
      onPress: commands["thread.trash"]!,
    },
  ];

  const labels = thread.labelKeys
    .filter((k) => k.startsWith("l:"))
    .map((k) => mail.labels.find((l) => l.labelKey === k)?.name)
    .filter((n): n is string => !!n);
  const context = [
    mailboxName(thread.labelKeys),
    messages.length > 1 ? `${messages.length} messages` : null,
    mail.accounts.length > 1 ? data.account.email : null,
    ...labels,
  ]
    .filter(Boolean)
    .join("  ·  ");

  return (
    <Screen edges={["top", "left", "right"]}>
      <Header
        title=""
        variant="bar"
        onBack={back}
        right={
          <>
            <HeaderButton
              label={starred ? "Unstar" : "Star"}
              icon="star"
              filled={starred}
              onPress={commands["thread.star"]!}
            />
            <HeaderButton label="More" icon="more" onPress={() => setMenu(true)} />
          </>
        }
      />
      <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 8, gap: 5 }}>
        <Txt
          variant="subject"
          accessibilityRole="header"
          selectable
          style={{ fontSize: 33, lineHeight: 38, letterSpacing: -0.45 }}
        >
          {thread.subject.trim() || "(no subject)"}
        </Txt>
        <Txt variant="meta" tone="muted" numberOfLines={2}>
          {context}
        </Txt>
      </View>
      {remoteImages > 0 && !showImages ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            paddingHorizontal: t.space[2],
            paddingBottom: t.space[1],
          }}
        >
          <Txt variant="meta" tone="tertiary">
            {remoteImages === 1 ? "1 image hidden" : `${remoteImages} images hidden`}
            {" · "}
          </Txt>
          <Pressable accessibilityRole="button" onPress={() => setShowImagesNow(true)} hitSlop={8}>
            <Txt variant="meta" style={{ textDecorationLine: "underline" }}>
              Show
            </Txt>
          </Pressable>
          {lastSender ? (
            <>
              <Txt variant="meta" tone="tertiary">
                {" · "}
              </Txt>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Always show images from ${lastSender}`}
                hitSlop={8}
                onPress={() => {
                  setShowImagesNow(true);
                  setSenderPref({ sender: lastSender, allowRemoteImages: true }).catch(() => {});
                }}
              >
                <Txt variant="meta" style={{ textDecorationLine: "underline" }}>
                  Always
                </Txt>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : null}
      <BriefPanel panel={brief.panel} egress={brief.egress} onHide={brief.hide} onRetry={brief.retry} />
      <CodeCards codes={codes} />
      <View style={{ flex: 1 }}>
        <ThreadBody html={html} onAttachment={openAttachment} />
        {Object.values(bodies).some((b) => b.state === "error") ? (
          <Pressable
            accessibilityRole="button"
            onPress={retry}
            style={{ padding: t.space[1], alignItems: "center" }}
          >
            <Txt variant="meta" tone="accent">
              Some messages did not load. Tap to retry.
            </Txt>
          </Pressable>
        ) : null}
      </View>
      <ReplyChips
        replies={brief.panel.replies}
        egress={brief.egress}
        onPick={(body) =>
          threadId &&
          router.push({
            pathname: "/compose",
            params: { kind: "reply", threadId, body: finishSignOff(body, mail.me?.name ?? "") },
          })
        }
      />
      <Toolbar label="Conversation">
        <ToolbarButton
          icon={inInbox ? "archive" : "inbox"}
          label={inInbox ? "Archive" : "Inbox"}
          onPress={commands["thread.archive"]!}
        />
        <ToolbarButton icon="clock" label="Snooze" onPress={commands["thread.snooze"]!} />
        <ToolbarButton icon="tag" label="Label" onPress={commands["thread.label"]!} />
        <ToolbarPill icon="reply" label="Reply" onPress={commands["thread.reply"]!} />
      </Toolbar>
      <ActionMenu visible={menu} onClose={() => setMenu(false)} items={menuItems} title="Conversation" />
    </Screen>
  );
}

/**
 * The brief above the conversation: one line that says where the thread stands (it streams in), then what is
 * asked of the user, deadlines and the few points that matter. No card, no fill: ink on paper with a hairline.
 */
function BriefPanel({
  panel,
  egress,
  onHide,
  onRetry,
}: {
  panel: BriefPanelModel;
  /** Where the conversation went (§12.2: shown under every AI result). */
  egress: string | null;
  onHide: () => void;
  onRetry: () => void;
}) {
  const t = useTheme();
  if (!panel.visible) return null;
  if (panel.error)
    return (
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          paddingHorizontal: t.space[2],
          paddingBottom: t.space[1],
        }}
      >
        <Txt variant="meta" tone="tertiary" accessibilityLiveRegion="polite">
          {`Could not prepare this conversation: ${panel.error.message}`}
          {" · "}
        </Txt>
        {panel.error.retryable ? (
          <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8}>
            <Txt variant="meta" style={{ textDecorationLine: "underline" }}>
              Retry
            </Txt>
          </Pressable>
        ) : null}
      </View>
    );
  const list = (title: string, items: string[]) =>
    items.length > 0 ? (
      <View style={{ gap: 2 }}>
        <Crumb>{title}</Crumb>
        {items.map((x) => (
          <Txt key={x} variant="body" tone="secondary">
            {`– ${x}`}
          </Txt>
        ))}
      </View>
    ) : null;
  return (
    <View
      accessibilityLabel="Prepared by AI"
      style={{
        marginHorizontal: t.space[2],
        marginBottom: t.space["1_5"],
        paddingBottom: t.space["1_5"],
        gap: t.space[1],
        borderBottomWidth: 1,
        borderBottomColor: t.colors.borderSubtle,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: t.space[1] }}>
        <View style={{ flex: 1 }}>
          {egress ? <EgressLine what="In short" text={egress} /> : <Crumb>In short</Crumb>}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide the summary"
          onPress={onHide}
          hitSlop={10}
        >
          <Txt variant="meta" tone="muted">
            Hide
          </Txt>
        </Pressable>
      </View>
      <View accessibilityLiveRegion="polite" style={{ gap: t.space[1] }}>
        {panel.tldr ? (
          <Txt variant="body">{panel.tldr}</Txt>
        ) : panel.busy ? (
          <View style={{ minHeight: 22, justifyContent: "center", alignItems: "flex-start" }}>
            <Spinner />
          </View>
        ) : null}
        {list("Asked of you", panel.asks)}
        {list("Deadlines", panel.deadlines)}
        {panel.points.length > 0 ? (
          <View style={{ gap: 2 }}>
            {panel.points.map((x) => (
              <Txt key={x} variant="body" tone="secondary">
                {`– ${x}`}
              </Txt>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Three replies above the toolbar. Tapping one opens the composer with it filled in; nothing is sent. */
function ReplyChips({
  replies,
  egress,
  onPick,
}: {
  replies: { label: string; body: string }[];
  egress: string | null;
  onPick: (body: string) => void;
}) {
  const t = useTheme();
  if (replies.length === 0) return null;
  return (
    <View
      style={{
        paddingHorizontal: t.space[2],
        paddingTop: t.space[1],
        paddingBottom: t.space[1],
        gap: 6,
        borderTopWidth: 1,
        borderTopColor: t.colors.borderSubtle,
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: t.space[1] }}
        accessibilityLabel="Suggested replies"
      >
        {replies.map((r) => (
          <Button
            key={`${r.label}:${r.body.length}`}
            compact
            title={r.label}
            accessibilityLabel={`Reply: ${r.label}`}
            hint="Opens a draft with this reply. Nothing is sent"
            onPress={() => onPick(r.body)}
          />
        ))}
      </ScrollView>
      {egress ? <EgressLine what="Suggested replies" text={egress} /> : null}
    </View>
  );
}
