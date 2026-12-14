// Home keeps a short preview in the list. Selection reveals the subject, reason,
// and actions. Swipe right to archive, left to snooze until tomorrow.
import type { Avatar } from "@akatsuki/wire";
import { memo, useCallback, useState } from "react";
import { type LayoutChangeEvent, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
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
import type { HomeItemModel } from "../vm/home";
import { SWIPE_SHORT, type SwipeSides, swipeResult } from "../vm/swipe";
import { HeaderButton } from "./Header";
import { Icon } from "./Icon";
import { SenderAvatar } from "./SenderAvatar";
import { AppTextInput, Button, NO_OUTLINE, Txt } from "./ui";

/** Archive (right) and Tomorrow (left); no long swipe. */
const SIDES: SwipeSides = {
  leading: { id: "archive", label: "Archive", removes: true },
  trailing: [{ id: "snooze", label: "Tomorrow", removes: true }, null],
};

export type HomeAction = "reply" | "archive" | "tomorrow" | "open";

export interface HomeItemProps {
  model: HomeItemModel;
  avatar: Avatar | null | undefined;
  selected: boolean;
  replying: boolean;
  draft: string;
  onAction: (id: string, action: HomeAction) => void;
  onSelect: (id: string) => void;
  onDraft: (id: string, text: string) => void;
  onSend: (id: string) => void;
  onOpenInComposer: (id: string) => void;
  onCancelReply: (id: string) => void;
  sending?: boolean;
  onLayout?: (id: string, e: LayoutChangeEvent) => void;
  /** Called when the inline reply box lays out (the screen scrolls it into view). */
  onReplyLayout?: (id: string, e: LayoutChangeEvent) => void;
}

function HomeItemImpl({
  model,
  avatar,
  selected,
  replying,
  draft,
  onAction,
  onSelect,
  onDraft,
  onSend,
  onOpenInComposer,
  onCancelReply,
  sending = false,
  onLayout,
  onReplyLayout,
}: HomeItemProps) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const stage = useSharedValue(0);
  const surface = selected ? t.colors.surface : t.colors.background;

  const release = useCallback(
    (dx: number) => {
      const action = swipeResult(dx, width, SIDES);
      if (action) {
        haptics.impact();
        onAction(model.id, action.id === "archive" ? "archive" : "tomorrow");
        // The item normally leaves Home at once; if the action could not run it stays, so bring it back.
        setTimeout(() => {
          x.value = reduced ? 0 : withSpring(0, { damping: 20, stiffness: 300 });
        }, 700);
      } else x.value = reduced ? 0 : withSpring(0, { damping: 20, stiffness: 300 });
    },
    [width, onAction, model.id, x, reduced],
  );

  const pan = usePanGesture({
    enabled: !replying,
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      "worklet";
      x.value = e.translationX;
      const f = width > 0 ? Math.abs(x.value) / width : 0;
      const next = f >= SWIPE_SHORT ? 1 : 0;
      if (next !== stage.value) {
        stage.value = next;
        scheduleOnRN(haptics.tick);
      }
    },
    onDeactivate: () => {
      "worklet";
      const dx = x.value;
      const armed = stage.value > 0;
      stage.value = 0;
      if (armed) {
        x.value = reduced
          ? dx > 0
            ? width
            : -width
          : withTiming(dx > 0 ? width : -width, { duration: 160 });
        scheduleOnRN(release, dx);
      } else x.value = reduced ? 0 : withSpring(0, { damping: 20, stiffness: 300 });
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const leadStyle = useAnimatedStyle(() => ({
    opacity: x.value > 0 ? interpolate(x.value, [0, width * SWIPE_SHORT], [0.35, 1], "clamp") : 0,
  }));
  const trailStyle = useAnimatedStyle(() => ({
    opacity: x.value < 0 ? interpolate(-x.value, [0, width * SWIPE_SHORT], [0.35, 1], "clamp") : 0,
  }));

  const layout = useCallback(
    (e: LayoutChangeEvent) => {
      setWidth(e.nativeEvent.layout.width);
      onLayout?.(model.id, e);
    },
    [onLayout, model.id],
  );

  const body = (
    <View style={{ flex: 1, minWidth: 0, opacity: model.pending ? 0.75 : 1 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, paddingRight: replying ? 0 : 35 }}>
        <Txt
          variant={model.unread ? "unread" : "bodyStrong"}
          numberOfLines={1}
          style={{ fontSize: 17, lineHeight: 22, flexShrink: 1 }}
        >
          {model.name}
        </Txt>
        <Txt variant="meta" tone="muted" numberOfLines={1} style={{ fontSize: 13, flexShrink: 2 }}>
          {model.detail}
        </Txt>
      </View>
      <Txt variant="body" tone="secondary" numberOfLines={selected ? undefined : 2} style={{ marginTop: 3 }}>
        {model.what || model.subject}
      </Txt>
      {model.what && selected ? (
        <Txt variant="meta" tone="muted" numberOfLines={1} style={{ marginTop: 5 }}>
          {model.subject}
        </Txt>
      ) : null}
    </View>
  );

  return (
    <View onLayout={layout} style={{ marginHorizontal: -12, borderRadius: t.radius.lg, overflow: "hidden" }}>
      <View
        style={[StyleSheet.absoluteFill, { flexDirection: "row" }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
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
          <Icon name="archive" color={t.colors.background} />
          <Txt variant="bodyStrong" tone="inverse">
            Archive
          </Txt>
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
          <Txt variant="bodyStrong">Tomorrow</Txt>
          <Icon name="clock" />
        </Animated.View>
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ backgroundColor: surface }, rowStyle]}>
          <Pressable
            onPress={() => onAction(model.id, "open")}
            onLongPress={() => {
              haptics.tick();
              onSelect(model.id);
            }}
            delayLongPress={350}
            accessibilityRole="button"
            accessibilityLabel={model.accessibilityLabel}
            accessibilityHint="Opens the conversation"
            accessibilityState={{ selected }}
            accessibilityActions={[
              { name: "reply", label: "Reply" },
              { name: "archive", label: "Archive" },
              { name: "tomorrow", label: "Snooze until tomorrow" },
            ]}
            onAccessibilityAction={(e) => onAction(model.id, e.nativeEvent.actionName as HomeAction)}
            style={({ pressed }) => ({
              flexDirection: "row",
              gap: 12,
              paddingHorizontal: 12,
              paddingTop: 15,
              paddingBottom: replying || selected ? 8 : 15,
              backgroundColor: pressed && !selected ? t.colors.surface : surface,
            })}
          >
            <View style={{ marginTop: 1 }}>
              <SenderAvatar
                name={model.name}
                email={model.email}
                avatar={avatar}
                unread={model.unread}
                ringColor={surface}
              />
            </View>
            {body}
          </Pressable>
          {!replying ? (
            <View style={{ position: "absolute", top: 4, right: 0 }}>
              <HeaderButton
                label={`Reply to ${model.name}`}
                icon="reply"
                onPress={() => onAction(model.id, "reply")}
              />
            </View>
          ) : null}
          {selected && !replying ? (
            <View
              style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingLeft: 54, paddingBottom: 8 }}
            >
              <Button
                title="Archive"
                variant="ghost"
                compact
                icon={<Icon name="archive" size={16} color={t.colors.tertiary} />}
                onPress={() => onAction(model.id, "archive")}
              />
              <Button
                title="Tomorrow"
                accessibilityLabel="Snooze until tomorrow"
                variant="ghost"
                compact
                icon={<Icon name="clock" size={16} color={t.colors.tertiary} />}
                onPress={() => onAction(model.id, "tomorrow")}
              />
            </View>
          ) : null}
          {replying ? (
            <View
              onLayout={(e) => onReplyLayout?.(model.id, e)}
              style={{ paddingHorizontal: 12, paddingBottom: 12 }}
            >
              <ReplyBox
                to={model.name}
                draft={draft}
                sending={sending}
                onChange={(v) => onDraft(model.id, v)}
                onSend={() => onSend(model.id)}
                onOpenInComposer={() => onOpenInComposer(model.id)}
                onCancel={() => onCancelReply(model.id)}
              />
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** Keep Send and Cancel on one row, with the full composer beside the recipient. */
function ReplyBox({
  to,
  draft,
  sending,
  onChange,
  onSend,
  onOpenInComposer,
  onCancel,
}: {
  to: string;
  draft: string;
  sending: boolean;
  onChange: (text: string) => void;
  onSend: () => void;
  onOpenInComposer: () => void;
  onCancel: () => void;
}) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const empty = draft.trim() === "";
  return (
    <View
      style={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: t.colors.borderSubtle,
        borderRadius: 18,
        backgroundColor: t.colors.background,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 14, minHeight: 44 }}>
        <Txt variant="meta" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
          To {to}
        </Txt>
        {!sending ? (
          <HeaderButton label="Open in composer" icon="external" onPress={onOpenInComposer} />
        ) : null}
      </View>
      <AppTextInput
        accessibilityLabel={`Reply to ${to}`}
        value={draft}
        onChangeText={onChange}
        autoFocus
        multiline
        textAlignVertical="top"
        placeholder="Write a reply"
        placeholderTextColor={t.colors.muted}
        selectionColor={t.colors.dawn}
        cursorColor={t.colors.dawn}
        editable={!sending}
        style={[
          t.text.reading,
          {
            minHeight: 72,
            maxHeight: Math.max(72, Math.min(240, height / 4)),
            color: t.colors.text,
            paddingHorizontal: 14,
            paddingVertical: 8,
          },
          NO_OUTLINE,
        ]}
      />
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 10,
          paddingBottom: 10,
          flexWrap: "wrap",
        }}
      >
        <Button
          title="Cancel"
          variant="ghost"
          compact
          disabled={sending}
          onPress={onCancel}
          style={{ minHeight: 44 }}
        />
        <View style={{ flex: 1 }} />
        <Button
          title="Send"
          variant="brand"
          compact
          busy={sending}
          disabled={empty}
          onPress={onSend}
          accessibilityLabel={`Send to ${to}`}
          style={{ minHeight: 44, paddingHorizontal: 22 }}
        />
      </View>
    </View>
  );
}

export const HomeItem = memo(HomeItemImpl);
