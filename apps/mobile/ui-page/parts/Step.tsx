// A page with one question on it: signing in, connecting mail, saying yes or no to Akatsuki. The sentence stands at the
// top, the answer at the bottom under the thumb, and the answer rises with the keyboard.
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { edge, MARGIN, MEASURE, MOTION, usePage } from "../theme";
import { Appear } from "./Appear";
import { useKeyboardInset } from "./keyboard";
import { Type } from "./Type";

export function Step({
  id,
  title,
  text,
  top,
  children,
  below,
  room = 170,
}: {
  /** Another one fades in as a new page. */
  id: string;
  title: string;
  /** What it means, in the page's own type. */
  text?: ReactNode;
  /** The way back, top left. */
  top?: ReactNode;
  children?: ReactNode;
  below: ReactNode;
  /** How much of the page the answer covers. */
  room?: number;
}) {
  const p = usePage();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const base = Math.max(insets.bottom, 16);
  const lift = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, keyboard.height.value + 12 - base) }],
  }));
  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <Animated.ScrollView
        key={id}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "web" ? "none" : "interactive"}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: base + room }}
      >
        <Appear
          duration={MOTION.turn}
          style={{ width: "100%", maxWidth: MEASURE, alignSelf: "center", paddingHorizontal: MARGIN }}
        >
          <View style={{ height: 44, flexDirection: "row", justifyContent: "space-between" }}>{top}</View>
          <Type as="title" accessibilityRole="header" style={{ marginTop: 28 }}>
            {title}
          </Type>
          {typeof text === "string" ? (
            <Type as="past" ink="soft" style={{ marginTop: 14 }}>
              {text}
            </Type>
          ) : (
            text
          )}
          <View style={{ paddingTop: 28 }}>{children}</View>
        </Appear>
      </Animated.ScrollView>
      <Animated.View
        pointerEvents="box-none"
        style={[
          { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center" },
          { paddingTop: 28, paddingBottom: base },
          edge(p, "bottom", base + room - 60, base + room - 20),
          lift,
        ]}
      >
        <View
          pointerEvents="box-none"
          style={{ width: "100%", maxWidth: MEASURE, paddingHorizontal: MARGIN, gap: 4 }}
        >
          {below}
        </View>
      </Animated.View>
    </View>
  );
}
