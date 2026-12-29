// A conversation, opened out of its sentence: what they wrote quieter, your answer in full ink, already there. One line
// changes it, one button sends it.
import { SYS } from "@akatsuki/mail-model";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import Animated, {
  interpolate,
  LinearTransition,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import * as haptics from "../../src/lib/haptics";
import { useShortcuts } from "../../src/state/keyboard";
import { useMail } from "../../src/state/mail";
import { mailtoConfirmation } from "../../src/vm/unsubscribe";
import { useStaged } from "../logic/demo";
import { takeOver } from "../logic/handover";
import { growFrom, headingOf, originOf, sentenceFor } from "../logic/heading";
import { curly } from "../logic/journal";
import { usePageState } from "../logic/PageProvider";
import {
  type Addr,
  capitalize,
  cleanSubject,
  countOf,
  findBlanks,
  firstNameOf,
  missingSentence,
  nameOf,
  personOf,
  stop,
  untilPhrase,
  wallToUtc,
} from "../logic/pilot";
import { formatted, laidOut } from "../logic/plainText";
import { replies } from "../logic/state";
import { useActs } from "../logic/useActs";
import { useCommand } from "../logic/useCommand";
import { type OpenConversation, useConversation } from "../logic/useConversation";
import { useLetter } from "../logic/useLetter";
import { useSend } from "../logic/useSend";
import { ActionLeaf } from "../parts/ActionLeaf";
import { Appear } from "../parts/Appear";
import { Button } from "../parts/Button";
import { CommandLine, LINE_ROOM } from "../parts/CommandLine";
import { ComposeKeys } from "../parts/ComposeKeys";
import { Edge } from "../parts/Edge";
import type { EditorHandle } from "../parts/Editor";
import { useCaretInView, useKeyboardInset } from "../parts/keyboard";
import { LabelLeaf, MoveLeaf } from "../parts/LabelLeaf";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { LetterText } from "../parts/LetterText";
import { Message } from "../parts/Message";
import { PeopleLeaf } from "../parts/PeopleLeaf";
import { PersonLeaf } from "../parts/PersonLeaf";
import { Reader } from "../parts/Reader";
import { TimeLeaf } from "../parts/TimeLeaf";
import { Inline, Type, Word } from "../parts/Type";
import { HEAD_TOP, Unfold, Unfolded, useFolding } from "../parts/Unfold";
import { MARGIN, MEASURE, MOTION } from "../theme";

/** How far a pull past the top has to go to fold the sheet. */
const PULL = 76;

export function Conversation() {
  const { threadId = "" } = useLocalSearchParams<{ threadId: string }>();
  // Another conversation is another sheet, with nothing of the last one on it.
  return <Sheet key={threadId} threadId={threadId} />;
}

function Sheet({ threadId }: { threadId: string }) {
  const [origin] = useState(() => originOf(threadId));
  return (
    <Unfold origin={origin} onFold={() => growFrom(null)}>
      <Open threadId={threadId} grownFrom={origin?.text ?? null} />
    </Unfold>
  );
}

function Open({ threadId, grownFrom }: { threadId: string; grownFrom: string | null }) {
  const mail = useMail();
  const page = usePageState();
  const insets = useSafeAreaInsets();
  const leaf = useLeaf();
  const { fold } = useFolding();
  const keyboard = useKeyboardInset();
  const staged = useStaged();
  const acts = useActs();
  const send = useSend(acts);
  const c = useConversation(threadId);
  const letter = useLetter(threadId);
  const editor = useRef<EditorHandle>(null);
  const [editing, setEditing] = useState(false);
  const [earlier, setEarlier] = useState(staged.read === "all");
  const [asSent, setAsSent] = useState(false);
  const { reply: r } = letter;
  const { thread, latest, bulk } = c;
  const me = mail.selfEmails;
  const now = page.now;
  const timeZone = mail.timeZone;

  // ───────────── what it opens with ─────────────
  // Decided once: what the page learns meanwhile must not move a letter that is being read.
  const heading = useRef<string | null>(grownFrom);
  if (heading.current === null && thread && !page.loading)
    heading.current = curly(
      headingOf(page.ai === "written" ? sentenceFor(page.page, threadId) : null, thread.subject),
    );
  const title = heading.current ?? (thread ? cleanSubject(thread.subject) : "");
  const subject = thread ? cleanSubject(thread.subject) : "";

  // ───────────── the line ─────────────
  const people = useMemo(() => {
    const seen = new Map<string, Addr>();
    for (const m of [...c.messages].reverse())
      for (const a of [...(m.from ? [m.from] : []), ...m.to, ...m.cc]) {
        const k = a.email.toLowerCase();
        if (!me.has(k) && !seen.has(k)) seen.set(k, a);
      }
    return [...seen.values()];
  }, [c.messages, me]);
  const { revise, off } = c.writer;
  const say = useCallback(
    (instruction: string) => {
      haptics.tick();
      void revise(threadId, instruction);
      if (off) setTimeout(() => editor.current?.focus(), 80);
    },
    [revise, off, threadId],
  );
  const sendAt = (initial: number | null) =>
    leaf.open(<TimeLeaf purpose="send" note={subject} initial={initial} onPick={(at) => void go(at)} />, {
      label: "Send later",
    });
  const command = useCommand(acts, {
    open: { threadId, people },
    revise: say,
    onLeft: fold,
    onSend: (at) => sendAt(at),
  });
  // What the line on the page asked for: the conversation opens and the answer is already changing.
  const [others, setOthers] = useState<readonly string[]>([]);
  const handed = useRef(false);
  const loaded = !!c.data && !!letter.state && c.settled;
  useEffect(() => {
    if (!loaded || handed.current) return;
    handed.current = true;
    const h = takeOver(threadId);
    if (!h) return;
    setOthers(h.or);
    say(h.say);
  }, [loaded, threadId, say]);

  // ───────────── sending ─────────────
  const blank = r.author === "akatsuki" ? findBlanks(r.text)[0] : undefined;
  const go = (at?: number) => {
    if (blank) {
      haptics.warning();
      return editor.current?.fill();
    }
    if (letter.state && letter.state.to.length + letter.state.cc.length + letter.state.bcc.length === 0)
      return leaf.open(<PeopleLeaf letterKey={threadId} />, { label: "Who gets it" });
    const problem = send(threadId, { row: thread ?? null, ...(at !== undefined ? { at } : {}) });
    if (problem) return command.show({ kind: "nothing", title: problem });
    fold();
  };

  const act = (run: () => void) => {
    run();
    fold();
  };
  const inbox = thread?.labelKeys.includes(SYS.inbox) ?? false;
  const later = () =>
    thread &&
    leaf.open(
      <TimeLeaf purpose="later" note={subject} onPick={(at) => act(() => acts.later([thread], at))} />,
      { label: "Later" },
    );
  const archive = () => thread && act(() => void acts.archive([thread]));

  const body = latest ? c.bodies[latest._id as string]?.body : null;
  const unsubscribe = body?.headers.listUnsubscribe ?? null;
  const askUnsubscribe = () => {
    if (!thread || !unsubscribe) return;
    if (unsubscribe.oneClick && unsubscribe.http) return acts.unsubscribe(thread, "one_click_post");
    if (unsubscribe.mailto) {
      const q = mailtoConfirmation(unsubscribe.mailto, latest?.from?.email);
      if (!q) return;
      return leaf.open(
        <LeafBody title={q.foreign ? "Check the address" : "Unsubscribe by mail"}>
          <Type style={{ marginBottom: 8 }}>{q.message}</Type>
          <LeafLine
            title="Send it"
            onPress={() => {
              leaf.close();
              acts.unsubscribe(thread, "mailto");
            }}
          />
          <LeafLine title="Cancel" ink="faint" onPress={leaf.close} />
        </LeafBody>,
        { label: "Unsubscribe" },
      );
    }
    if (unsubscribe.http) void Linking.openURL(unsubscribe.http).catch(() => {});
  };
  const laid = bulk && laidOut(body);
  const reading = asSent || laid;
  const more = () =>
    thread &&
    leaf.open(
      <ActionLeaf
        row={thread}
        acts={acts}
        first
        title={nameOf(personOf(thread, me))}
        onLeft={fold}
        extra={[
          ...(unsubscribe ? [{ title: "Unsubscribe", onPress: askUnsubscribe }] : []),
          ...(formatted(body) && !laid
            ? [
                {
                  title: asSent ? "Show as text" : "Show as it was sent",
                  onPress: () => setAsSent((x) => !x),
                },
              ]
            : []),
          {
            title: "Forward",
            onPress: () => router.navigate({ pathname: "/compose", params: { forward: threadId } }),
          },
        ]}
      />,
      { label: "Actions" },
    );
  const person = (who: Addr) =>
    leaf.open(
      <PersonLeaf
        person={who}
        threadId={threadId}
        onOpen={(id) => {
          growFrom(null);
          router.replace({ pathname: "/thread/[threadId]", params: { threadId: id } });
        }}
      />,
      { label: nameOf(who) },
    );

  useShortcuts("thread", {
    "nav.back": fold,
    "thread.archive": () => archive(),
    "thread.snooze": () => later(),
    // After the key itself: it is not the first letter of the answer.
    "thread.reply": () => void setTimeout(() => editor.current?.focus()),
    "thread.trash": () => thread && act(() => void acts.trash([thread])),
    "thread.spam": () => thread && act(() => void acts.spam([thread])),
    "thread.star": () =>
      thread && acts.mark(thread.labelKeys.includes(SYS.starred) ? "unstar" : "star", [thread]),
    "thread.toggleRead": () => thread && act(() => acts.mark("markUnread", [thread])),
    "thread.remind": () =>
      thread &&
      leaf.open(
        <TimeLeaf purpose="remind" note={subject} onPick={(at) => void acts.remind([thread], at)} />,
        {
          label: "Remind me",
        },
      ),
    "thread.label": () => thread && leaf.open(<LabelLeaf rows={[thread]} acts={acts} />, { label: "Labels" }),
    "thread.move": () =>
      thread &&
      leaf.open(<MoveLeaf rows={[thread]} acts={acts} onLeft={fold} />, { label: "Move to a folder" }),
    "thread.forward": () => router.navigate({ pathname: "/compose", params: { forward: threadId } }),
  });

  // Demo builds: states for photographs.
  const stagedOnce = useRef(false);
  useEffect(() => {
    if (
      !loaded ||
      stagedOnce.current ||
      r.status === "writing" ||
      !(staged.leaf || staged.write || staged.focus || staged.images || staged.send)
    )
      return;
    stagedOnce.current = true;
    if (staged.images === "1") c.images.show();
    if (staged.write === "mine") replies.writeMyself(threadId);
    if (staged.focus === "1") setTimeout(() => editor.current?.fill(), 400);
    if (staged.send === "1") go();
    if (staged.leaf === "later") later();
    if (staged.leaf === "more") more();
    if (staged.leaf === "people") leaf.open(<PeopleLeaf letterKey={threadId} />);
    if (staged.leaf === "person" && latest?.from) person(latest.from);
    if (staged.leaf === "send") sendAt(null);
    if (staged.leaf === "label" && thread) leaf.open(<LabelLeaf rows={[thread]} acts={acts} />);
  });

  // ───────────── scrolling, and the pull that folds it ─────────────
  const list = useAnimatedRef<Animated.ScrollView>();
  const y = useSharedValue(0);
  const onCaret = useCaretInView(list, y);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      if (e.contentOffset.y < -PULL !== y.value < -PULL) scheduleOnRN(haptics.tick);
      y.value = e.contentOffset.y;
    },
    onEndDrag: (e) => {
      if (e.contentOffset.y < -PULL) scheduleOnRN(fold);
    },
  });
  const cover = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [2, 18], [0, 1], "clamp") }));
  const small = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [70, 110], [0, 1], "clamp") }));

  const missing = c.data === null;
  const answering = !bulk || r.text.trim() !== "" || r.status === "writing" || editing;
  const holds = r.text.trim() !== "" || letter.files.length > 0;
  // After one's own letter, the person to write to is who it went to.
  const whom =
    latest?.from && !mail.selfEmails.has(latest.from.email.toLowerCase()) ? latest.from : latest?.to[0];
  const from = whom ? firstNameOf(whom) : "them";
  const before = c.messages.slice(0, -1);
  const due = c.brief.state.status === "done" ? c.brief.state.brief.deadlines.find((d) => d.due) : undefined;
  const dueAt = due?.due ? dayAt(due.due, timeZone) : null;

  const failed = answering && r.status === "error" && !holds;
  const again = () => {
    haptics.tick();
    if (!replies.retry(threadId)) c.brief.retry();
  };
  const byHand = () => {
    replies.writeMyself(threadId);
    setTimeout(() => editor.current?.focus(), 60);
  };

  const beside = holds ? (
    <Button
      title={blank ? (missingSentence([blank]) ?? "").replace(/ before you send\.$/, "") : "Send"}
      hint={blank ? "Send waits for this" : "Hold to send it later"}
      disabled={r.status === "writing" || (page.offline && !blank)}
      onPress={() => go()}
      onLongPress={() => {
        if (blank) return editor.current?.fill();
        haptics.impact();
        sendAt(null);
      }}
    />
  ) : failed ? (
    page.offline || !r.error?.retryable ? (
      <Button title="Write it myself" onPress={byHand} />
    ) : (
      <Button title="Try again" onPress={again} />
    )
  ) : r.status === "writing" || editing || (r.author === "you" && !off && !bulk) ? (
    // Also under an empty letter one writes oneself: another button must not stand where Send stood a moment ago.
    <Button title="Send" disabled onPress={() => {}} />
  ) : off && !bulk ? (
    // Nothing is written yet, and the letter may be below the fold.
    <Button title="Answer" onPress={() => editor.current?.focus()} />
  ) : inbox ? (
    <Button title="Archive" onPress={archive} />
  ) : null;

  const top = (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, top: 0, alignItems: "center" }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: MEASURE,
          flexDirection: "row",
          justifyContent: "space-between",
          paddingTop: insets.top + 4,
          paddingHorizontal: MARGIN,
        }}
      >
        <Word onPress={fold} accessibilityLabel="Back to today">
          Today
        </Word>
        {thread ? <Word onPress={more}>More</Word> : null}
      </View>
    </View>
  );

  const head = (
    <>
      <Type as="page" accessibilityRole="header" numberOfLines={reading ? 3 : undefined}>
        {title}
      </Type>
      <Unfolded>
        {title === subject && before.length === 0 ? null : (
          <Type as="note" ink="faint" numberOfLines={3} style={{ paddingTop: 8 }}>
            {title !== subject && subject ? `${subject}${before.length > 0 ? ".  " : ""}` : ""}
            {before.length > 0 && !reading ? (
              <Inline
                ink="soft"
                accessibilityRole="button"
                accessibilityState={{ expanded: earlier }}
                onPress={() => setEarlier((x) => !x)}
              >
                {earlier
                  ? "Hide what came before"
                  : capitalize(countOf(before.length, "earlier letter", "earlier letters"))}
              </Inline>
            ) : null}
          </Type>
        )}
      </Unfolded>
    </>
  );

  return (
    <View style={{ flex: 1 }}>
      {editing ? <ComposeKeys send={() => void go()} later={() => sendAt(null)} out={fold} /> : null}
      {missing ? (
        <View style={{ paddingTop: insets.top + HEAD_TOP, paddingHorizontal: MARGIN }}>
          <Type as="page">This conversation is not here any more.</Type>
          <Type ink="faint" style={{ paddingTop: 8 }}>
            It was deleted, or it belongs to a mailbox that is not connected.
          </Type>
        </View>
      ) : reading ? (
        <View
          style={{
            flex: 1,
            width: "100%",
            maxWidth: MEASURE + 120,
            alignSelf: "center",
            paddingTop: insets.top + HEAD_TOP,
          }}
        >
          <View style={{ paddingHorizontal: MARGIN }}>{head}</View>
          <Unfolded style={{ flex: 1, paddingTop: 10 }}>
            <View style={{ paddingHorizontal: MARGIN, paddingBottom: 12, gap: 2 }}>
              <Facts
                c={c}
                onUnsubscribe={unsubscribe ? askUnsubscribe : undefined}
                name={nameOf(latest?.from)}
              />
              {asSent && !laid ? (
                <Word as="note" ink="soft" onPress={() => setAsSent(false)}>
                  Back to the text and your answer
                </Word>
              ) : null}
            </View>
            <Reader c={c} timeZone={timeZone} />
            <View style={{ height: insets.bottom + LINE_ROOM - 24 }} />
          </Unfolded>
        </View>
      ) : (
        <Animated.ScrollView
          ref={list}
          onScroll={onScroll}
          scrollEventThrottle={16}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={{
            paddingTop: insets.top + HEAD_TOP,
            paddingBottom: (keyboard.open > 0 ? keyboard.open : insets.bottom) + LINE_ROOM + 16,
          }}
        >
          <View style={{ width: "100%", maxWidth: MEASURE, alignSelf: "center", paddingHorizontal: MARGIN }}>
            {head}
            <Unfolded style={{ paddingTop: 22 }}>
              {earlier && before.length > 0 ? (
                <Appear duration={MOTION.turn} style={{ gap: 28, paddingBottom: 28 }}>
                  {before.map((m) => (
                    <Message
                      key={m._id}
                      c={c}
                      message={m}
                      now={now}
                      timeZone={timeZone}
                      mine={me}
                      onPerson={person}
                    />
                  ))}
                </Appear>
              ) : null}
              <Animated.View layout={LinearTransition.duration(MOTION.turn)}>
                {latest ? (
                  <Message
                    key={latest._id}
                    c={c}
                    message={latest}
                    now={now}
                    timeZone={timeZone}
                    mine={me}
                    cut={c.prepares && staged.read !== "all"}
                    quoted={before.length === 0}
                    onPerson={person}
                  />
                ) : null}
                <Facts c={c} onUnsubscribe={bulk && unsubscribe ? askUnsubscribe : undefined} />
                {due && dueAt !== null && thread ? (
                  <Type as="note" ink="faint" style={{ paddingTop: 10 }}>
                    <Inline
                      ink="soft"
                      accessibilityHint="Reminds you of it"
                      onPress={() =>
                        leaf.open(
                          <TimeLeaf
                            purpose="remind"
                            note={due.text}
                            onPick={(at) => void acts.remind([thread], at, due.text)}
                          />,
                          { label: "Remind me" },
                        )
                      }
                    >
                      {`Due ${dueAt <= now ? "today" : untilPhrase(dueAt, now, timeZone)}`}
                    </Inline>
                    {`. ${curly(stop(due.text))}`}
                  </Type>
                ) : null}
              </Animated.View>

              {others.length > 0 ? (
                <Type as="note" ink="faint" style={{ paddingTop: 10 }}>
                  {`There is more than one conversation with ${from}. `}
                  <Inline
                    ink="full"
                    onPress={() => {
                      const id = others[0];
                      growFrom(null);
                      if (id) router.replace({ pathname: "/thread/[threadId]", params: { threadId: id } });
                    }}
                  >
                    Open the other one
                  </Inline>
                </Type>
              ) : null}

              {answering && letter.state ? (
                <View style={{ paddingTop: 24 }}>
                  <LetterText
                    letter={letter}
                    editor={editor}
                    placeholder={`Write to ${from}`}
                    egress={c.prepares || r.hasAkatsuki ? c.writer.egress : null}
                    onRetry={again}
                    onFocusChange={setEditing}
                    onCaret={onCaret}
                    room={175}
                    // Not under a letter one writes oneself: they are under More, and the row stays one line.
                    words={
                      r.author === "you" && holds
                        ? []
                        : [
                            { title: "Later", onPress: later },
                            ...((holds || off) && inbox ? [{ title: "Archive", onPress: archive }] : []),
                          ]
                    }
                  />
                </View>
              ) : null}
              {page.offline ? (
                <Type as="note" ink="faint" style={{ paddingTop: 10 }}>
                  {`${r.error ? "" : "No connection. "}What you write is kept on this phone and can go when you are back.`}
                </Type>
              ) : null}
            </Unfolded>
          </View>
        </Animated.ScrollView>
      )}

      <Edge style={reading ? { opacity: 0 } : cover} height={insets.top + 48}>
        <Animated.View
          pointerEvents="none"
          style={[{ height: 44, justifyContent: "center", paddingHorizontal: 90 }, small]}
        >
          <Type as="note" ink="soft" numberOfLines={1}>
            {nameOf(latest?.from)}
          </Type>
        </Animated.View>
      </Edge>
      <Unfolded style={{ position: "absolute", left: 0, right: 0, top: 0 }}>{top}</Unfolded>
      {missing ? null : (
        <CommandLine
          command={command}
          placeholder={
            holds && !off
              ? "Say it differently"
              : holds
                ? "Tell Akatsuki what to do"
                : `Tell ${bulk ? "Akatsuki what to do" : `${from} something`}`
          }
          examples={
            holds
              ? off
                ? ["Send it on Monday", "Remind me on Friday", "Archive this"]
                : ["Shorter", "Warmer", "Ask for a call instead", "Archive this"]
              : [`Tell ${from} thank you`, "Remind me on Monday", "Archive this"]
          }
          beside={beside}
          initial={{ text: staged.line, focus: staged.focus === "line" }}
        />
      )}
    </View>
  );
}

/** Pictures that were held back, trackers that were taken out, and the way off a list: small facts, one line each. */
function Facts({
  c,
  name,
  onUnsubscribe,
}: {
  c: OpenConversation;
  name?: string;
  onUnsubscribe?: () => void;
}) {
  const { images } = c;
  const held = images.count > 0 && !images.shown;
  if (!held && images.trackers === 0 && !name && !onUnsubscribe) return null;
  return (
    <View style={{ paddingTop: name ? 0 : 10, gap: 6 }}>
      {name || onUnsubscribe ? (
        <Type as="note" ink="faint">
          {name ? `${name}${onUnsubscribe ? ". " : ""}` : ""}
          {onUnsubscribe ? (
            <Inline ink="soft" onPress={onUnsubscribe}>
              Unsubscribe
            </Inline>
          ) : null}
        </Type>
      ) : null}
      {held ? (
        <Type as="note" ink="faint">
          {"Pictures from the web were held back. "}
          <Inline ink="full" onPress={images.show}>
            Show them
          </Inline>
          {", or "}
          <Inline ink="full" onPress={images.always}>
            always from this sender
          </Inline>
          .
        </Type>
      ) : null}
      {images.trackers > 0 ? (
        <Type as="note" ink="faint">
          {`${capitalize(countOf(images.trackers, "tracker was", "trackers were"))} removed.`}
        </Type>
      ) : null}
    </View>
  );
}

/** 08:00 of a day written YYYY-MM-DD. */
function dayAt(day: string, timeZone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? wallToUtc(Number(m[1]), Number(m[2]), Number(m[3]), 8, 0, timeZone) : null;
}
