// The run as a deck: the page in front, the edge of the next one under it. What is dealt with leaves up, left or
// right; the next page, already loaded and already answered, comes up in its place; Undo brings the last one back
// from where it went.
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo, useWindowDimensions, View } from "react-native";
import Animated, {
  interpolate,
  interpolateColor,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MenuItem } from "../kit/Menu";
import { Txt } from "../kit/Txt";
import { MOTION, RADIUS, SPACE, useFocus } from "../theme";
import { Card, type CardHandle, type Side } from "./Card";

export interface DeckItem {
  id: string;
  name: string;
  ask?: string | null;
}
export interface DeckHandle {
  card(): CardHandle | null;
}

/** How much of the next page shows. */
const LIP = 34;
const SMALL = 0.93;

export function useStrip(): number {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom + 24, 56);
}

type Role = "front" | "next" | "gone";
interface View3 {
  front: string | null;
  next: string | null;
  gone: { id: string; side: Side; item: DeckItem } | null;
  /** The side the front page comes back from. */
  from: Side | null;
}

export function Deck({
  front,
  next,
  mode,
  menuGroups,
  behind,
  ref,
}: {
  front: DeckItem | null;
  next: DeckItem | null;
  mode: "decide" | "read";
  menuGroups: readonly (readonly MenuItem[])[];
  /** What is under the last page. */
  behind?: ReactNode;
  ref?: Ref<DeckHandle>;
}) {
  const { c } = useFocus();
  const { height: screen } = useWindowDimensions();
  const strip = useStrip();
  const height = screen - strip;
  /** Where each page that left went, to come back from there. */
  const sides = useRef(new Map<string, Side>()).current;
  const shown = useRef(front);
  const [view, setView] = useState<View3>({
    front: front?.id ?? null,
    next: next?.id ?? null,
    gone: null,
    from: null,
  });
  if (view.front !== (front?.id ?? null) || view.next !== (next?.id ?? null)) {
    const moved = view.front !== (front?.id ?? null);
    const back = moved && front ? sides.get(front.id) : undefined;
    const old = shown.current;
    setView({
      front: front?.id ?? null,
      next: next?.id ?? null,
      gone:
        moved && old && !back && old.id !== next?.id
          ? { id: old.id, side: sides.get(old.id) ?? "up", item: old }
          : moved
            ? null
            : view.gone,
      from: moved ? (back ?? null) : view.from,
    });
    if (back && front) sides.delete(front.id);
  }
  useEffect(() => {
    // Whoever cannot see the page change hears who is there now.
    if (front && shown.current && shown.current.id !== front.id) {
      const words = [front.name, front.ask].filter(Boolean).join(". ");
      const id = setTimeout(() => AccessibilityInfo.announceForAccessibility(words), 900);
      shown.current = front;
      return () => clearTimeout(id);
    }
    shown.current = front;
  }, [front]);
  const gone = view.gone;
  useEffect(() => {
    if (!gone) return;
    const id = setTimeout(() => setView((v) => (v.gone === gone ? { ...v, gone: null } : v)), 420);
    return () => clearTimeout(id);
  }, [gone]);

  const card = useRef<CardHandle>(null);
  useImperativeHandle(ref, () => ({ card: () => card.current }), []);
  const leave = useCallback((id: string, side: Side) => sides.set(id, side), [sides]);

  const pages: { item: DeckItem; role: Role; side: Side | null }[] = [
    ...(next ? [{ item: next, role: "next" as const, side: null }] : []),
    ...(front ? [{ item: front, role: "front" as const, side: view.from }] : []),
    ...(gone && gone.id !== front?.id && gone.id !== next?.id
      ? [{ item: gone.item, role: "gone" as const, side: gone.side }]
      : []),
  ];
  return (
    <View style={{ flex: 1, backgroundColor: c.desk, overflow: "hidden" }}>
      {front ? null : behind}
      {/* In a stable order, so that a page keeps its place in the tree while its role changes; zIndex stacks them. */}
      {[...pages]
        .sort((a, b) => (a.item.id < b.item.id ? -1 : 1))
        .map(({ item, role, side }) => (
          <Page
            key={item.id}
            item={item}
            role={role}
            side={side}
            mode={mode}
            height={height}
            strip={strip}
            menuGroups={menuGroups}
            onLeave={leave}
            card={role === "front" ? card : undefined}
          />
        ))}
    </View>
  );
}

function Page({
  item,
  role,
  side,
  mode,
  height,
  strip,
  menuGroups,
  onLeave,
  card,
}: {
  item: DeckItem;
  role: Role;
  side: Side | null;
  mode: "decide" | "read";
  height: number;
  strip: number;
  menuGroups: readonly (readonly MenuItem[])[];
  onLeave: (id: string, side: Side) => void;
  card?: Ref<CardHandle>;
}) {
  const { c } = useFocus();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const away = (s: Side | null) => (s === "left" ? -width * 1.1 : s === "right" ? width * 1.1 : 0);
  const starts = role === "front" && side && !reduced;
  /** 0 under the others, 1 in front. */
  const rise = useSharedValue(role === "next" ? 0 : 1);
  const x = useSharedValue(starts ? away(side) : 0);
  const y = useSharedValue(starts && side === "up" ? -height * 1.05 : 0);
  const seen = useSharedValue(1);
  const lift = useSharedValue(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the role is what moves a page
  useEffect(() => {
    if (role === "gone") {
      if (reduced) {
        seen.set(withTiming(0, { duration: MOTION.quick }));
        return;
      }
      const out = { duration: MOTION.base + 40, easing: MOTION.leave };
      if (side === "up") y.set(withTiming(-height * 1.05, out));
      else x.set(withTiming(away(side), { duration: MOTION.base, easing: MOTION.out }));
      return;
    }
    seen.set(1);
    if (role === "front") {
      lift.set(0);
      rise.set(reduced ? 1 : withSpring(1, MOTION.spring));
      x.set(reduced ? 0 : withSpring(0, MOTION.spring));
      y.set(reduced ? 0 : withSpring(0, MOTION.spring));
    } else {
      x.set(0);
      y.set(0);
      rise.set(reduced ? 0 : withTiming(0, { duration: MOTION.base }));
    }
  }, [role]);

  const place = useAnimatedStyle(() => ({
    opacity: seen.get(),
    transform: [
      { translateX: x.get() },
      { translateY: y.get() + interpolate(rise.get(), [0, 1], [LIP, 0]) },
      { scale: interpolate(rise.get(), [0, 1], [SMALL, 1]) },
    ],
  }));
  const corners = useAnimatedStyle(() => {
    const r = interpolate(rise.get(), [0, 0.9], [RADIUS.card, 0], "clamp");
    return { borderTopLeftRadius: r, borderTopRightRadius: r };
  });
  const cover = useAnimatedStyle(() => ({
    opacity: interpolate(rise.get(), [0, 0.7], [1, 0], "clamp"),
    backgroundColor: interpolateColor(rise.get(), [0, 1], [c.lip, c.page]),
  }));
  const front = role === "front";
  return (
    <>
      {front && mode ? <Words x={x} height={height} /> : null}
      <Animated.View
        testID={`page-${role}`}
        pointerEvents={front ? "auto" : "none"}
        accessibilityElementsHidden={!front}
        importantForAccessibility={front ? "auto" : "no-hide-descendants"}
        aria-hidden={!front}
        style={[
          {
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            height,
            zIndex: role === "gone" ? 4 : front ? 3 : 1,
            transformOrigin: "bottom",
            borderBottomLeftRadius: RADIUS.card,
            borderBottomRightRadius: RADIUS.card,
            backgroundColor: c.page,
            boxShadow: c.shadowPage,
          },
          corners,
          place,
        ]}
      >
        <Animated.View
          style={[
            {
              flex: 1,
              overflow: "hidden",
              borderBottomLeftRadius: RADIUS.card,
              borderBottomRightRadius: RADIUS.card,
            },
            corners,
          ]}
        >
          <Card
            ref={card}
            threadId={item.id}
            name={item.name}
            ask={item.ask}
            mode={mode}
            front={front}
            height={height}
            strip={strip}
            bottom={SPACE.inset}
            x={x}
            lift={lift}
            onLeave={(s) => onLeave(item.id, s)}
            menuGroups={menuGroups}
          />
          <Animated.View pointerEvents="none" style={[{ position: "absolute", inset: 0 }, cover]} />
        </Animated.View>
      </Animated.View>
    </>
  );
}

/** "Later" and "Done" on the desk, uncovered by the page as it is pushed aside. */
function Words({ x, height }: { x: SharedValue<number>; height: number }) {
  const later = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [-104, -40, 0], [1, 0.35, 0], "clamp"),
  }));
  const done = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [0, 40, 104], [0, 0.35, 1], "clamp"),
  }));
  const at = { position: "absolute", top: height * 0.36, zIndex: 2 } as const;
  return (
    <>
      <Animated.View pointerEvents="none" style={[at, { left: 36 }, done]}>
        <Txt size="ask" medium>
          Done
        </Txt>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[at, { right: 36 }, later]}>
        <Txt size="ask" medium>
          Later
        </Txt>
      </Animated.View>
    </>
  );
}
