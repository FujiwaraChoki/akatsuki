// The sheet with your words, docked under the thumb. Three heights: low while a long message is read, peek with the
// first lines and Send, full to edit. Swiping it sideways turns to the next of the three replies; dragging it up opens
// it; everything a swipe does has a word or a button as well. Send never happens by swiping.
import { findBlanks, type Stance } from "@akatsuki/pilot";
import { useReply } from "@akatsuki/pilot/react";
import { LinearGradient } from "expo-linear-gradient";
import { type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  Platform,
  Pressable,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  FadeIn,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import * as haptics from "../../src/lib/haptics";
import { AddSheet } from "../kit/AddSheet";
import { fieldStyle, GoButton, IconButton, TextAction } from "../kit/Button";
import { clear, VEIL, Veil } from "../kit/Fade";
import type { useKeyboard } from "../kit/keyboard";
import { Grabber } from "../kit/Sheet";
import { Txt } from "../kit/Txt";
import { recipients } from "../logic/words";
import type { Conversation } from "../state/conversation";
import { EXAMPLE_CHANGE, useShown } from "../state/show";
import { replies } from "../state/stores";
import { useTemplates } from "../state/templates";
import { useWriter } from "../state/writer";
import { MOTION, RADIUS, SPACE, TYPE, useFocus } from "../theme";
import { ChangeBar, type ChangeBarHandle } from "./ChangeBar";
import { Fields, Files, useLetter } from "./Fields";
import { type Pieces, ReplyText } from "./ReplyText";
import { StanceNames } from "./Stances";

const LINES = 6;
const TEXT = LINES * TYPE.body.lineHeight;
const NAMES = 44;
const CHANGE = 48 + 8;
const ACTIONS = 52 + 8;
/** Grabber, names, text, change line, buttons. */
export const PEEK = 20 + NAMES + TEXT + 10 + CHANGE + ACTIONS;
export const LOW = 20 + TYPE.body.lineHeight + 14 + ACTIONS;
const TO = 32;

export interface PaperHandle {
  edit(): void;
  close(): void;
  /** Puts the caret where the missing word goes. */
  fill(): void;
  /** Shows who it goes to. */
  fields(): void;
}

export function Paper({
  id,
  who,
  retry,
  offline = false,
  aiStatus,
  egress,
  active,
  height,
  top,
  bottom,
  strip,
  low,
  lift,
  keyboard,
  onFull,
  onSend,
  onSendLater,
  onLater,
  onDone,
  onTurnOn,
  fresh = false,
  onClose,
  ref,
}: {
  /** The key in the reply store: the conversation. */
  id: string;
  /** "Ravi". */
  who: string;
  /** Asks for the written reply again after it failed. */
  retry: () => void;
  offline?: boolean;
  aiStatus: Conversation["aiStatus"];
  egress: string | null;
  /** In front: only then does it take the keyboard and speak. */
  active: boolean;
  /** Of the page it lies on. */
  height: number;
  /** How far up it may go. */
  top: number;
  bottom: number;
  /** What is below the page on this screen; the keyboard covers that first. */
  strip: number;
  low: SharedValue<number>;
  /** 0 to 1 while it leaves with its letter. */
  lift: SharedValue<number>;
  keyboard: ReturnType<typeof useKeyboard>;
  onFull?: (full: boolean) => void;
  /** Presses Send. Returns a sentence when something holds it, and which part to show. */
  onSend: () => { kind: string; sentence: string } | null;
  onSendLater: () => void;
  onLater: () => void;
  onDone: () => void;
  onTurnOn: () => void;
  /** A new letter: always at full height, with its fields in sight; `onClose` puts it away. */
  fresh?: boolean;
  onClose?: () => void;
  ref?: Ref<PaperHandle>;
}) {
  const { c } = useFocus();
  const { width: screen, fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  // A letter that was sent is gone from the stores at once; the sheet that leaves still has its words on it.
  const live = { reply: useReply(replies, id), letter: useLetter(id) };
  const kept = useRef(live);
  if (!live.reply.sent) kept.current = live;
  const { reply, letter } = live.reply.sent && kept.current.reply.text ? kept.current : live;
  const writer = useWriter();
  const templates = useTemplates(id);
  const width = screen - SPACE.inset * 2;

  const [full, setFull] = useState(fresh);
  // The editor comes in once the sheet stands still: iOS scrolls a text view that is born small and never scrolls it
  // back. Until then the same words are plain text. Whoever asked for the keyboard gets the editor at once.
  const [settled, setSettled] = useState(fresh);
  const [typing, setTyping] = useState(false);
  const [asking, setAsking] = useState(false);
  const [fields, setFields] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [fill, setFill] = useState({ value: "", at: null as number | null });
  /** After a change: the text up to the first new word, to find out how far down that is. */
  const [found, setFound] = useState<{ of: string; before: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const caret = useRef<{ start: number; end: number } | null>(null);
  const input = useRef<TextInputInstance>(null);
  const bar = useRef<ChangeBarHandle>(null);

  const yours = reply.author === "you";
  // Nobody asked Akatsuki yet is not the same as being off: then "Say what to answer" is there.
  const off = reply.status === "off" && aiStatus !== "ready";
  const blankPage = reply.status === "off" && !off;
  const writing = reply.status === "writing";
  const failed = reply.status === "error" && !reply.text.trim();
  const everyone = letter ? [...letter.to, ...letter.cc, ...letter.bcc] : [];
  const several = everyone.length > 1;
  const blanks = useMemo(
    () => (reply.author === "akatsuki" && !writing ? findBlanks(reply.text) : []),
    [reply.author, writing, reply.text],
  );
  const blank = blanks.find((b) => b.start === fill.at) ?? blanks[0] ?? null;
  // Their message can go on by itself; everything else needs words.
  const bare = !!letter?.forwardOfMessageId;
  const held = writing || blanks.length > 0 || (!reply.text.trim() && !bare);

  // A problem that was shown is gone as soon as anything about the letter changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the letter and the text are the triggers
  useEffect(() => setProblem(null), [reply.text, letter]);

  // ───────────── heights ─────────────
  const open = useSharedValue(fresh ? 1 : 0);
  const from = useSharedValue(0);
  const settle = useCallback(
    (to: number) => {
      "worklet";
      return reduced ? withTiming(to, { duration: 1 }) : withSpring(to, MOTION.spring);
    },
    [reduced],
  );
  // Nothing is written: the paper takes only what it needs, and their message gets the rest.
  const empty = off || blankPage || yours || failed ? !reply.text.trim() : false;
  const lines = failed ? (offline ? 3 : (reply.error?.message ?? "").length > 40 ? 5 : 4) : empty ? 2 : LINES;
  const nameRow = fresh || empty ? 10 : full && yours ? 14 : NAMES;
  // Larger text gets more room, as far as their message can spare it.
  const larger = lines * TYPE.body.lineHeight * (Math.min(Math.max(fontScale, 1), 1.4) - 1);
  const peekTo =
    PEEK + larger + (several ? TO : 0) - (LINES - lines) * TYPE.body.lineHeight - (NAMES - nameRow);
  const peek = useSharedValue(peekTo);
  const nameHeight = useSharedValue(nameRow);
  useEffect(() => {
    peek.set(settle(peekTo));
    nameHeight.set(settle(nameRow));
  }, [peek, peekTo, nameHeight, nameRow, settle]);
  const go = useCallback(
    (next: boolean) => {
      if (fresh && !next) {
        open.set(settle(1));
        onClose?.();
        return;
      }
      setFull(next);
      onFull?.(next);
      open.set(settle(next ? 1 : 0));
      if (next) low.set(settle(0));
      else {
        setFields(false);
        Keyboard.dismiss();
      }
    },
    [open, low, settle, onFull, fresh, onClose],
  );
  useEffect(() => {
    if (fresh) return;
    if (!full) return setSettled(false);
    const t = setTimeout(() => setSettled(true), 420);
    return () => clearTimeout(t);
  }, [full, fresh]);
  const edit = useCallback(() => {
    if (writing) return;
    setSettled(true);
    go(true);
    setTimeout(() => input.current?.focus(), 60);
  }, [go, writing]);
  const showFill = useCallback(
    (at?: number) => {
      haptics.tick();
      if (at !== undefined) setFill({ value: "", at });
      low.set(settle(0));
      bar.current?.focus();
    },
    [low, settle],
  );
  useImperativeHandle(
    ref,
    () => ({
      edit,
      close: () => go(false),
      fill: showFill,
      fields: () => {
        go(true);
        setFields(true);
      },
    }),
    [edit, go, showFill],
  );

  // What was changed is brought into sight: the paper shows six lines, and the new sentence may be the tenth.
  const over = useSharedValue(0);
  const slide = useSharedValue(0);
  const line = TYPE.body.lineHeight * Math.min(fontScale, 2);
  useShown(
    "changed",
    active && !fresh && reply.status !== "writing" && reply.text !== "",
    () => void writer.revise(id, EXAMPLE_CHANGE),
    700,
  );
  const changed = useCallback(
    (pieces: Pieces) => {
      const first = pieces.findIndex((p) => p.changed);
      setFound({
        of: pieces.map((p) => p.text).join(""),
        before: pieces
          .slice(0, first)
          .map((p) => p.text)
          .join(""),
      });
      if (active)
        AccessibilityInfo.announceForAccessibility(
          `Changed: ${pieces
            .filter((p) => p.changed)
            .map((p) => p.text.trim())
            .join(", ")}`,
        );
    },
    [active],
  );
  const showing = found?.of === reply.text ? found : null;
  useEffect(() => {
    if (!showing) slide.set(settle(0));
  }, [showing, slide, settle]);
  const reveal = (height: number) => {
    const y = height - line;
    if (y > TEXT - line * 2) slide.set(settle(Math.max(0, Math.min(y - line, over.get()))));
  };

  const covered = useDerivedValue(() => Math.max(bottom, keyboard.height.get() - strip + SPACE.inset));
  const sheetHeight = useDerivedValue(() => {
    const space = height - top - covered.get();
    const rest = Math.min(space, interpolate(low.get(), [0, 1], [peek.get(), LOW]));
    return Math.max(LOW, interpolate(open.get(), [0, 1], [rest, space], "clamp"));
  });
  const sheet = useAnimatedStyle(() => ({
    height: sheetHeight.get(),
    bottom: covered.get(),
    transform: [{ translateY: -lift.get() * 150 }],
  }));
  const under = useAnimatedStyle(() => ({ height: covered.get() + sheetHeight.get() + VEIL }));
  const squeezed = useAnimatedStyle(() => ({ opacity: interpolate(low.get(), [0, 0.5], [1, 0], "clamp") }));
  const names = useAnimatedStyle(() => ({ height: interpolate(low.get(), [0, 1], [nameHeight.get(), 0]) }));
  const to = useAnimatedStyle(() => ({ height: interpolate(low.get(), [0, 1], [TO, 0]) }));
  const change = useAnimatedStyle(() => ({ height: interpolate(low.get(), [0, 1], [CHANGE, 0]) }));

  const moved = useRef(0);
  const markMoved = () => {
    moved.current = Date.now();
  };
  /** Up and down: the grabber always, the whole sheet while it is not being edited. */
  const drag = (enabled: boolean) =>
    Gesture.Pan()
      .enabled(enabled)
      .activeOffsetY([-10, 10])
      .failOffsetX([-16, 16])
      .onStart(() => {
        from.set(open.get());
      })
      .onUpdate((e) => {
        const room = height - top - covered.get() - peek.get();
        if (low.get() < 0.5)
          open.set(Math.min(1, Math.max(0, from.get() - e.translationY / Math.max(room, 1))));
      })
      .onEnd((e) => {
        scheduleOnRN(markMoved);
        // A fifth of the way is meant: it goes on to where it was pulled.
        const enough = from.get() > 0.5 ? open.get() > 0.8 : open.get() > 0.2;
        const up = e.velocityY < -500 || (e.velocityY < 500 && enough);
        if (low.get() > 0.5) {
          if (e.translationY < 0) low.set(settle(0));
        } else if (from.get() < 0.5 && open.get() < 0.02 && e.translationY > 30) low.set(settle(1));
        else {
          scheduleOnRN(go, up);
          if (up !== from.get() > 0.5) scheduleOnRN(haptics.tick);
        }
      });

  // ───────────── the three replies ─────────────
  const count = reply.stances.length;
  const chosen = reply.chosen ?? 0;
  const page = useSharedValue(chosen);
  useEffect(() => {
    page.set(settle(chosen));
  }, [chosen, page, settle]);
  const choose = useCallback(
    (i: number) => {
      haptics.tick();
      setFill({ value: "", at: null });
      replies.choose(id, i);
    },
    [id],
  );
  const turn = Gesture.Pan()
    .enabled(!full && count > 1 && !yours && reply.instruction === null)
    .activeOffsetX([-12, 12])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      const x = chosen - e.translationX / width;
      // Past the first and the last there is nothing: the paper gives a little.
      page.set(x < 0 ? x * 0.25 : x > count - 1 ? count - 1 + (x - count + 1) * 0.25 : x);
    })
    .onEnd((e) => {
      scheduleOnRN(markMoved);
      const target = Math.round(chosen - (e.translationX + e.velocityX * 0.18) / width);
      const next = Math.min(count - 1, Math.max(0, Math.min(chosen + 1, Math.max(chosen - 1, target))));
      page.set(settle(next));
      if (next !== chosen) scheduleOnRN(choose, next);
    });
  const pages = useAnimatedStyle(() => ({ transform: [{ translateX: -page.get() * width }] }));
  const slid = useAnimatedStyle(() => ({ transform: [{ translateY: -slide.get() }] }));
  const above = useAnimatedStyle(() => ({ opacity: interpolate(slide.get(), [0, 24], [0, 1], "clamp") }));
  const below = useAnimatedStyle(() => ({
    opacity: interpolate(over.get() - slide.get(), [0, 12], [0, 1], "clamp"),
  }));

  // ───────────── what the buttons do ─────────────
  const send = () => {
    if (blank && !writing) return showFill();
    const hold = onSend();
    if (!hold) return;
    if (hold.kind === "text") return edit();
    setProblem(hold.sentence);
    if (hold.kind === "letter") {
      go(true);
      setFields(everyone.length === 0);
    }
  };
  const byHand = () => {
    haptics.tick();
    replies.writeMyself(id);
    setSettled(true);
    go(true);
    setTimeout(() => input.current?.focus(), 80);
  };
  const byAkatsuki = () => {
    haptics.tick();
    replies.letAkatsukiWrite(id);
    if (!fresh) go(false);
  };

  const narrow = screen < 360 || fontScale > 1.35;
  const author = off ? null : yours ? (
    <TextAction
      testID="let-akatsuki"
      label={narrow ? "Let Akatsuki" : "Let Akatsuki write it"}
      spoken="Let Akatsuki write it"
      style={{ maxWidth: "100%" }}
      onPress={byAkatsuki}
      disabled={!reply.hasAkatsuki}
    />
  ) : (
    <TextAction
      testID="write-myself"
      label={narrow ? "By hand" : "Write it myself"}
      spoken="Write it myself"
      onPress={byHand}
      style={{ maxWidth: "100%" }}
    />
  );
  // Words while they fit; people who read large text get the two symbols, which stay large enough to hit.
  const wide = fontScale > 1.12 || screen < 380;

  return (
    <>
      {/* Their words end behind the paper and do not come out again below it. A new letter lies on the bare desk. */}
      {fresh ? null : (
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", left: 0, right: 0, bottom: 0 }, under]}
        >
          <Veil />
        </Animated.View>
      )}
      <Animated.View
        testID="paper"
        style={[
          {
            position: "absolute",
            left: SPACE.inset,
            right: SPACE.inset,
            borderRadius: RADIUS.paper,
            backgroundColor: c.paper,
            borderWidth: 0.5,
            borderColor: c.paperLine,
            boxShadow: c.shadow,
            overflow: "hidden",
          },
          sheet,
        ]}
      >
        <GestureDetector gesture={drag(true)}>
          <View
            // In a browser a button gets no pointer capture from the gesture handler, and a drag stops at its edge.
            accessibilityRole={Platform.OS === "web" ? undefined : "button"}
            accessibilityLabel={full ? "Close the editor" : "Open the editor"}
            onAccessibilityTap={() => (full ? go(false) : edit())}
            hitSlop={{ top: 12, bottom: 8 }}
          >
            <Grabber />
          </View>
        </GestureDetector>

        {full ? (
          <View style={{ maxHeight: "62%", flexShrink: 1 }}>
            <Animated.ScrollView
              entering={FadeIn.duration(MOTION.base)}
              keyboardShouldPersistTaps="handled"
              bounces={false}
              style={{ flexGrow: 0 }}
            >
              {fields ? (
                <Fields id={id} open onToggle={() => setFields(false)} problem={problem} />
              ) : (
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={{ flex: 1 }}>
                    <Fields id={id} open={false} subject={fresh} onToggle={() => setFields(true)} />
                  </View>
                  {fresh ? null : (
                    <IconButton
                      testID="paper-close"
                      name="down"
                      size={16}
                      label="Close the editor"
                      onPress={() => go(false)}
                      style={{ marginRight: 4 }}
                    />
                  )}
                </View>
              )}
            </Animated.ScrollView>
          </View>
        ) : several ? (
          <Animated.View style={[{ overflow: "hidden", paddingHorizontal: SPACE.paper }, to]}>
            <Animated.View style={squeezed}>
              <Pressable
                testID="to-line"
                accessibilityRole="button"
                accessibilityLabel={`To ${recipients(everyone)}`}
                accessibilityHint="Changes who gets this"
                onPress={() => {
                  go(true);
                  setFields(true);
                }}
                hitSlop={{ top: 4, bottom: 4 }}
                style={{ height: TO, justifyContent: "center" }}
              >
                <Txt chrome tone="faint" numberOfLines={1}>
                  To{" "}
                  <Txt chrome tone="soft">
                    {recipients(everyone)}
                  </Txt>
                </Txt>
              </Pressable>
            </Animated.View>
          </Animated.View>
        ) : null}

        <GestureDetector gesture={Gesture.Exclusive(turn, drag(!full))}>
          <View style={{ flex: 1 }}>
            <Animated.View style={[{ overflow: "hidden" }, names]}>
              <Animated.View style={squeezed}>
                {fresh || empty || (full && yours) ? null : yours || count === 0 ? (
                  <View
                    style={{
                      height: NAMES,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: SPACE.paper,
                    }}
                  >
                    <Txt chrome tone="faint" numberOfLines={1}>
                      {yours ? "Written by you" : ""}
                    </Txt>
                    {yours && !off ? author : null}
                  </View>
                ) : (
                  <StanceNames stances={reply.stances} chosen={reply.chosen} page={page} onChoose={choose} />
                )}
              </Animated.View>
            </Animated.View>

            <View style={{ flex: 1, overflow: "hidden", marginBottom: 10 }}>
              {full && !settled ? (
                <ReplyText
                  text={reply.text}
                  instruction={reply.instruction}
                  previous={reply.previous}
                  value={fill.value}
                  at={blank?.start ?? null}
                  onBlank={showFill}
                  style={{ paddingHorizontal: SPACE.paper }}
                />
              ) : full ? (
                <TextInput
                  ref={input}
                  testID="editor"
                  multiline
                  accessibilityLabel="Your reply"
                  placeholder={
                    yours || off || blankPage ? (who ? `Write to ${who}` : "Write your message") : ""
                  }
                  placeholderTextColor={c.faint}
                  selectionColor={c.ink}
                  value={reply.text}
                  // A long letter is read from its beginning; once the caret is the person's, it stays theirs.
                  selection={typing || yours ? undefined : { start: 0, end: 0 }}
                  editable={!writing}
                  onChangeText={(t) => replies.edit(id, templates.typed(reply.text, t) ?? t)}
                  onSelectionChange={(e) => {
                    caret.current = e.nativeEvent.selection;
                  }}
                  onFocus={() => {
                    setTyping(true);
                    setFields(false);
                  }}
                  onBlur={() => setTyping(false)}
                  scrollEnabled
                  textAlignVertical="top"
                  style={[
                    fieldStyle(c.ink),
                    {
                      flex: 1,
                      lineHeight: TYPE.body.lineHeight,
                      paddingHorizontal: SPACE.paper,
                      paddingTop: 0,
                      // The last line can be scrolled clear of the fade.
                      paddingBottom: 24,
                    },
                  ]}
                />
              ) : failed ? (
                <View style={{ paddingHorizontal: SPACE.paper }} accessibilityLiveRegion="polite">
                  <Txt size="body" tone="soft">
                    {offline
                      ? "No connection. The reply is written as soon as you are back."
                      : `Akatsuki could not write this reply. ${reply.error?.message ?? ""}`.trim()}
                  </Txt>
                  {offline ? null : (
                    <TextAction
                      testID="try-again"
                      label="Try again"
                      tone="ink"
                      onPress={retry}
                      style={{ alignSelf: "flex-start" }}
                    />
                  )}
                </View>
              ) : writing && !reply.text ? (
                <Blank />
              ) : (
                <Pressable
                  testID="reply-open"
                  accessibilityRole="button"
                  accessibilityLabel={reply.text ? `Reply to ${who}. ${reply.text}` : `Write to ${who}`}
                  accessibilityHint="Opens the editor"
                  onPress={() => {
                    // The browser still clicks at the end of a swipe.
                    if (Date.now() - moved.current > 250) edit();
                  }}
                  style={{ flex: 1 }}
                >
                  {reply.text ? (
                    // Out of the layout, so that the text keeps all its lines and is cut by the paper, not by the system.
                    <Animated.View style={[{ width, position: "absolute", top: 0, left: 0 }, pages]}>
                      {reply.stances.map((s, i) =>
                        Math.abs(i - chosen) === 1 ? (
                          <Neighbour key={s.label} stance={s} at={i * width} width={width} />
                        ) : null,
                      )}
                      <Animated.View
                        style={[{ position: "absolute", top: 0, left: chosen * width, width }, slid]}
                      >
                        <ReplyText
                          text={reply.text}
                          instruction={reply.instruction}
                          previous={reply.previous}
                          value={fill.value}
                          at={blank?.start ?? null}
                          onBlank={showFill}
                          onChanged={changed}
                          onLayout={(e) => over.set(Math.max(0, e.nativeEvent.layout.height - TEXT - larger))}
                          style={{ paddingHorizontal: SPACE.paper }}
                        />
                        {showing ? (
                          <View
                            pointerEvents="none"
                            accessibilityElementsHidden
                            importantForAccessibility="no-hide-descendants"
                            aria-hidden
                            style={{ position: "absolute", top: 0, left: 0, right: 0, opacity: 0 }}
                          >
                            <ReplyText
                              testID="measure"
                              text={showing.before}
                              onLayout={(e) => reveal(e.nativeEvent.layout.height)}
                              style={{ paddingHorizontal: SPACE.paper }}
                            />
                          </View>
                        ) : null}
                      </Animated.View>
                    </Animated.View>
                  ) : (
                    <Txt size="body" tone="faint" style={{ paddingHorizontal: SPACE.paper }}>
                      {`Write to ${who}`}
                    </Txt>
                  )}
                </Pressable>
              )}
              {full && reply.text ? (
                <LinearGradient
                  pointerEvents="none"
                  colors={[clear(c.paper), c.paper]}
                  style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 24 }}
                />
              ) : null}
              {!full && reply.text ? (
                <>
                  <Animated.View
                    pointerEvents="none"
                    style={[{ position: "absolute", left: 0, right: 0, bottom: 0, height: 28 }, below]}
                  >
                    <LinearGradient colors={[clear(c.paper), c.paper]} style={{ flex: 1 }} />
                  </Animated.View>
                  <Animated.View
                    pointerEvents="none"
                    style={[{ position: "absolute", left: 0, right: 0, top: 0, height: 28 }, above]}
                  >
                    <LinearGradient colors={[c.paper, clear(c.paper)]} style={{ flex: 1 }} />
                  </Animated.View>
                </>
              ) : null}
            </View>
          </View>
        </GestureDetector>

        {full ? <Files id={id} /> : null}
        {full && !typing && !asking ? (
          <Animated.View
            entering={FadeIn.duration(MOTION.base)}
            style={{ paddingHorizontal: SPACE.paper, paddingBottom: 8 }}
          >
            <Txt testID="provenance" size="small" tone="faint" numberOfLines={2}>
              {yours || off
                ? reply.text.trim()
                  ? "Written by you. Kept as a draft until you send it."
                  : ""
                : (writer.egress ?? egress ?? "")}
            </Txt>
          </Animated.View>
        ) : null}

        {off ? (
          <Animated.View style={[{ overflow: "hidden" }, change]}>
            <Animated.View
              style={[
                {
                  height: 48,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingHorizontal: SPACE.paper,
                },
                squeezed,
              ]}
            >
              <Txt tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
                {aiStatus === "consent" || aiStatus === "off"
                  ? "Akatsuki can write this for you."
                  : "Akatsuki cannot write here yet."}
              </Txt>
              <TextAction testID="turn-on" label="Turn it on" tone="ink" onPress={onTurnOn} />
            </Animated.View>
          </Animated.View>
        ) : typing && !blank ? null : (
          <Animated.View style={[{ overflow: "hidden" }, change]}>
            <Animated.View style={[{ paddingHorizontal: 8 }, squeezed]}>
              <ChangeBar
                ref={bar}
                id={id}
                reply={reply}
                writer={writer}
                blank={blank}
                value={fill.value}
                onValue={(value) => setFill({ value, at: blank?.start ?? null })}
                active={active}
                empty={yours ? "Or say what to write" : "Say what to answer"}
                onFocusChange={setAsking}
              />
            </Animated.View>
          </Animated.View>
        )}

        {problem ? (
          <Txt
            testID="problem"
            tone="alert"
            accessibilityRole="alert"
            style={{ paddingHorizontal: SPACE.paper, paddingBottom: 8 }}
          >
            {problem}
          </Txt>
        ) : null}

        <View
          style={{
            height: ACTIONS,
            flexDirection: "row",
            alignItems: "center",
            paddingLeft: full ? 4 : SPACE.paper,
            paddingRight: 8,
            paddingBottom: 8,
          }}
        >
          {full ? (
            <>
              <IconButton
                testID="attach"
                name="plus"
                label="Add a photo, a file or a template"
                onPress={() => {
                  Keyboard.dismiss();
                  setAdding(true);
                }}
              />
              <IconButton testID="send-later" name="clock" label="Send later" onPress={onSendLater} />
              <View style={{ flex: 1, alignItems: "flex-start", paddingLeft: 10 }}>{author}</View>
            </>
          ) : (
            <>
              <View style={{ flex: 1, alignItems: "flex-start" }}>{yours && !empty ? null : author}</View>
              {wide ? (
                <>
                  <IconButton testID="later" name="clock" label="Later" onPress={onLater} />
                  <IconButton testID="done" name="check" label="Done, without a reply" onPress={onDone} />
                </>
              ) : (
                <>
                  <TextAction
                    testID="later"
                    label="Later"
                    tone="ink"
                    hint="Brings it back at a time you choose"
                    onPress={onLater}
                    style={{ paddingHorizontal: 9 }}
                  />
                  <TextAction
                    testID="done"
                    label="Done"
                    tone="ink"
                    spoken="Done, without a reply"
                    onPress={onDone}
                    style={{ paddingHorizontal: 9 }}
                  />
                </>
              )}
              <View style={{ width: 9 }} />
            </>
          )}
          <GoButton
            testID="send"
            label="Send"
            held={held}
            hint={blanks.length ? "Something is still missing" : "Hold to send it later"}
            onPress={send}
            onLongPress={() => {
              haptics.impact();
              onSendLater();
            }}
          />
        </View>
      </Animated.View>
      <AddSheet
        id={id}
        open={adding}
        onClose={() => setAdding(false)}
        onTemplate={(t) => {
          if (reply.author !== "you" && !reply.text.trim()) replies.writeMyself(id);
          const text = replies.get(id).text;
          replies.edit(
            id,
            templates.insert(t, text, caret.current ?? { start: text.length, end: text.length }),
          );
        }}
      />
    </>
  );
}

function Neighbour({ stance, at, width }: { stance: Stance; at: number; width: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: at, top: 0, width }}
    >
      <ReplyText testID="neighbour" text={stance.body} style={{ paddingHorizontal: SPACE.paper }} />
    </View>
  );
}

/** Before the first word: nothing for a moment, then the lines where the words will be. */
function Blank() {
  const { c } = useFocus();
  return (
    <Animated.View
      entering={FadeIn.delay(500).duration(MOTION.base)}
      accessible
      accessibilityLabel="Writing the reply"
      style={{ paddingHorizontal: SPACE.paper, paddingTop: 7, gap: 14 }}
    >
      {(["32%", "94%", "70%"] as const).map((w) => (
        <View key={w} style={{ width: w, height: 11, borderRadius: 6, backgroundColor: c.well }} />
      ))}
    </Animated.View>
  );
}
