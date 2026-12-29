// One sentence of the page, and the control for its conversation: tap opens it, a swipe to the left brings Later and
// Archive, holding it brings everything else. When it changes (it was answered, or put off) the new words are written
// where the old ones stood.
import { useEffect, useMemo, useRef, useState } from "react";
import { type AccessibilityActionEvent, type HostInstance, Pressable, Text, View } from "react-native";
import Animated, {
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import * as haptics from "../../src/lib/haptics";
import { type InkName, MARGIN, MOTION, type TypeName, usePage } from "../theme";
import { Swipe, tappedShut } from "./Swipe";
import { Type } from "./Type";

/** Where the sentence of a journal entry stands in the window, for a page that wants to show it. */
const standing = new Map<string, HostInstance>();
export function measureSentence(entry: string, then: (y: number, height: number) => void): void {
  standing.get(entry)?.measureInWindow((_x, y, _w, height) => then(y, height));
}

export interface SentenceProps {
  id: string;
  /** The journal entry it reports. */
  entry?: string;
  text: string;
  ink: InkName;
  as?: TypeName;
  /** Says it aloud with what the eye gets from its place ("Needs you"). */
  label?: string;
  onOpen?: (from: { y: number; height: number }) => void;
  onMore?: () => void;
  /** Not on what is done: there is nothing left to put off. */
  onLater?: () => void;
  onArchive?: () => void;
  onUndo?: () => void;
  /** Place on the page, for the first time it appears. */
  delay?: number;
}

export function Sentence({
  id,
  entry,
  text,
  ink,
  as = "page",
  label,
  onOpen,
  onMore,
  onLater,
  onArchive,
  onUndo,
  delay = 0,
}: SentenceProps) {
  const reduced = useReducedMotion();
  const block = useRef<HostInstance>(null);

  useEffect(() => {
    if (!entry || !block.current) return;
    standing.set(entry, block.current);
    return () => {
      standing.delete(entry);
    };
  }, [entry]);

  const actions = [
    ...(onArchive ? [{ name: "archive", label: "Archive" }] : []),
    ...(onLater ? [{ name: "later", label: "Later" }] : []),
    ...(onUndo ? [{ name: "undo", label: "Undo" }] : []),
    ...(onMore ? [{ name: "more", label: "More" }] : []),
  ];
  const act = (e: AccessibilityActionEvent) =>
    (
      ({ archive: onArchive, later: onLater, undo: onUndo, more: onMore }) as Record<
        string,
        (() => void) | undefined
      >
    )[e.nativeEvent.actionName]?.();

  return (
    <Animated.View
      layout={reduced ? undefined : LinearTransition.duration(MOTION.unfold).easing(MOTION.ease)}
    >
      <Swipe
        id={id}
        near={onLater && { title: "Later", run: onLater }}
        far={onArchive && { title: "Archive", run: onArchive }}
      >
        <View ref={block} collapsable={false}>
          <Pressable
            accessibilityRole={onOpen ? "button" : "text"}
            accessibilityLabel={label ?? text}
            accessibilityHint={onOpen ? "Opens the conversation" : undefined}
            accessibilityActions={actions}
            onAccessibilityAction={act}
            disabled={!onOpen}
            delayLongPress={320}
            onLongPress={
              onMore &&
              (() => {
                haptics.impact();
                onMore();
              })
            }
            onPress={() => {
              if (tappedShut()) return;
              block.current?.measureInWindow((_x, y, _w, height) => onOpen?.({ y, height }));
            }}
            style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, paddingHorizontal: MARGIN })}
          >
            <Written id={id} text={text} ink={ink} as={as} delay={delay} onUndo={onUndo} />
          </Pressable>
        </View>
      </Swipe>
    </Animated.View>
  );
}

const WORD_MS = 30;

/**
 * Words on the page. The first time they fade in; when they change, the new ones are written one after the other. The
 * whole sentence is laid out from the start, so nothing moves while it is written.
 */
export function Written({
  id,
  text,
  ink,
  as = "page",
  delay = 0,
  onUndo,
}: {
  id: string;
  text: string;
  ink: InkName;
  as?: TypeName;
  delay?: number;
  onUndo?: () => void;
}) {
  const p = usePage();
  const reduced = useReducedMotion();
  const words = useMemo(() => text.split(/(?<=\s)/), [text]);
  const before = useRef({ id, text });
  const [upTo, setUpTo] = useState(Number.POSITIVE_INFINITY);
  const visible = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (visible.value === 1) return;
    const t = setTimeout(() => {
      visible.value = withTiming(1, { duration: MOTION.unfold });
    }, delay);
    return () => clearTimeout(t);
  }, [visible, delay]);

  const changed = before.current.text !== text;
  if (changed) {
    before.current = { id, text };
    if (!reduced && upTo !== 0) setUpTo(0);
  }
  const count = words.length;
  const writing = upTo < count;
  useEffect(() => {
    if (!writing) return;
    const t = setInterval(() => setUpTo((n) => n + 1), WORD_MS);
    return () => clearInterval(t);
  }, [writing]);

  const fade = useAnimatedStyle(() => ({ opacity: visible.value }));
  return (
    <Animated.View style={fade}>
      <Type as={as} ink={ink}>
        {writing ? (
          <>
            {words.slice(0, upTo).join("")}
            <Text style={{ color: p.ink.clear }}>{words.slice(upTo).join("")}</Text>
          </>
        ) : (
          text
        )}
        {onUndo && !writing ? (
          <>
            {"  "}
            <Text
              onPress={onUndo}
              suppressHighlighting
              accessibilityRole="link"
              style={{ color: p.ink.full, textDecorationLine: "underline", textDecorationColor: p.thread }}
            >
              Undo
            </Text>
          </>
        ) : null}
      </Type>
    </Animated.View>
  );
}
