// A page that is read and filled in, not a conversation: Settings, a mailbox, a rule. A large title that scrolls
// away, questions with their answer on the right, and for a form one button that stays above the keyboard.
import { router, useNavigation } from "expo-router";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { useShortcuts } from "../../src/state/keyboard";
import { SPACE, useFocus } from "../theme";
import { fieldStyle, GoButton, useRing } from "./Button";
import { ask } from "./confirm";
import { Fade } from "./Fade";
import { Glyph } from "./Glyph";
import { useKeyboard } from "./keyboard";
import { FloatingLine } from "./Line";
import { GlassButton } from "./Menu";
import { Sheet, useEdge } from "./Sheet";
import { TopBar } from "./TopBar";
import { Txt } from "./Txt";

const WIDE = 620;
const goBack = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

export function Page({
  title,
  lead,
  onBack = goBack,
  right,
  children,
  foot,
  atEnd,
  testID,
}: {
  title: string;
  lead?: string;
  onBack?: () => void;
  /** Opens scrolled to its end. */
  atEnd?: boolean;
  right?: ReactNode;
  children?: ReactNode;
  /** Stays at the bottom, above the keyboard: the one button of a form. */
  foot?: ReactNode;
  testID?: string;
}) {
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const rest = Math.max(insets.bottom, 16);
  const lift = useAnimatedStyle(() => ({ paddingBottom: keyboard.height.get() }));
  const low = useAnimatedStyle(() => ({ bottom: Math.max(rest, keyboard.height.get() + SPACE.inset) }));
  useShortcuts("list", { "nav.back": onBack });
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: c.page }}>
      <Animated.View style={[{ flex: 1 }, lift]}>
        <ScrollView
          ref={scroll}
          onContentSizeChange={atEnd ? () => scroll.current?.scrollToEnd({ animated: false }) : undefined}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{
            paddingTop: insets.top + 68,
            paddingBottom: rest + (foot ? 92 : 48),
            width: "100%",
            maxWidth: WIDE,
            alignSelf: "center",
          }}
        >
          <Txt size="title" medium accessibilityRole="header" style={{ paddingHorizontal: SPACE.edge }}>
            {title}
          </Txt>
          {lead ? (
            <Txt size="body" tone="soft" style={{ paddingHorizontal: SPACE.edge, marginTop: 10 }}>
              {lead}
            </Txt>
          ) : null}
          <View style={{ height: lead ? 28 : 20 }} />
          {children}
        </ScrollView>
      </Animated.View>
      <Fade edge="top" />
      {foot ? <Fade edge="bottom" reach={rest + 84} /> : null}
      <TopBar
        left={
          <View style={{ marginLeft: -8 }}>
            <GlassButton testID="back" icon="back" label="Back" onPress={onBack} />
          </View>
        }
        right={right}
      />
      {foot ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            {
              position: "absolute",
              left: 0,
              right: 0,
              zIndex: 6,
              width: "100%",
              maxWidth: WIDE,
              alignSelf: "center",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingLeft: SPACE.edge,
              paddingRight: 16,
            },
            low,
          ]}
        >
          {foot}
        </Animated.View>
      ) : null}
      <FloatingLine top={!!foot} />
    </View>
  );
}

/** Things that belong together, with air around them instead of a box or a heading. */
export function Group({ children, title, note }: { children: ReactNode; title?: string; note?: string }) {
  return (
    <View style={{ marginBottom: 32 }}>
      {title ? (
        <Txt
          medium
          accessibilityRole="header"
          style={{ paddingHorizontal: SPACE.edge, marginBottom: 4 }}
          tone="soft"
        >
          {title}
        </Txt>
      ) : null}
      {children}
      {note ? (
        <Txt tone="soft" style={{ paddingHorizontal: SPACE.edge, marginTop: 10 }}>
          {note}
        </Txt>
      ) : null}
    </View>
  );
}

/** A question and, on the right, the answer it has now. Where the text is large the answer goes under it. */
export function Question({
  q,
  answer,
  note,
  onPress,
  leads,
  picks,
  tone = "ink",
  testID,
}: {
  q: string;
  answer?: string;
  /** What follows from the answer. */
  note?: string;
  onPress?: () => void;
  /** Opens a page of its own. The mark is only shown where no answer stands at that edge. */
  leads?: boolean;
  /** Is itself an answer: pressing it shows the others. */
  picks?: boolean;
  tone?: "ink" | "alert";
  testID?: string;
}) {
  const { c } = useFocus();
  const { fontScale } = useWindowDimensions();
  const { ring, ...focus } = useRing(8);
  const stacked = fontScale > 1.35;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={[q, answer, note].filter(Boolean).join(". ")}
      onPress={
        onPress &&
        (() => {
          haptics.tick();
          onPress();
        })
      }
      {...focus}
      style={({ pressed }) => [
        {
          paddingHorizontal: SPACE.edge,
          paddingVertical: 13,
          backgroundColor: pressed && onPress ? c.well : "transparent",
        },
        ring,
      ]}
    >
      <View
        style={{
          flexDirection: stacked ? "column" : "row",
          alignItems: stacked ? "flex-start" : "center",
          gap: stacked ? 2 : 16,
        }}
      >
        <Txt size="body" tone={tone} style={{ flex: stacked ? undefined : 1 }}>
          {q}
        </Txt>
        {answer ? (
          <Txt
            size="body"
            tone="soft"
            numberOfLines={2}
            style={{ maxWidth: stacked ? "100%" : "50%", textAlign: stacked ? "left" : "right" }}
          >
            {answer}
          </Txt>
        ) : null}
        {(picks || (leads && !answer)) && !stacked ? (
          <Glyph name={picks ? "down" : "forward"} size={13} color={c.faint} />
        ) : null}
      </View>
      {note ? (
        <Txt tone="soft" style={{ marginTop: 4, maxWidth: 440 }}>
          {note}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** Something the person has: a mailbox, a rule, a device. Its name, and one line about it. */
export function Thing({
  title,
  line,
  side,
  alert,
  onPress,
  trailing,
  long,
  leads,
  edge: given,
  testID,
}: {
  title: string;
  line?: string;
  side?: string;
  /** The title is a sentence and has to be read to its end. */
  long?: boolean;
  /** A choice that goes on from here. */
  leads?: boolean;
  /** SPACE.paper on the paper; in a sheet it is known. */
  edge?: number;
  /** The line is something to act on. */
  alert?: boolean;
  onPress?: () => void;
  trailing?: ReactNode;
  testID?: string;
}) {
  const { c } = useFocus();
  const { ring, ...focus } = useRing(8);
  const around = useEdge();
  const edge = given ?? around;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingRight: trailing ? SPACE.edge : 0 }}>
      <Pressable
        testID={testID}
        accessibilityRole={onPress ? "button" : "text"}
        accessibilityLabel={[title, side, line].filter(Boolean).join(". ")}
        onPress={onPress}
        {...focus}
        style={({ pressed }) => [
          {
            flex: 1,
            paddingHorizontal: edge,
            paddingVertical: 12,
            minHeight: 60,
            justifyContent: "center",
            backgroundColor: pressed && onPress ? c.well : "transparent",
          },
          ring,
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 16 }}>
          <Txt size="body" numberOfLines={long ? undefined : 2} style={{ flex: 1 }}>
            {title}
          </Txt>
          {side ? (
            <Txt tone="soft" numberOfLines={1} style={{ maxWidth: "45%" }}>
              {side}
            </Txt>
          ) : null}
        </View>
        {line ? (
          <Txt
            tone={alert ? "alert" : "soft"}
            numberOfLines={2}
            style={{ marginTop: 2, paddingRight: leads ? 28 : 0 }}
          >
            {line}
          </Txt>
        ) : null}
        {leads ? (
          <View style={{ position: "absolute", right: edge, top: 0, bottom: 0, justifyContent: "center" }}>
            <Glyph name="forward" size={13} color={c.faint} />
          </View>
        ) : null}
      </Pressable>
      {trailing}
    </View>
  );
}

export interface Choice<T extends string | number> {
  id: T;
  label: string;
  /** What this answer means. */
  text?: string;
}

/** The answers to one question. It is answered by pressing one; nothing has to be saved. */
export function ChoiceSheet<T extends string | number>({
  open,
  onClose,
  title,
  note,
  value,
  options,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  note?: string;
  value: T | null;
  options: readonly Choice<T>[];
  onPick: (id: T) => void;
}) {
  const { c } = useFocus();
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <ScrollView bounces={false} style={{ flexGrow: 0 }}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={o.id}
              testID={`choice-${o.id}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.text ? `${o.label}. ${o.text}` : o.label}
              onPress={() => {
                haptics.tick();
                onClose();
                if (!on) onPick(o.id);
              }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 16,
                minHeight: 52,
                paddingHorizontal: SPACE.paper,
                paddingVertical: 10,
                backgroundColor: pressed ? c.well : "transparent",
              })}
            >
              <View style={{ flex: 1 }}>
                <Txt size="body" medium={on}>
                  {o.label}
                </Txt>
                {o.text ? (
                  <Txt tone="soft" style={{ marginTop: 2 }}>
                    {o.text}
                  </Txt>
                ) : null}
              </View>
              <View style={{ width: 20, alignItems: "center" }}>
                {on ? <Glyph name="check" size={16} color={c.ink} strong /> : null}
              </View>
            </Pressable>
          );
        })}
        {note ? (
          <Txt tone="soft" style={{ paddingHorizontal: SPACE.paper, paddingTop: 8 }}>
            {note}
          </Txt>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const LABEL = 104;

/** One line of a form: its word at the left, what is written beside it. */
export function Field({
  label,
  after,
  last,
  ...input
}: { label: string; after?: ReactNode; last?: boolean } & Omit<TextInputProps, "style">) {
  const { c } = useFocus();
  const { fontScale } = useWindowDimensions();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const stacked = fontScale > 1.35;
  return (
    <Pressable
      accessible={false}
      onPress={() => field.current?.focus()}
      style={{ paddingHorizontal: SPACE.edge }}
    >
      <View
        style={{
          minHeight: 54,
          flexDirection: stacked ? "column" : "row",
          alignItems: stacked ? "stretch" : "center",
          paddingVertical: stacked ? 8 : 0,
          borderBottomWidth: last ? 0 : 0.5,
          borderBottomColor: c.line,
        }}
      >
        {label ? (
          <Txt tone="soft" style={{ width: stacked ? undefined : LABEL }}>
            {label}
          </Txt>
        ) : null}
        <TextInput
          ref={field}
          accessibilityLabel={label}
          placeholderTextColor={c.faint}
          selectionColor={c.ink}
          autoCorrect={false}
          {...input}
          style={[fieldStyle(c.ink), { flex: stacked ? undefined : 1, minHeight: 44 }]}
        />
        {after}
      </View>
    </Pressable>
  );
}

/** One line of a form that is answered with a word instead of typing. */
export function FieldChoice({
  label,
  value,
  onPress,
  last,
  plain,
  after,
  testID,
}: {
  label: string;
  value: string;
  onPress: () => void;
  last?: boolean;
  /** The word is said by what stands above; only VoiceOver needs it. */
  plain?: boolean;
  after?: ReactNode;
  testID?: string;
}) {
  const { c } = useFocus();
  return (
    <View style={{ paddingHorizontal: SPACE.edge }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          borderBottomWidth: last ? 0 : 0.5,
          borderBottomColor: c.line,
        }}
      >
        <Pressable
          testID={testID}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value}`}
          onPress={() => {
            haptics.tick();
            onPress();
          }}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 54,
            flexDirection: "row",
            alignItems: "center",
            opacity: pressed ? 0.5 : 1,
          })}
        >
          {plain ? null : (
            <Txt tone="soft" style={{ width: LABEL }}>
              {label}
            </Txt>
          )}
          <Txt size="body" numberOfLines={2} style={{ flex: 1 }}>
            {value}
          </Txt>
          <Glyph name="down" size={13} color={c.faint} />
        </Pressable>
        {after}
      </View>
    </View>
  );
}

/** A text of more than one line, under its word. */
export function Area({
  label,
  rows = 4,
  ...input
}: { label: string; rows?: number } & Omit<TextInputProps, "style">) {
  const { c } = useFocus();
  return (
    <View style={{ paddingHorizontal: SPACE.edge, paddingTop: 16 }}>
      <Txt tone="soft" style={{ marginBottom: 8 }}>
        {label}
      </Txt>
      <TextInput
        multiline
        scrollEnabled={false}
        accessibilityLabel={label}
        placeholderTextColor={c.faint}
        selectionColor={c.ink}
        textAlignVertical="top"
        {...input}
        style={[fieldStyle(c.ink), { lineHeight: 25, minHeight: rows * 25 }]}
      />
    </View>
  );
}

/** A page that is filled in. `onSave` returns what is wrong, or nothing when it is saved; then the page closes. */
export function FormPage({
  title,
  lead,
  save = "Save",
  saving = "Saving",
  dirty,
  onSave,
  onBack = goBack,
  onDone = goBack,
  aside,
  children,
}: {
  title: string;
  lead?: string;
  save?: string;
  saving?: string;
  /** Something was changed: leaving asks first, and only then there is something to save. */
  dirty: boolean;
  onSave: () => Promise<string | null | undefined> | string | null | undefined;
  onBack?: () => void;
  onDone?: () => void;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !dirty });
  }, [navigation, dirty]);
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const wrong = await Promise.resolve()
      .then(onSave)
      .catch((e) => errorText(e));
    setBusy(false);
    if (wrong) {
      haptics.warning();
      setProblem(wrong);
      AccessibilityInfo.announceForAccessibility(wrong);
    } else {
      haptics.success();
      onDone();
    }
  };
  const leave = () =>
    dirty && !busy
      ? ask({ title: "Leave without saving?", text: "What you changed here is lost.", go: "Leave" }, onBack)
      : onBack();
  return (
    <Page
      title={title}
      lead={lead}
      onBack={leave}
      foot={
        <>
          {aside ?? <View />}
          <GoButton
            testID="save"
            label={busy ? saving : save}
            held={busy || !dirty}
            onPress={() => void submit()}
          />
        </>
      }
    >
      {children}
      <View style={{ paddingHorizontal: SPACE.edge, paddingTop: 16, minHeight: 44 }}>
        {problem ? (
          <Txt testID="problem" tone="alert" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {problem}
          </Txt>
        ) : null}
      </View>
    </Page>
  );
}
