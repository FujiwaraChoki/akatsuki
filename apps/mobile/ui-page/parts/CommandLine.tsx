// The line at the bottom that does everything. It floats in Liquid Glass; a tap brings the keyboard, holding the mic
// speaks. What it is about to do (a plan, a question) rises out of it, and the page behind falls to a quarter ink.

import { useStore } from "@akatsuki/pilot/react";
import { useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Platform, Pressable, TextInput, type TextInputInstance, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glass } from "../../src/components/Glass";
import { useAiEnv } from "../../src/lib/ai";
import { useOverlayFrame } from "../../src/lib/fold";
import * as haptics from "../../src/lib/haptics";
import { useDictation } from "../../src/lib/useDictation";
import { useShortcuts } from "../../src/state/keyboard";
import { spoken } from "../logic/state";
import type { Command } from "../logic/useCommand";
import { edge, HIT, LINE, MARGIN, MAX_SCALE, MEASURE, MOTION, TYPE, usePage } from "../theme";
import { Appear } from "./Appear";
import { Glyph } from "./Glyph";
import { useKeyboardInset } from "./keyboard";
import { useLeaf } from "./Leaf";
import { PlanCard } from "./PlanCard";
import { Type } from "./Type";

/** The paper under the line reaches behind the keyboard, which lets what is under it through. */
const BELOW = 420;

/** Space a scrolling page leaves free under its last line. */
export const LINE_ROOM = LINE + 40;

export function CommandLine({
  command,
  placeholder,
  examples,
  beside,
  above,
  initial,
  bare = false,
}: {
  command: Command;
  placeholder: string;
  /** Lines to start from, shown while the line is empty. */
  examples: readonly string[];
  /** Stands right of the line while nobody is typing: the crimson button of a letter. */
  beside?: ReactNode;
  /** Stands above the line while nobody is typing. */
  above?: ReactNode;
  /** Runs once (demo builds, src logic/demo.ts). */
  initial?: { text?: string; focus?: boolean };
  /** What stands on the page is what the line answers: typing does not veil it. */
  bare?: boolean;
}) {
  const p = usePage();
  const insets = useSafeAreaInsets();
  const frame = useOverlayFrame();
  const _reduced = useReducedMotion();
  const keyboard = useKeyboardInset();
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const lines = useStore(spoken);
  const leaf = useLeaf();
  /** How far back the up arrow went; -1 is what is being typed. */
  const back = useRef<{ at: number; typed: string }>({ at: -1, typed: "" });

  const run = useCallback(
    async (typed: string) => {
      if (!typed.trim()) return;
      back.current = { at: -1, typed: "" };
      input.current?.blur();
      const keep = await command.run(typed);
      // Not what was typed while it ran: that is the next line.
      if (!keep) setText((now) => (now === typed ? "" : now));
      else input.current?.focus();
    },
    [command.run],
  );

  // ───────────── speaking ─────────────
  const ai = useAiEnv();
  const held = useRef(false);
  const dictation = useDictation({
    ai,
    onText: (said) => {
      const line = said.trim();
      if (held.current) {
        held.current = false;
        setText(line);
        void run(line);
      } else {
        setText((t) => (t.trim() ? `${t.trimEnd()} ${line}` : line));
        input.current?.focus();
      }
    },
  });
  const listening = dictation.phase.kind === "recording" || dictation.phase.kind === "starting";
  const hearing = dictation.phase.kind === "transcribing";
  const failed = dictation.phase.kind === "error" ? dictation.phase.message : null;

  useShortcuts("global", { "search.open": () => void setTimeout(() => input.current?.focus()) });

  // "archive this and tell him thanks": the second half is back on the line when the first is done.
  const { rest, takeRest } = command;
  useEffect(() => {
    if (!rest) return;
    setText(rest);
    takeRest();
    input.current?.focus();
  }, [rest, takeRest]);

  const first = useRef(initial);
  const running = useRef(run);
  running.current = run;
  useEffect(() => {
    const start = first.current;
    if (start?.focus && !start.text) input.current?.focus();
    if (!start?.text) return;
    setText(start.text);
    const id = setTimeout(() => void running.current(start.text ?? ""), 900);
    return () => clearTimeout(id);
  }, []);

  const { asking } = command;
  useEffect(() => {
    if (asking) input.current?.focus();
  }, [asking]);

  // Leaving the screen leaves nothing half open on it.
  const { dismiss } = command;
  useFocusEffect(useCallback(() => () => dismiss(), [dismiss]));

  const recall = (by: 1 | -1) => {
    const b = back.current;
    const at = Math.max(-1, Math.min(lines.length - 1, b.at + by));
    if (at === b.at) return;
    if (b.at === -1) b.typed = text;
    b.at = at;
    setText(at === -1 ? b.typed : (lines[at] ?? ""));
  };

  const plan = command.plan;
  const typing = focused || listening || hearing;
  const open = typing || plan !== null || command.busy;
  const starters =
    focused && !text && !plan && !listening && !hearing
      ? [...lines.slice(0, 2), ...examples.filter((e) => !lines.slice(0, 2).includes(e))].slice(0, 5)
      : [];

  const base = Math.max(insets.bottom - 8, 12);
  const lift = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, keyboard.height.value + 8 - base) }],
  }));
  const veiled = open && !(bare && plan === null);
  const veil = useAnimatedStyle(() => ({ opacity: withTiming(veiled ? 1 : 0, { duration: MOTION.turn }) }));

  const leave = () => {
    input.current?.blur();
    Keyboard.dismiss();
    void dictation.cancel();
    command.dismiss();
  };

  return (
    <>
      {/* What scrolls below the line is gone before it reaches the edge of the glass. */}
      <Animated.View
        pointerEvents="none"
        style={[
          { position: "absolute", left: 0, right: 0, bottom: -BELOW, height: BELOW + base + LINE + 24 },
          edge(p, "bottom", BELOW + base + LINE - 10, BELOW + base + LINE + 24),
          lift,
        ]}
      />
      <Animated.View
        pointerEvents={veiled ? "auto" : "none"}
        style={[{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }, veil]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to the page"
          accessible={veiled}
          onPress={leave}
          style={{ flex: 1, backgroundColor: p.veil }}
        />
      </Animated.View>
      <Animated.View
        pointerEvents="box-none"
        style={[
          {
            position: "absolute",
            left: frame.left + 12,
            right: frame.right + 12,
            bottom: base,
            alignItems: "center",
          },
          lift,
        ]}
      >
        <View pointerEvents="box-none" style={{ width: "100%", maxWidth: MEASURE, gap: 10 }}>
          {starters.length > 0 ? (
            <Appear
              duration={MOTION.turn}
              style={[
                { marginHorizontal: -12, paddingHorizontal: MARGIN, paddingTop: 72, paddingBottom: 6 },
                { marginBottom: -LINE, paddingBottom: LINE + 6 },
                edge(p, "bottom", starters.length * HIT + LINE + 20, starters.length * HIT + LINE + 78),
              ]}
            >
              {starters.map((s) => (
                <Pressable
                  key={s}
                  accessibilityRole="button"
                  accessibilityHint="Puts this on the line"
                  onPress={() => {
                    haptics.tick();
                    setText(s);
                    input.current?.focus();
                  }}
                  style={({ pressed }) => ({
                    minHeight: HIT,
                    justifyContent: "center",
                    opacity: pressed ? 0.45 : 1,
                  })}
                >
                  <Type as="past" ink={lines.includes(s) ? "faint" : "full"} numberOfLines={1}>
                    {s}
                  </Type>
                </Pressable>
              ))}
            </Appear>
          ) : null}
          {plan ? (
            <Appear key={plan.kind} rise={56}>
              <PlanCard
                plan={plan}
                onChange={command.show}
                onRun={(x) => {
                  haptics.impact();
                  setText("");
                  void command.carryOut(x);
                }}
                onChoose={(intent) => {
                  setText("");
                  command.choose(intent);
                }}
                onAgain={command.again}
                onDismiss={() => {
                  setText("");
                  leave();
                }}
              />
            </Appear>
          ) : null}
          {!open && above ? above : null}
          {failed ? (
            <Type as="note" ink="soft" accessibilityLiveRegion="polite" style={{ paddingHorizontal: 20 }}>
              {failed}
            </Type>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
            <Glass
              interactive
              style={{
                flex: 1,
                minHeight: LINE,
                borderRadius: LINE / 2,
                borderCurve: "continuous",
                flexDirection: "row",
                alignItems: "flex-end",
                paddingLeft: 20,
                paddingRight: 4,
              }}
            >
              {listening || hearing ? (
                <View style={{ flex: 1, height: LINE, flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Type as="text" accessibilityLiveRegion="polite" style={{ flex: 1 }}>
                    {hearing
                      ? "Writing down what you said"
                      : held.current
                        ? "Listening. Let go to do it."
                        : "Listening"}
                  </Type>
                  {listening ? (
                    <Type as="note" ink="faint" style={{ fontVariant: ["tabular-nums"] }}>
                      {dictation.elapsed}
                    </Type>
                  ) : null}
                </View>
              ) : (
                <TextInput
                  ref={input}
                  value={text}
                  onChangeText={(t) => {
                    back.current.at = -1;
                    setText(t);
                    // A question about an address stands until it is answered.
                    if (plan && !command.asking) command.show(null);
                  }}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  onSubmitEditing={() => void run(text)}
                  onKeyPress={(e) => {
                    const key = e.nativeEvent.key;
                    if (key === "ArrowUp" && (!text || back.current.at >= 0)) {
                      e.preventDefault();
                      recall(1);
                    } else if (key === "ArrowDown" && back.current.at >= 0) {
                      e.preventDefault();
                      recall(-1);
                    } else if (key === "Escape") leave();
                    else if (key === "Enter" && Platform.OS === "web") {
                      e.preventDefault();
                      void run(text);
                    }
                  }}
                  editable={!command.busy}
                  multiline
                  submitBehavior="blurAndSubmit"
                  returnKeyType="go"
                  enablesReturnKeyAutomatically
                  placeholder={command.asking ? `Address of ${command.asking}` : placeholder}
                  placeholderTextColor={p.ink.faint}
                  selectionColor={p.ink.full}
                  keyboardAppearance={p.mode}
                  accessibilityLabel={command.asking ? `Address of ${command.asking}` : placeholder}
                  maxFontSizeMultiplier={MAX_SCALE.word}
                  {...(Platform.OS === "web" && { rows: 1 })}
                  style={[
                    TYPE.text,
                    {
                      flex: 1,
                      color: command.busy ? p.ink.faint : p.ink.full,
                      lineHeight: 22,
                      paddingTop: 15,
                      paddingBottom: 15,
                      maxHeight: 22 * 4 + 30,
                    },
                    Platform.OS === "web" &&
                      ({ outlineStyle: "none", fieldSizing: "content", resize: "none" } as object),
                  ]}
                />
              )}
              <LineButton
                state={
                  listening
                    ? "stop"
                    : hearing
                      ? "wait"
                      : text.trim()
                        ? "go"
                        : dictation.status === "ready"
                          ? "mic"
                          : "none"
                }
                onGo={() => void run(text)}
                onStop={() => void dictation.stop()}
                onTap={() => {
                  held.current = false;
                  void dictation.start();
                }}
                onHold={() => {
                  held.current = true;
                  haptics.impact();
                  void dictation.start();
                }}
                onLetGo={() => {
                  if (!held.current) return;
                  // Let go before the microphone was open: nothing was said.
                  if (dictation.phase.kind === "recording") void dictation.stop();
                  else if (dictation.phase.kind === "starting") {
                    held.current = false;
                    void dictation.cancel();
                  }
                }}
              />
            </Glass>
            {/* Under a leaf its crimson would shine past the round corner. */}
            {!open && beside ? <View style={{ opacity: leaf.isOpen ? 0 : 1 }}>{beside}</View> : null}
          </View>
        </View>
      </Animated.View>
    </>
  );
}

function LineButton({
  state,
  onGo,
  onStop,
  onTap,
  onHold,
  onLetGo,
}: {
  state: "mic" | "go" | "stop" | "wait" | "none";
  onGo: () => void;
  onStop: () => void;
  onTap: () => void;
  onHold: () => void;
  onLetGo: () => void;
}) {
  const p = usePage();
  if (state === "none") return <View style={{ width: 12 }} />;
  const filled = state === "go" || state === "stop";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        state === "go"
          ? "Do it"
          : state === "stop"
            ? "Stop listening"
            : state === "wait"
              ? "One moment"
              : "Speak"
      }
      accessibilityHint={state === "mic" ? "Hold to speak and have it done when you let go" : undefined}
      disabled={state === "wait"}
      onPress={state === "go" ? onGo : state === "stop" ? onStop : onTap}
      onLongPress={state === "mic" ? onHold : undefined}
      onPressOut={onLetGo}
      delayLongPress={220}
      style={({ pressed }) => ({
        width: HIT,
        height: HIT,
        marginBottom: 4,
        borderRadius: HIT / 2,
        alignItems: "center",
        justifyContent: "center",
        opacity: state === "wait" ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: filled ? p.accent : "transparent",
        }}
      >
        <Glyph
          name={state === "go" ? "up" : state === "stop" ? "stop" : "mic"}
          size={state === "mic" || state === "wait" ? 20 : 16}
          color={filled ? p.ink.onAccent : p.ink.full}
        />
      </View>
    </Pressable>
  );
}
