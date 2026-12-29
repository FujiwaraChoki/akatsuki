// Everything about the open conversation: its messages and bodies, the brief, the reply that is written on arrival,
// and the letter around it. Opening it marks it read.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { useStore } from "@akatsuki/pilot/react";
import { useMutation, useQuery } from "convex/react";
import * as Linking from "expo-linking";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { type BodyState, useInlineImages, useThreadBodies } from "../../src/lib/bodies";
import { worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import { newClientId } from "../../src/lib/ids";
import { useThreadBrief } from "../../src/lib/threadAi";
import { useThreadActions } from "../../src/state/actions";
import { useMail } from "../../src/state/mail";
import { showToast } from "../../src/state/toasts";
import { composeFromThread } from "../../src/vm/compose";
import { adoptInto } from "./openDraft";
import { type Row, usePageState } from "./PageProvider";
import { blankStart, letters, replies, threadBriefs } from "./state";
import { useWriter } from "./useWriter";

export function useConversation(threadId: string) {
  const mail = useMail();
  const page = usePageState();
  const actions = useThreadActions();
  const writer = useWriter();
  const data = useQuery(
    api.mail.getThread,
    mail.entitled && threadId ? { threadId: threadId as Id<"threads"> } : "skip",
  );
  const messages = useMemo(() => (data?.messages ?? []).filter((m) => !m.isDraft), [data?.messages]);
  const ids = useMemo(() => messages.map((m) => m._id as string), [messages]);
  const persist = mail.prefs?.cacheBodiesOnDevice ?? true;
  const { bodies, retry: retryBodies } = useThreadBodies(threadId, ids, persist);
  const inlineImages = useInlineImages(bodies);
  const thread = data?.thread as unknown as Row | undefined;
  const latest = messages[messages.length - 1];
  const bulk = thread?.isBulk === true;

  // ───────────── opening marks it read ─────────────
  const marked = useRef(false);
  useEffect(() => {
    if (!thread || marked.current) return;
    marked.current = true;
    if (thread.labelKeys.includes(SYS.unread))
      void actions.run("markRead", [{ _id: thread._id, accountId: thread.accountId }], { undo: false });
  }, [thread, actions]);

  // ───────────── the brief, and the reply in it ─────────────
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
  const settled = ids.length > 0 && ids.every((id) => ["ready", "error"].includes(bodies[id]?.state ?? ""));
  const brief = useThreadBrief({
    threadId,
    messages: briefMessages,
    bodyOf,
    bodiesSettled: settled,
    triage: data?.thread.triage ?? null,
  });
  const prepares = brief.mode.kind === "auto" && brief.mode.replies;
  const sender = writer.userName;
  const { state: briefState, stamp } = brief;
  const loaded = data !== undefined && data !== null;
  useEffect(() => {
    if (!loaded) return;
    if (!prepares) return replies.turnOff(threadId);
    if (briefState.status === "idle") replies.begin(threadId);
    else replies.seed(threadId, stamp, briefState, { sender });
  }, [loaded, prepares, briefState, stamp, threadId, sender]);
  // "Start with a blank message": the reply is there, one press away, but the letter opens empty. Only the first time:
  // whoever let Akatsuki write it, or wrote something, is not taken back.
  const blank = useStore(blankStart);
  const begun = useRef(false);
  useEffect(() => {
    if (!loaded || begun.current) return;
    begun.current = true;
    const r = replies.get(threadId);
    if (blank && r.author !== "you" && !letters.get(threadId)) replies.writeMyself(threadId);
  }, [loaded, blank, threadId]);
  useEffect(() => {
    if (briefState.status !== "done") return;
    threadBriefs.set((m) =>
      m.get(threadId) === briefState.brief ? m : new Map(m).set(threadId, briefState.brief),
    );
  }, [briefState, threadId]);

  // ───────────── the letter ─────────────
  const { identities, selfEmails } = mail;
  useEffect(() => {
    if (!data || messages.length === 0 || identities.length === 0) return;
    const of = identities.filter((i) => i.accountId === data.account._id);
    // The address they wrote to is the one that answers.
    const wrote = new Set(messages.flatMap((m) => [...m.to, ...m.cc].map((a) => a.email.toLowerCase())));
    const identity = of.find((i) => wrote.has(i.email.toLowerCase())) ?? of.find((i) => i.isDefault) ?? of[0];
    void letters.open(threadId, async () => {
      const fresh = composeFromThread("replyAll", {
        clientDraftId: newClientId(),
        threadId,
        subject: data.thread.subject,
        messages: data.messages,
        selfEmails,
        identityEmail: identity?.email ?? data.account.email,
      });
      // A draft begun in another program is the answer that was meant: it goes on here.
      const begun = data.messages.findLast((m) => m.isDraft);
      if (!begun) return fresh;
      try {
        const letter = await adoptInto(fresh, begun._id);
        replies.load(threadId, { text: letter.text, author: "you" });
        return letter;
      } catch (e) {
        showToast({ id: "draft", text: `Your draft could not be opened. ${errorText(e)}`, tone: "error" });
        return fresh;
      }
    });
  }, [data, messages, identities, selfEmails, threadId]);
  useEffect(() => {
    const save = () => void letters.flush(threadId);
    const sub = AppState.addEventListener("change", (s) => s !== "active" && save());
    return () => {
      sub.remove();
      save();
    };
  }, [threadId]);

  // ───────────── pictures from the web ─────────────
  const from = latest?.from?.email;
  const pref = useQuery(api.senderPrefs.get, from && mail.entitled ? { sender: from } : "skip");
  const setPref = useMutation(api.senderPrefs.set);
  const [once, setOnce] = useState(false);
  const all = Object.values(bodies) as BodyState[];
  const remoteImages = all.reduce((n, b) => n + (b.body?.remoteImageCount ?? 0), 0);
  const trackers = all.reduce((n, b) => n + (b.body?.trackersRemoved ?? 0), 0);
  const showImages = once || mail.prefs?.remoteImages === "proxy" || pref?.allowRemoteImages === true;

  const openFile = useCallback((messageId: string, partId: string) => {
    if (!worker) return;
    worker
      .createLink(messageId as Id<"messages">, partId)
      .then((l) => Linking.openURL(l.url))
      .catch((err) => showToast({ id: `file:${partId}`, text: errorText(err), tone: "error" }));
  }, []);

  return {
    /** `null`: there is no such conversation (any more). */
    data,
    thread: thread ?? page.rowOf(threadId),
    messages,
    latest,
    bodies,
    inlineImages,
    settled,
    retryBodies,
    bulk,
    brief,
    /** A reply is being written, or was, for this conversation. */
    prepares,
    writer,
    images: {
      count: remoteImages,
      shown: showImages,
      trackers,
      show: () => setOnce(true),
      always: () => {
        setOnce(true);
        if (from)
          void setPref({ sender: from, allowRemoteImages: true }).catch((e) =>
            showToast({ id: "images", text: errorText(e), tone: "error" }),
          );
      },
    },
    openFile,
  };
}
export type OpenConversation = ReturnType<typeof useConversation>;
