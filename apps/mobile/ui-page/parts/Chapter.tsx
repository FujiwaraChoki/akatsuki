// A screen that lies behind today: the index, a search, the settings. Its way back stands top left in a word, and its
// title comes back small in the middle once it has scrolled away.
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import Animated, {
  interpolate,
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useShortcuts } from "../../src/state/keyboard";
import { MARGIN, MEASURE } from "../theme";
import { Edge } from "./Edge";
import { closeRow } from "./Swipe";
import { Type, Word } from "./Type";

/** Where the title begins, under the status bar and the line of words. */
export const CHAPTER_TOP = 64;

export function goBack(): void {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

export function useChapterScroll() {
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.value = e.contentOffset.y;
    },
    onBeginDrag: () => {
      scheduleOnRN(closeRow);
    },
  });
  return { y, onScroll };
}

export function ChapterTop({
  y,
  title,
  back = "Today",
  onBack = goBack,
  onEscape,
  right,
}: {
  y: SharedValue<number>;
  /** Small, in the middle, once the large one is gone. */
  title: string;
  back?: string;
  onBack?: () => void;
  /** The Escape key, when it is not the word at the top left. */
  onEscape?: () => void;
  right?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const cover = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [2, 18], [0, 1], "clamp") }));
  const small = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [56, 92], [0, 1], "clamp") }));
  useShortcuts("list", { "nav.back": onEscape ?? onBack });
  return (
    <>
      <Edge style={cover} height={insets.top + 48}>
        <Animated.View style={[{ height: 44, justifyContent: "center", paddingHorizontal: 96 }, small]}>
          <Type as="note" ink="soft" numberOfLines={1}>
            {title}
          </Type>
        </Animated.View>
      </Edge>
      <View
        pointerEvents="box-none"
        style={{ position: "absolute", left: 0, right: 0, top: 0, alignItems: "center" }}
      >
        <View
          pointerEvents="box-none"
          style={{
            width: "100%",
            maxWidth: MEASURE,
            flexDirection: "row",
            justifyContent: "space-between",
            gap: 22,
            paddingTop: insets.top + 4,
            paddingHorizontal: MARGIN,
          }}
        >
          <Word onPress={onBack} accessibilityLabel={`Back to ${back}`}>
            {back}
          </Word>
          <View style={{ flexDirection: "row", gap: 22 }}>{right}</View>
        </View>
      </View>
    </>
  );
}

/** A chapter that is read from top to bottom: settings and their pages. */
export function Chapter({
  title,
  lead,
  back,
  onBack,
  right,
  children,
  below,
}: {
  title: string;
  /** Under the title, quieter. */
  lead?: ReactNode;
  back?: string;
  onBack?: () => void;
  right?: ReactNode;
  children: ReactNode;
  /** Over the lower edge: a button. */
  below?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { y, onScroll } = useChapterScroll();
  return (
    <View style={{ flex: 1 }}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === "web" ? "none" : "interactive"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{
          paddingTop: insets.top + CHAPTER_TOP,
          paddingBottom: insets.bottom + (below ? 110 : 48),
        }}
      >
        <View style={{ width: "100%", maxWidth: MEASURE, alignSelf: "center", paddingHorizontal: MARGIN }}>
          <Type as="title" accessibilityRole="header">
            {title}
          </Type>
          {typeof lead === "string" ? (
            <Type as="past" ink="faint" style={{ paddingTop: 6 }}>
              {lead}
            </Type>
          ) : (
            lead
          )}
          <View style={{ paddingTop: 28 }}>{children}</View>
        </View>
      </Animated.ScrollView>
      <ChapterTop
        y={y}
        title={title}
        {...(back !== undefined && { back })}
        {...(onBack && { onBack })}
        right={right}
      />
      {below}
    </View>
  );
}
