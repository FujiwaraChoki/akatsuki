// One conversation as the stage shows it: their message, your paper on top of it, and everything that opens from
// them. The run stacks these; a conversation opened from a list is one of them alone.
import { SYS } from "@akatsuki/mail-model";
import { useReply } from "@akatsuki/pilot/react";
import { router } from "expo-router";
import { type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import {
  type SharedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { mailtoConfirmation } from "../../src/vm/unsubscribe";
import { ConsentSheet } from "../kit/ConsentSheet";
import { ask as askFirst } from "../kit/confirm";
import { useKeyboard } from "../kit/keyboard";
import { LabelSheet } from "../kit/LabelSheet";
import { Menu, type MenuItem } from "../kit/Menu";
import { PeopleSheet } from "../kit/PeopleSheet";
import { TimeSheet, type TimeUse } from "../kit/TimeSheet";
import { callName } from "../logic/words";
import { complain, useFocusActions } from "../state/actions";
import { useConversation, useOnline } from "../state/conversation";
import { startForward } from "../state/forward";
import { useShown } from "../state/show";
import { replies } from "../state/stores";
import { MOTION, SPACE } from "../theme";
import { askOf, MessagePage } from "./Message";
import { LOW, Paper, type PaperHandle, PEEK } from "./Paper";
import { READ_BAR, ReadBar } from "./ReadBar";

/** The showcase sends one letter, not that of every card that comes to the front. */
let demoSent = false;

/** Where a page goes when it is dealt with: a sent letter up, later to the left, done to the right. */
export type Side = "up" | "left" | "right";

export interface CardHandle {
  menu(): void;
  send(): void;
  later(): void;
  done(): void;
  edit(): void;
  /** Leaves the editor; false when it was not open. */
  close(): boolean;
  byHand(): void;
  change(): void;
  choose(i: number): void;
  star(): void;
  label(): void;
  remind(): void;
  trash(): void;
  unread(): void;
  forward(): void;
  spam(): void;
}

export function Card({
  threadId,
  name,
  ask: known,
  mode,
  front,
  height,
  strip,
  bottom,
  x,
  lift,
  onLeave,
  onBack,
  menuGroups,
  ref,
}: {
  threadId: string;
  /** The name before the conversation is loaded: "Ravi". */
  name?: string;
  ask?: string | null;
  /** `decide`: a reply is expected. `read`: nothing is asked. `open`: opened on purpose, either may be true. */
  mode: "decide" | "read" | "open";
  front: boolean;
  height: number;
  /** What lies below the page: the edge of the next one. */
  strip: number;
  /** Between the paper and the end of the page. */
  bottom: number;
  x: SharedValue<number>;
  lift: SharedValue<number>;
  /** Called just before the conversation leaves the run. */
  onLeave: (side: Side) => void;
  /** It came back: Undo, or it could not be sent. */
  onBack?: () => void;
  menuGroups: readonly (readonly MenuItem[])[];
  ref?: Ref<CardHandle>;
}) {
  const conv = useConversation(threadId, { markRead: mode === "open" });
  const mail = useMail();
  const act = useFocusActions();
  const reply = useReply(replies, threadId);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const keyboard = useKeyboard();
  const online = useOnline();
  const paper = useRef<PaperHandle>(null);
  const low = useSharedValue(0);
  const [sheet, setSheet] = useState<"menu" | "label" | "people" | "consent" | null>(null);
  const [time, setTime] = useState<TimeUse | null>(null);
  const [full, setFull] = useState(false);
  const [answering, setAnswering] = useState(false);
  const { thread, sender } = conv;
  const who = sender ? callName(sender) : (name ?? "them");
  const top = insets.top + 56;

  // A reply is on the table when one is written, being written, or wanted.
  const paperShown =
    mode === "decide" ||
    answering ||
    // Everyone starts as the author of nothing; with a reply by Akatsuki behind it, the empty page was chosen.
    (reply.author === "you" && (reply.text.trim() !== "" || (reply.hasAkatsuki && !reply.sent))) ||
    (mode === "open" && (reply.text.trim() !== "" || reply.status === "writing" || reply.status === "error"));

  // ───────────── dealing with it ─────────────
  const back = useCallback(() => {
    lift.set(0);
    x.set(reduced ? 0 : withSpring(0, MOTION.spring));
    onBack?.();
  }, [lift, x, reduced, onBack]);

  const send = (sendAt?: number) => {
    if (!thread) return { kind: "letter", sentence: "The conversation is still loading." };
    return act.send(threadId, {
      thread,
      ...(sendAt !== undefined && { sendAt }),
      onGone: () => {
        paper.current?.close();
        if (!reduced) lift.set(withTiming(1, { duration: MOTION.base, easing: MOTION.leave }));
        onLeave("up");
      },
      onBack: back,
    });
  };
  const done = useCallback(() => {
    if (!thread) return;
    haptics.impact();
    onLeave("right");
    void act.done(thread, who).then((ok) => {
      if (!ok) back();
    });
  }, [thread, who, act, onLeave, back]);
  const pickTime = (at: number, use: TimeUse) => {
    setTime(null);
    if (!thread) return;
    if (use === "remind") act.remind(thread, who, at);
    else if (use === "send") {
      const hold = send(at);
      if (hold?.kind === "blank") setTimeout(() => paper.current?.fill(), 300);
      else if (hold) complain("send", hold.sentence);
    } else {
      onLeave("left");
      act.later(thread, who, at);
    }
  };
  const closeTime = () => {
    setTime(null);
    x.set(reduced ? 0 : withSpring(0, MOTION.spring));
  };
  const trash = () => {
    if (!thread) return;
    onLeave("right");
    void act.trash(thread).then((ok) => !ok && back());
  };
  const spam = () => {
    if (!thread) return;
    onLeave("right");
    void act.spam(thread).then((ok) => !ok && back());
  };
  const forward = () => {
    if (!thread) return;
    haptics.tick();
    startForward(thread, conv.messages, mail);
  };
  const answer = () => {
    haptics.tick();
    setAnswering(true);
    if (reply.text.trim()) return;
    if (conv.aiStatus === "ready" && conv.briefMode === "manual") {
      replies.begin(threadId);
      void conv.prepare().then((p) => p && replies.turnOff(threadId));
    } else if (conv.aiStatus !== "ready") setTimeout(() => paper.current?.edit(), 80);
  };

  const retry = () => {
    // The error is the brief's when there is nothing to repeat in the reply store.
    if (!replies.retry(threadId)) conv.retryBrief();
  };
  // Back online: what could not be written is written now.
  const wasOffline = useRef(!online);
  useEffect(() => {
    if (online && wasOffline.current && replies.get(threadId).status === "error") retry();
    wasOffline.current = !online;
  });

  useImperativeHandle(ref, () => ({
    menu: () => setSheet("menu"),
    send: () => {
      const hold = send();
      if (hold?.kind === "blank") paper.current?.fill();
      else if (hold) complain("send", hold.sentence);
    },
    later: () => setTime("later"),
    done,
    edit: () => (paperShown ? paper.current?.edit() : answer()),
    close: () => {
      if (full) paper.current?.close();
      return full;
    },
    byHand: () => {
      replies.writeMyself(threadId);
      paper.current?.edit();
    },
    change: () => paper.current?.fill(),
    choose: (i) => i < reply.stances.length && replies.choose(threadId, i),
    star: () => thread && void act.star(thread),
    label: () => setSheet("label"),
    remind: () => setTime("remind"),
    trash,
    unread: () => thread && void act.unread(thread),
    forward,
    spam,
  }));

  const ready = front && !!thread;
  useShown("menu", ready, () => setSheet("menu"));
  useShown("later", ready, () => setTime("later"));
  useShown("send-later", ready, () => setTime("send"));
  useShown("labels", ready, () => setSheet("label"));
  useShown("people", ready, () => setSheet("people"));
  useShown("consent", ready, () => setSheet("consent"));
  const written = ready && reply.status !== "writing";
  useShown("edit", written, () => paper.current?.edit(), 700);
  useShown("fields", written, () => paper.current?.fields(), 700);
  useShown(
    "sent",
    written && !demoSent,
    () => {
      demoSent = true;
      send();
    },
    700,
  );
  useShown("fill", written, () => paper.current?.fill(), 700);
  useShown(
    "byhand",
    written,
    () => {
      replies.writeMyself(threadId);
      paper.current?.edit();
    },
    700,
  );

  // ───────────── the page under the finger ─────────────
  const commit = useCallback(
    (side: "left" | "right") => {
      if (side === "right") done();
      else setTime("later");
    },
    [done],
  );
  const past = useSharedValue(false);
  const swipe = Gesture.Pan()
    .enabled(front && mode !== "open" && !full && !!thread)
    .activeOffsetX([-16, 16])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      x.set(e.translationX);
      const now = Math.abs(e.translationX) > 104;
      if (now !== past.get()) {
        past.set(now);
        scheduleOnRN(haptics.tick);
      }
    })
    .onEnd((e) => {
      const flick = Math.abs(e.velocityX) > 900 && Math.sign(e.velocityX) === Math.sign(e.translationX);
      const go = (past.get() && Math.sign(e.velocityX) !== -Math.sign(e.translationX)) || flick;
      past.set(false);
      if (!go) x.set(withSpring(0, MOTION.spring));
      else {
        // Later waits at the side for its time; Done goes on by itself.
        if (e.translationX < 0) x.set(withSpring(-120, MOTION.spring));
        scheduleOnRN(commit, e.translationX > 0 ? "right" : "left");
      }
    });

  // Reading on tucks the paper away; reading back brings it out again.
  const lastY = useRef(0);
  const onScroll = useCallback(
    (e: {
      nativeEvent: {
        contentOffset: { y: number };
        contentSize: { height: number };
        layoutMeasurement: { height: number };
      };
    }) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const y = Math.max(0, contentOffset.y);
      const end = contentSize.height - layoutMeasurement.height - y < 40;
      const by = y - lastY.current;
      if (Math.abs(by) < 6 && !end) return;
      lastY.current = y;
      const to = !end && y > 48 && by > 0 ? 1 : end || by < 0 ? 0 : null;
      if (to !== null && low.get() !== to) low.set(reduced ? to : withSpring(to, MOTION.spring));
    },
    [low, reduced],
  );

  // ───────────── the menu ─────────────
  const bodyHeaders = conv.last ? conv.bodyOf(conv.last._id)?.headers : undefined;
  const list = bodyHeaders?.listUnsubscribe;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `trash` is built from the values that are listed
  const items = useMemo(() => {
    if (!thread) return { quick: [] as MenuItem[], here: [] as MenuItem[] };
    const starred = thread.labelKeys.includes(SYS.starred);
    const inInbox = thread.labelKeys.includes(SYS.inbox);
    const quick: MenuItem[] = [
      {
        id: "star",
        label: starred ? "Starred" : "Star",
        icon: starred ? "starred" : "star",
        onPress: () => void act.star(thread),
      },
      { id: "label", label: "Label", icon: "tag", onPress: () => setSheet("label") },
      { id: "remind", label: "Remind", icon: "bell", onPress: () => setTime("remind") },
      { id: "trash", label: "Trash", icon: "trash", onPress: trash },
    ];
    const unsubscribe = () => {
      if (!list) return;
      if (list.oneClick && list.http) return act.unsubscribe(thread, "one_click_post");
      const ask = list.mailto ? mailtoConfirmation(list.mailto, sender?.email) : null;
      if (!ask) return complain("unsubscribe", "This list has no address to unsubscribe at.");
      confirm("Unsubscribe?", ask.message, "Unsubscribe", () => act.unsubscribe(thread, "mailto"));
    };
    const here: MenuItem[] = [
      { id: "forward", label: "Forward", icon: "pass", onPress: forward },
      ...(list
        ? [{ id: "unsubscribe", label: "Unsubscribe", icon: "close" as const, onPress: unsubscribe }]
        : []),
      ...(mode === "open" && !inInbox
        ? [
            {
              id: "inbox",
              label: "Move to inbox",
              icon: "mail" as const,
              onPress: () => void act.moveToInbox(thread),
            },
          ]
        : []),
      ...(mode === "open"
        ? [
            {
              id: "unread",
              label: "Mark as unread",
              icon: "unread" as const,
              onPress: () => void act.unread(thread),
            },
          ]
        : []),
      {
        id: "spam",
        label: "Report spam",
        icon: "spam",
        onPress: spam,
      },
      ...(sender
        ? [
            {
              id: "block",
              label: `Block ${who}`,
              icon: "block" as const,
              onPress: () =>
                confirm(
                  `Block ${sender.name?.trim() || sender.email}?`,
                  `This conversation and everything new from ${sender.email} goes to Trash. You can undo it in Settings.`,
                  "Block",
                  () => {
                    onLeave("right");
                    void act.block(thread, sender);
                  },
                ),
            },
          ]
        : []),
    ];
    return { quick, here };
  }, [thread, sender, who, list, act, mode, onLeave, back]);

  // The replies come last in the answer: once the first one starts, what they ask and by when is complete.
  const brief =
    conv.brief.status === "done" || (conv.brief.status === "running" && conv.brief.brief.replies.length > 0)
      ? conv.brief.brief
      : null;
  const ask = askOf(brief, Date.now(), mail.timeZone) ?? known ?? null;
  const covered = paperShown ? Math.max(LOW, PEEK) + bottom : READ_BAR + bottom;
  return (
    <View style={{ flex: 1 }}>
      <GestureDetector gesture={swipe}>
        <View
          style={{ flex: 1 }}
          accessibilityElementsHidden={full}
          importantForAccessibility={full ? "no-hide-descendants" : "auto"}
        >
          <MessagePage
            conv={conv}
            ask={ask}
            reading={
              !ask &&
              (conv.brief.status === "running" || (conv.briefMode === "auto" && conv.brief.status === "idle"))
            }
            top={top}
            bottom={covered}
            onPeople={() => setSheet("people")}
            onScroll={paperShown ? onScroll : undefined}
          />
        </View>
      </GestureDetector>
      {conv.missing ? null : paperShown ? (
        <Paper
          ref={paper}
          id={threadId}
          who={who}
          retry={retry}
          offline={!online}
          aiStatus={conv.aiStatus}
          egress={conv.egress}
          active={front}
          height={height}
          top={top - 4}
          bottom={bottom}
          strip={strip}
          low={low}
          lift={lift}
          keyboard={keyboard}
          onFull={setFull}
          onSend={() => send()}
          onSendLater={() => setTime("send")}
          onLater={() => setTime("later")}
          onDone={done}
          onTurnOn={() => setSheet("consent")}
        />
      ) : (
        <ReadBar
          bottom={bottom}
          ready={!!thread}
          inInbox={mode === "read" || !!thread?.labelKeys.includes(SYS.inbox)}
          onReply={answer}
          onLater={() => setTime("later")}
          onDone={done}
        />
      )}
      {front ? (
        <>
          <Menu
            open={sheet === "menu"}
            onClose={() => setSheet(null)}
            quick={items.quick}
            groups={[items.here, ...menuGroups]}
          />
          <TimeSheet use={time} who={who} onClose={closeTime} onPick={pickTime} />
          <LabelSheet
            threadId={threadId}
            open={sheet === "label"}
            onClose={() => setSheet(null)}
            onToggle={(labelId, add) => thread && act.label(thread, labelId, add)}
          />
          <PeopleSheet
            open={sheet === "people"}
            onClose={() => setSheet(null)}
            messages={conv.messages}
            mine={mail.selfEmails}
          />
          <ConsentSheet open={sheet === "consent"} onClose={() => setSheet(null)} />
        </>
      ) : null}
    </View>
  );
}

export const confirm = (title: string, text: string, go: string, then: () => void) =>
  askFirst({ title, text, go }, then);

/** The rows every menu ends with. */
export const placesMenu = (): MenuItem[] => [
  { id: "mail", label: "All mail", icon: "mail", onPress: () => router.push("/mail") },
  { id: "new", label: "New message", icon: "compose", onPress: () => router.push("/new") },
  { id: "settings", label: "Settings", icon: "gear", onPress: () => router.push("/settings") },
];
export const EDGE = SPACE.edge;
