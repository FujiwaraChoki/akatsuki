// One conversation with everything the stage needs: messages, bodies, the brief, and the reply, which is started here
// so that it is written before the conversation is on screen. The run mounts this for the people who come next
// (`Prepare`); mounting it twice costs nothing, the stores behind it run each request once.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { useMutation, useQuery } from "convex/react";
import { useNetworkState } from "expo-network";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type AiStatus, useAiEnv } from "../../src/lib/ai";
import { useInlineImages, useThreadBodies } from "../../src/lib/bodies";
import { newClientId } from "../../src/lib/ids";
import { useThreadBrief } from "../../src/lib/threadAi";
import { useThreadActions } from "../../src/state/actions";
import { useMail } from "../../src/state/mail";
import { composeFromThread } from "../../src/vm/compose";
import { adoptReply } from "./adopt";
import { briefs, letters, replies } from "./stores";

type Detail = NonNullable<(typeof api.mail.getThread)["_returnType"]>;
export type Message = Detail["messages"][number];
export type ThreadRow = Detail["thread"];

export function useOnline(): boolean {
  const net = useNetworkState();
  return net.isConnected !== false && net.isInternetReachable !== false;
}

export function useConversation(threadId: string, opts: { markRead?: boolean } = {}) {
  const mail = useMail();
  const ai = useAiEnv();
  const actions = useThreadActions();
  const data = useQuery(
    api.mail.getThread,
    mail.entitled && threadId ? { threadId: threadId as Id<"threads"> } : "skip",
  );
  const messages = useMemo(() => (data?.messages ?? []).filter((m) => !m.isDraft), [data?.messages]);
  const ids = useMemo(() => messages.map((m) => m._id as string), [messages]);
  const { bodies, retry: retryBodies } = useThreadBodies(
    threadId,
    ids,
    mail.prefs?.cacheBodiesOnDevice ?? true,
  );
  const inlineImages = useInlineImages(bodies);
  const bodyOf = useCallback((id: string) => bodies[id]?.body ?? null, [bodies]);
  const settled =
    ids.length > 0 && ids.every((id) => bodies[id]?.state === "ready" || bodies[id]?.state === "error");
  const forBrief = useMemo(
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
  const brief = useThreadBrief({
    threadId,
    messages: forBrief,
    bodyOf,
    bodiesSettled: settled,
    triage: data?.thread.triage ?? null,
  });

  // ───────────── the reply ─────────────
  const status: AiStatus = ai.quickStatus("thread_brief");
  const kind = brief.mode.kind;
  const wantsReply = kind === "auto" && brief.mode.replies;
  useEffect(() => {
    if (status === "loading" || !data) return;
    if (status !== "ready") replies.turnOff(threadId);
    else if (wantsReply) replies.begin(threadId);
  }, [threadId, status, wantsReply, data]);
  useEffect(() => {
    if (!brief.stamp || status !== "ready") return;
    replies.seed(threadId, brief.stamp, brief.state, { sender: ai.userName });
    if (brief.state.status !== "done") return;
    const found = brief.state.brief;
    briefs.set((m) => (m.get(threadId) === found ? m : new Map(m).set(threadId, found)));
  }, [threadId, brief.stamp, brief.state, status, ai.userName]);

  // ───────────── who it goes to ─────────────
  const last = messages[messages.length - 1];
  useEffect(() => {
    if (!data || !last || mail.identities.length === 0) return;
    const mine =
      mail.identities.find((i) => i.accountId === data.account._id && i.isDefault) ??
      mail.identities.find((i) => i.accountId === data.account._id);
    letters.open(
      threadId,
      // Everyone who was part of the last message stays part of the answer; the paper says so when it is several.
      composeFromThread("replyAll", {
        clientDraftId: newClientId(),
        threadId,
        subject: data.thread.subject,
        messages: data.messages,
        selfEmails: mail.selfEmails,
        identityEmail: mine?.email ?? data.account.email,
      }),
    );
  }, [threadId, data, last, mail.identities, mail.selfEmails]);
  // An answer begun on another device is on the paper here too.
  useEffect(() => {
    if (data?.messages.some((m) => m.isDraft) && last) void adoptReply(data);
  }, [data, last]);

  // ───────────── the sender ─────────────
  const sender = useMemo(
    () => [...messages].reverse().find((m) => !m.isOutbound)?.from ?? last?.from ?? null,
    [messages, last],
  );
  const pref = useQuery(api.senderPrefs.get, sender && mail.entitled ? { sender: sender.email } : "skip");
  const setPref = useMutation(api.senderPrefs.set);
  const [imagesNow, setImagesNow] = useState(false);
  const showImages = imagesNow || mail.prefs?.remoteImages === "proxy" || pref?.allowRemoteImages === true;

  // Opening a conversation on purpose marks it read; in the run it stays unread until it is handled.
  const marked = useRef(false);
  const thread = data?.thread;
  useEffect(() => {
    if (!opts.markRead || !thread || marked.current) return;
    marked.current = true;
    if (thread.labelKeys.includes(SYS.unread))
      void actions.run("markRead", [{ _id: thread._id, accountId: thread.accountId }], { undo: false });
  }, [opts.markRead, thread, actions]);

  return {
    threadId,
    loading: data === undefined,
    missing: data === null,
    thread,
    account: data?.account,
    messages,
    last,
    sender,
    pref: pref ?? null,
    setPref,
    bodies,
    retryBodies,
    bodyOf,
    inlineImages,
    showImages,
    allowImages: useCallback(
      (always: boolean) => {
        setImagesNow(true);
        if (always && sender)
          setPref({ sender: sender.email, allowRemoteImages: true }).catch(() => setImagesNow(true));
      },
      [sender, setPref],
    ),
    brief: brief.state,
    briefMode: kind,
    retryBrief: brief.retry,
    prepare: brief.prepare,
    aiStatus: status,
    egress: ai.egress("thread_brief"),
  };
}
export type Conversation = ReturnType<typeof useConversation>;
