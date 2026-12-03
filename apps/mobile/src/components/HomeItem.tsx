// One conversation on Home (D-140, mockup "B · Briefing v3", phone mode): a 36pt avatar with an ink unread dot,
// the name (600 when unread) and the quiet why line, the "what" line at 15, the subject small in tertiary. Tap opens
// the conversation; the reply icon opens an inline reply addressed "To {name}" with Send and "Open in composer";
// a long press selects it and shows Reply, Done and Tomorrow. Swipe right is Done (archive, the ink layer), swipe
// left is Tomorrow (snooze to tomorrow morning, the neutral layer), like the list rows.
import type { Avatar } from "@akatsuki/wire";
import { memo, useCallback, useState } from "react";
import { type LayoutChangeEvent, Pressable, StyleSheet, TextInput, View } from "react-native";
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
import { Icon } from "./Icon";
import { SenderAvatar } from "./SenderAvatar";
import { Button, NO_OUTLINE, Txt } from "./ui";

/** Done (right) and Tomorrow (left); no long swipe. */
const SIDES: SwipeSides = {
  leading: { id: "archive", label: "Done", removes: true },
  trailing: [{ id: "snooze", label: "Tomorrow", removes: true }, null],
};

export type HomeAction = "reply" | "done" | "tomorrow" | "open";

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
  const surface = selected ? t.colors.surfaceStrong : t.colors.background;

  const release = useCallback(
    (dx: number) => {
      const action = swipeResult(dx, width, SIDES);
      if (action) {
        haptics.impact();
        onAction(model.id, action.id === "archive" ? "done" : "tomorrow");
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
    <View style={{ flex: 1, minWidth: 0, opacity: model.pending ? 0.8 : 1 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, paddingRight: 28 }}>
        <Txt
          numberOfLines={1}
          style={[
            model.unread ? t.text.unread : t.text.bodyStrong,
            { fontSize: 14, lineHeight: 19, flexShrink: 1 },
          ]}
        >
          {model.name}
        </Txt>
        <Txt variant="meta" tone="tertiary" numberOfLines={1} style={{ flexShrink: 2 }}>
          {model.why}
        </Txt>
      </View>
      {model.what ? (
        <Txt
          variant="body"
          numberOfLines={replying || selected ? undefined : 4}
          style={{ marginTop: 5, fontSize: 15, lineHeight: 23 }}
        >
          {model.what}
        </Txt>
      ) : null}
      <Txt variant="caption" tone="tertiary" numberOfLines={1} style={{ marginTop: 4, fontSize: 12.5 }}>
        {model.subject}
      </Txt>
      {selected && !replying ? (
        <View style={{ flexDirection: "row", gap: t.space[1], paddingTop: 14, flexWrap: "wrap" }}>
          <Button title="Reply" compact onPress={() => onAction(model.id, "reply")} />
          <Button title="Done" compact onPress={() => onAction(model.id, "done")} />
          <Button title="Tomorrow" compact onPress={() => onAction(model.id, "tomorrow")} />
        </View>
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
            Done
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
              { name: "done", label: "Done" },
              { name: "tomorrow", label: "Tomorrow" },
            ]}
            onAccessibilityAction={(e) => onAction(model.id, e.nativeEvent.actionName as HomeAction)}
            style={({ pressed }) => ({
              flexDirection: "row",
              gap: 12,
              paddingHorizontal: 12,
              paddingTop: 14,
              paddingBottom: replying ? 6 : 14,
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
          {/* Above the row's press target, so the icon is its own button. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Reply to ${model.name}`}
            onPress={() => onAction(model.id, "reply")}
            hitSlop={8}
            style={({ pressed }) => ({
              position: "absolute",
              top: 6,
              right: 4,
              width: 40,
              height: 36,
              alignItems: "center",
              justifyContent: "center",
              opacity: pressed ? 0.55 : 1,
            })}
          >
            <Icon name="reply" size={18} color={t.colors.muted} />
          </Pressable>
          {replying ? (
            <View
              onLayout={(e) => onReplyLayout?.(model.id, e)}
              style={{ paddingLeft: 60, paddingRight: 12, paddingBottom: 14 }}
            >
              <ReplyBox
                to={model.name}
                firstName={model.firstName}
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

/** The inline reply (mockup `.replybox`): "To {name}", the text, Send, Open in composer, Cancel. */
function ReplyBox({
  to,
  firstName,
  draft,
  sending,
  onChange,
  onSend,
  onOpenInComposer,
  onCancel,
}: {
  to: string;
  firstName: string;
  draft: string;
  sending: boolean;
  onChange: (text: string) => void;
  onSend: () => void;
  onOpenInComposer: () => void;
  onCancel: () => void;
}) {
  const t = useTheme();
  const empty = draft.trim() === "";
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: t.colors.border,
        borderRadius: t.radius.lg,
        backgroundColor: t.colors.background,
      }}
    >
      <Txt variant="caption" tone="muted" style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        To{" "}
        <Txt variant="caption" tone="secondary" style={{ fontFamily: t.text.bodyStrong.fontFamily }}>
          {to}
        </Txt>
      </Txt>
      <TextInput
        accessibilityLabel={`Reply to ${to}`}
        value={draft}
        onChangeText={onChange}
        autoFocus
        multiline
        textAlignVertical="top"
        placeholder={`Write to ${firstName}`}
        placeholderTextColor={t.colors.muted}
        selectionColor={t.colors.dawn}
        cursorColor={t.colors.dawn}
        editable={!sending}
        style={[
          t.text.reading,
          { minHeight: 88, maxHeight: 240, color: t.colors.text, paddingHorizontal: 14, paddingVertical: 8 },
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
          title="Send"
          variant="primary"
          compact
          busy={sending}
          disabled={empty}
          onPress={onSend}
          accessibilityLabel={`Send to ${to}`}
        />
        <Button title="Open in composer" compact onPress={onOpenInComposer} />
        <View style={{ flex: 1 }} />
        <Button title="Cancel" variant="ghost" compact onPress={onCancel} />
      </View>
    </View>
  );
}

export const HomeItem = memo(HomeItemImpl);
