// One conversation in the list, with swipe actions: right = archive (or restore), left = snooze, long left =
// trash. A long press starts multi-select; while selecting, taps toggle the row and swipes are off. The drag runs on the UI thread (Reanimated worklets); the action and haptics run on the JS thread once a
// threshold is crossed or the finger lifts. The thresholds and the action choice come from vm/swipe.ts.
import type { Avatar } from "@akatsuki/wire";
import { memo, useCallback, useEffect } from "react";
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import * as haptics from "../lib/haptics";
import { useTheme } from "../theme/ThemeProvider";
import {
  SWIPE_LONG,
  SWIPE_SHORT,
  type SwipeAction,
  type SwipeActionId,
  type SwipeSides,
  swipeResult,
} from "../vm/swipe";
import type { ThreadRowModel } from "../vm/threadList";
import { Icon, type IconName } from "./Icon";
import { SenderAvatar } from "./SenderAvatar";
import { Txt } from "./ui";

const SWIPE_ICON: Record<SwipeActionId, IconName> = {
  archive: "archive",
  moveToInbox: "inbox",
  untrash: "undo",
  notSpam: "inbox",
  snooze: "clock",
  trash: "trash",
};

export interface ThreadRowProps {
  model: ThreadRowModel;
  avatar?: Avatar | null;
  sides: SwipeSides;
  selected: boolean;
  active?: boolean;
  onOpen: (id: string) => void;
  onSwipe: (id: string, action: SwipeAction) => void;
  onLongPress?: (id: string) => void;
  /** The list is in selection mode. */
  selecting?: boolean;
  /** This row is in the selection. */
  checked?: boolean;
  onToggle?: (id: string) => void;
}

function ThreadRowImpl({
  model,
  avatar,
  sides,
  selected,
  active = false,
  onOpen,
  onSwipe,
  onLongPress,
  selecting = false,
  checked = false,
  onToggle,
}: ThreadRowProps) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const width = useSharedValue(0);
  const x = useSharedValue(0);
  const stage = useSharedValue(0);
  const hasLeading = sides.leading !== null;
  const hasShort = sides.trailing[0] !== null;
  const hasLong = sides.trailing[1] !== null;

  const release = useCallback(
    (dx: number) => {
      const action = swipeResult(dx, width.value, sides);
      if (action) {
        haptics.impact();
        onSwipe(model.id, action);
      }
      // Rows that stay in this view (or a failed action) spring back.
      if (!action?.removes) x.value = reduced ? 0 : withSpring(0, { damping: 20, stiffness: 300 });
    },
    [width, sides, onSwipe, model.id, x, reduced],
  );

  // FlashList recycles row components: a reused row starts centred.
  // biome-ignore lint/correctness/useExhaustiveDependencies: model.id is the trigger (a recycled row shows another thread)
  useEffect(() => {
    x.value = 0;
    stage.value = 0;
  }, [model.id, x, stage]);

  const pan = usePanGesture({
    enabled: !selecting,
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      "worklet";
      const dx = e.translationX;
      x.value = dx > 0 && !hasLeading ? 0 : dx < 0 && !hasShort ? 0 : dx;
      const w = width.value;
      const f = w > 0 ? Math.abs(x.value) / w : 0;
      const next =
        x.value > 0 ? (f >= SWIPE_SHORT ? 1 : 0) : f >= SWIPE_LONG && hasLong ? 2 : f >= SWIPE_SHORT ? 1 : 0;
      if (next !== stage.value) {
        stage.value = next;
        scheduleOnRN(haptics.tick);
      }
    },
    onDeactivate: () => {
      "worklet";
      const dx = x.value;
      const armed = stage.value > 0;
      const w = width.value;
      stage.value = 0;
      if (armed) {
        // Reduced motion: no slide-out; the row simply goes (spec §4.3).
        x.value = reduced ? (dx > 0 ? w : -w) : withTiming(dx > 0 ? w : -w, { duration: 160 });
        scheduleOnRN(release, dx);
      } else {
        x.value = reduced ? 0 : withSpring(0, { damping: 20, stiffness: 300 });
      }
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const leadStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [0, width.value * SWIPE_SHORT], [0.35, 1], "clamp"),
  }));
  const trailStyle = useAnimatedStyle(() => ({
    opacity: interpolate(-x.value, [0, width.value * SWIPE_SHORT], [0.35, 1], "clamp"),
  }));
  const longStyle = useAnimatedStyle(() => ({ opacity: -x.value >= width.value * SWIPE_LONG ? 1 : 0 }));

  // A swiped-away row snaps back if the action did not remove it (e.g. "Move to Inbox" in All mail).
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      width.value = e.nativeEvent.layout.width;
      x.value = 0;
    },
    [width, x],
  );

  const actions = [sides.leading, ...sides.trailing].filter(Boolean).map((a) => ({
    name: a!.id,
    label: a!.label,
  }));

  return (
    <View
      onLayout={onLayout}
      style={{
        backgroundColor: t.colors.background,
      }}
    >
      <View
        style={[StyleSheet.absoluteFill, { flexDirection: "row" }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {/* Right: ink (archive, restore). Left: neutral (snooze); a long left swipe turns accent (Trash). */}
        <Animated.View
          style={[
            {
              flex: 1,
              backgroundColor: t.colors.foreground,
              flexDirection: "row",
              alignItems: "center",
              gap: t.space[1],
              paddingLeft: 20,
            },
            leadStyle,
          ]}
        >
          {sides.leading ? (
            <>
              <Icon name={SWIPE_ICON[sides.leading.id]} color={t.colors.background} />
              <Txt variant="bodyStrong" tone="inverse">
                {sides.leading.label}
              </Txt>
            </>
          ) : null}
        </Animated.View>
        <Animated.View
          style={[
            {
              flex: 1,
              backgroundColor: t.colors.surfaceStrong,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: t.space[1],
              paddingRight: 20,
            },
            trailStyle,
          ]}
        >
          {sides.trailing[0] ? (
            <>
              <Txt variant="bodyStrong">{sides.trailing[0].label}</Txt>
              <Icon name={SWIPE_ICON[sides.trailing[0].id]} />
            </>
          ) : null}
          {sides.trailing[1] ? (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: t.colors.accent,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  gap: t.space[1],
                  paddingRight: 20,
                },
                longStyle,
              ]}
            >
              <Txt variant="bodyStrong" tone="onAccent">
                {sides.trailing[1].label}
              </Txt>
              <Icon name={SWIPE_ICON[sides.trailing[1].id]} color={t.colors.onAccent} />
            </Animated.View>
          ) : null}
        </Animated.View>
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ backgroundColor: t.colors.background }, rowStyle]}>
          <Pressable
            onPress={() => (selecting && onToggle ? onToggle(model.id) : onOpen(model.id))}
            onLongPress={onLongPress ? () => onLongPress(model.id) : undefined}
            delayLongPress={350}
            accessibilityRole={selecting ? "checkbox" : "button"}
            accessibilityState={selecting ? { checked } : active ? { selected: true } : undefined}
            accessibilityLabel={model.accessibilityLabel}
            accessibilityHint={selecting ? "Adds or removes it from the selection" : "Opens the conversation"}
            accessibilityActions={
              selecting ? [] : [...actions, ...(onLongPress ? [{ name: "select", label: "Select" }] : [])]
            }
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === "select") return onLongPress?.(model.id);
              const a = [sides.leading, ...sides.trailing].find((s) => s?.id === e.nativeEvent.actionName);
              if (a) onSwipe(model.id, a);
            }}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "flex-start",
              gap: 12,
              paddingHorizontal: 20,
              backgroundColor:
                checked || pressed || selected
                  ? t.colors.surfaceStrong
                  : active
                    ? t.colors.surface
                    : t.colors.background,
            })}
          >
            <View style={{ width: 42, alignItems: "center", marginTop: selecting ? 30 : 15 }}>
              {selecting ? (
                <View
                  style={{
                    width: 25,
                    height: 25,
                    borderRadius: 13,
                    borderWidth: 1.5,
                    borderColor: checked ? t.colors.accent : t.colors.border,
                    backgroundColor: checked ? t.colors.accent : "transparent",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {checked ? (
                    <Icon name="check" size={15} color={t.colors.onAccent} strokeWidth={2.25} />
                  ) : null}
                </View>
              ) : (
                <SenderAvatar
                  name={model.avatar.name ?? ""}
                  colorKey={model.avatar.key}
                  email={model.avatar.email}
                  avatar={avatar}
                  unread={model.unread}
                  ringColor={
                    selected ? t.colors.surfaceStrong : active ? t.colors.surface : t.colors.background
                  }
                />
              )}
            </View>
            <View
              style={{
                flex: 1,
                gap: 1,
                paddingVertical: 13,
                opacity: model.pending ? 0.75 : 1,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: t.colors.borderSubtle,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Txt
                  variant={model.unread ? "unread" : "bodyStrong"}
                  numberOfLines={1}
                  style={{ flex: 1, fontSize: 17, lineHeight: 22 }}
                >
                  {model.sender}
                </Txt>
                {model.hasAttachments ? <Icon name="paperclip" size={14} color={t.colors.muted} /> : null}
                {model.starred ? <Icon name="star" size={14} color={t.colors.accentText} filled /> : null}
                <Txt variant="meta" tone="muted" style={{ fontSize: 13, fontVariant: ["tabular-nums"] }}>
                  {model.date}
                </Txt>
              </View>
              <Txt
                variant={model.unread ? "bodyStrong" : "body"}
                tone={model.unread ? "text" : "secondary"}
                style={{ fontSize: 15, lineHeight: 20 }}
                numberOfLines={1}
              >
                {model.hasDraft ? (
                  <Txt variant="meta" tone="accent">
                    Draft ·{" "}
                  </Txt>
                ) : null}
                {model.needsReply ? (
                  <Txt variant="meta" tone="accent">
                    Needs reply ·{" "}
                  </Txt>
                ) : null}
                {model.subject}
              </Txt>
              {model.badge || model.snippet ? (
                <Txt variant="body" tone="muted" numberOfLines={1} style={{ fontSize: 15, lineHeight: 20 }}>
                  {model.badge ?? model.snippet}
                </Txt>
              ) : null}
            </View>
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

export const ThreadRow = memo(ThreadRowImpl);
