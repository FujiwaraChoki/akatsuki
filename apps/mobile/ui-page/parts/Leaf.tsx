// A leaf: a sheet of the same paper that rises from the bottom while the page behind falls to a quarter of its ink.
// Menus, times, labels, recipients and people are leaves. One at a time; a new one takes the place of the old one.
// Close it with the veil, by pulling it down, with Escape, or with VoiceOver's scrub.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useOverlayFrame } from "../../src/lib/fold";
import { MARGIN, MOTION, usePage } from "../theme";
import { unread } from "./a11y";
import { useKeyboardInset } from "./keyboard";
import { Type } from "./Type";

interface LeafApi {
  open(content: ReactNode, options?: { label?: string }): void;
  close(): void;
  isOpen: boolean;
}
const Ctx = createContext<LeafApi | null>(null);

export function useLeaf(): LeafApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLeaf outside LeafHost");
  return v;
}

interface Shown {
  id: number;
  content: ReactNode;
  label: string;
}

export function LeafHost({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [closing, setClosing] = useState(false);
  const id = useRef(0);
  const open = useCallback((content: ReactNode, options: { label?: string } = {}) => {
    Keyboard.dismiss();
    setClosing(false);
    setShown({ id: ++id.current, content, label: options.label ?? "Options" });
  }, []);
  const close = useCallback(() => setClosing(true), []);
  const gone = useCallback(() => {
    setShown(null);
    setClosing(false);
  }, []);
  const api = useMemo(
    () => ({ open, close, isOpen: shown !== null && !closing }),
    [open, close, shown, closing],
  );
  return (
    <Ctx.Provider value={api}>
      <View style={{ flex: 1 }} {...unread(shown !== null)}>
        {children}
      </View>
      {shown ? (
        <Sheet key={shown.id} label={shown.label} closing={closing} onClose={close} onGone={gone}>
          {shown.content}
        </Sheet>
      ) : null}
    </Ctx.Provider>
  );
}

function Sheet({
  label,
  closing,
  onClose,
  onGone,
  children,
}: {
  label: string;
  closing: boolean;
  onClose: () => void;
  onGone: () => void;
  children: ReactNode;
}) {
  const p = usePage();
  const insets = useSafeAreaInsets();
  const frame = useOverlayFrame();
  const reduced = useReducedMotion();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardInset();
  /** 0 away, 1 in place. */
  const at = useSharedValue(0);
  const pulled = useSharedValue(0);
  const size = useSharedValue(height);

  useEffect(() => {
    at.value = reduced ? withTiming(1, { duration: MOTION.quick }) : withSpring(1, MOTION.spring);
  }, [at, reduced]);
  useEffect(() => {
    if (!closing) return;
    Keyboard.dismiss();
    at.value = withTiming(
      0,
      { duration: reduced ? MOTION.quick : MOTION.turn, easing: MOTION.ease },
      (done) => {
        if (done) scheduleOnRN(onGone);
      },
    );
  }, [closing, at, reduced, onGone]);
  useEffect(() => {
    if (Platform.OS === "web") {
      const key = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      };
      window.addEventListener("keydown", key, true);
      return () => window.removeEventListener("keydown", key, true);
    }
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const pan = usePanGesture({
    activeOffsetY: 8,
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      "worklet";
      pulled.value = e.translationY > 0 ? e.translationY : e.translationY / 8;
    },
    onDeactivate: (e) => {
      "worklet";
      if (e.translationY > 90 || e.velocityY > 700) scheduleOnRN(onClose);
      else pulled.value = withSpring(0, MOTION.spring);
    },
  });

  const veil = useAnimatedStyle(() => ({ opacity: at.value }));
  const base = Math.max(insets.bottom - 12, 10);
  const sheet = useAnimatedStyle(() => ({
    opacity: reduced ? at.value : 1,
    transform: [
      {
        translateY:
          pulled.value +
          (reduced ? 0 : interpolate(at.value, [0, 1], [size.value + base + 40, 0])) -
          Math.max(0, keyboard.height.value + 8 - base),
      },
    ],
  }));

  return (
    <View
      style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      <Animated.View style={[{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }, veil]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{ flex: 1, backgroundColor: p.veil }}
        />
      </Animated.View>
      <Animated.View
        accessibilityLabel={label}
        onLayout={(e) => {
          size.value = e.nativeEvent.layout.height;
        }}
        style={[
          {
            position: "absolute",
            left: frame.left + 8,
            right: frame.right + 8,
            bottom: base,
            maxWidth: 560,
            marginHorizontal: "auto",
            maxHeight: height - insets.top - 24,
            borderRadius: 36,
            borderCurve: "continuous",
            backgroundColor: p.leaf,
            boxShadow: p.shadow,
            overflow: "hidden",
          },
          sheet,
        ]}
      >
        {children}
        {/* The part to pull it by; the rest of the leaf scrolls. */}
        <GestureDetector gesture={pan}>
          <View style={{ position: "absolute", left: 0, right: 0, top: 0, height: 28, alignItems: "center" }}>
            <View style={{ width: 36, height: 4, marginTop: 8, borderRadius: 2, backgroundColor: p.rule }} />
          </View>
        </GestureDetector>
      </Animated.View>
    </View>
  );
}

/** What a leaf holds: a title in the page's own type, then its lines. */
/** The side of the picture beside a leaf's title. */
export const FACE = 44;

export function LeafBody({
  title,
  face,
  children,
  footer,
  scroll = true,
}: {
  title?: string;
  /** At the right of the title: the picture of who this is about. */
  face?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
}) {
  const { height } = useWindowDimensions();
  const inside = (
    <View style={{ paddingHorizontal: MARGIN, paddingTop: 30, paddingBottom: footer ? 8 : 20 }}>
      {title ? (
        <Type
          as="past"
          accessibilityRole="header"
          style={{ marginBottom: 12, paddingRight: face ? FACE + 16 : 0 }}
        >
          {title}
        </Type>
      ) : null}
      {face ? <View style={{ position: "absolute", top: 30, right: MARGIN }}>{face}</View> : null}
      {children}
    </View>
  );
  return (
    <>
      {scroll ? (
        <ScrollView
          bounces={false}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={{ flexGrow: 0, flexShrink: 1, maxHeight: height * 0.72 }}
        >
          {inside}
        </ScrollView>
      ) : (
        inside
      )}
      {footer ? <View style={{ padding: 12, paddingTop: 8 }}>{footer}</View> : null}
    </>
  );
}

/** One line of a leaf: words, and what belongs to them at the right. */
export function LeafLine({
  title,
  detail,
  note,
  onPress,
  ink = "full",
  selected,
}: {
  title: string;
  detail?: string | null;
  /** Under the title. */
  note?: string | null;
  onPress: () => void;
  ink?: "full" | "soft" | "faint" | "accent";
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, note, detail].filter(Boolean).join(", ")}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 46,
        paddingVertical: 11,
        flexDirection: "row",
        alignItems: "baseline",
        gap: 16,
        opacity: pressed ? 0.45 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <Type as="word" ink={ink}>
          {title}
        </Type>
        {note ? (
          <Type as="note" ink="faint" numberOfLines={4} style={{ marginTop: 2 }}>
            {note}
          </Type>
        ) : null}
      </View>
      {detail ? (
        <Type as="note" ink="faint" style={{ fontVariant: ["tabular-nums"] }}>
          {detail}
        </Type>
      ) : null}
    </Pressable>
  );
}
