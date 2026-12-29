// The way in asks one thing at a time: what it is about large on the page, the question on the paper, and the paper
// stays above the keyboard.
import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { clear } from "../kit/Fade";
import { useKeyboard } from "../kit/keyboard";
import { FloatingLine } from "../kit/Line";
import { TopBar } from "../kit/TopBar";
import { Txt } from "../kit/Txt";
import { MOTION, RADIUS, SPACE, useFocus } from "../theme";

export function AskPage({
  title,
  lead,
  left,
  right,
  children,
  paper,
  below,
  step,
}: {
  title: string;
  lead?: string;
  left?: ReactNode;
  right?: ReactNode;
  /** On the page, under the title. */
  children?: ReactNode;
  /** The question and its answer. */
  paper?: ReactNode;
  /** Under the paper, for what has to be there and is not looked for. The keyboard covers it. */
  below?: ReactNode;
  /** Changes with the question, so that a new one arrives softly. */
  step?: string;
}) {
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboard();
  const rest = Math.max(insets.bottom - 8, SPACE.inset);
  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(rest, keyboard.height.get() + SPACE.inset),
  }));
  const quiet = useAnimatedStyle(() => ({ display: keyboard.height.get() > 0 ? "none" : "flex" }));
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <Animated.View style={[{ flex: 1 }, lift]}>
        <ScrollView
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{
            paddingTop: insets.top + Math.min(68, height * 0.08),
            paddingBottom: 28,
            // With a question to answer, the words stand right above it, where the thumb and the eye are.
            flexGrow: paper ? 1 : undefined,
            justifyContent: paper ? "flex-end" : undefined,
            maxWidth: 560,
            width: "100%",
            alignSelf: "center",
          }}
        >
          <Animated.View key={step} entering={FadeIn.duration(MOTION.base)}>
            <Txt
              size="title"
              medium
              accessibilityRole="header"
              style={{ paddingHorizontal: SPACE.edge, maxWidth: 380 }}
            >
              {title}
            </Txt>
            {lead ? (
              <Txt
                size="body"
                tone="soft"
                style={{ paddingHorizontal: SPACE.edge, marginTop: 12, maxWidth: 380 }}
              >
                {lead}
              </Txt>
            ) : null}
            {children}
          </Animated.View>
        </ScrollView>
        {paper ? (
          <LinearGradient
            pointerEvents="none"
            colors={[clear(c.page), c.page]}
            style={{ height: 28, marginTop: -28 }}
          />
        ) : null}
        {paper ? (
          <View
            style={{
              marginHorizontal: SPACE.inset,
              borderRadius: RADIUS.paper,
              backgroundColor: c.paper,
              borderWidth: 0.5,
              borderColor: c.paperLine,
              boxShadow: c.shadow,
              maxWidth: 560,
              flexShrink: 0,
            }}
          >
            {paper}
          </View>
        ) : null}
        {below ? <Animated.View style={quiet}>{below}</Animated.View> : null}
      </Animated.View>
      <TopBar left={left} right={right} />
      <FloatingLine top />
    </View>
  );
}

/** What is wrong with an answer, or a quiet note about it. The space is always there, so nothing jumps. */
export function Under({ problem, note }: { problem?: string | null; note?: string | null }) {
  return (
    <View style={{ minHeight: 28, justifyContent: "center" }}>
      <Txt
        testID="problem"
        tone={problem ? "alert" : "soft"}
        accessibilityLiveRegion="polite"
        accessibilityRole={problem ? "alert" : undefined}
      >
        {problem ?? note ?? ""}
      </Txt>
    </View>
  );
}
