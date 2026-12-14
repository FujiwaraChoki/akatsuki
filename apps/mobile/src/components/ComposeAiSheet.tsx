// A voice note edits only the prompt. Writing and rewriting remain explicit actions.
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { type AiEnv, aiStatusText } from "../lib/ai";
import { useOverlayFrame } from "../lib/fold";
import { useDictation } from "../lib/useDictation";
import { useTheme } from "../theme/ThemeProvider";
import { instructionProblem, REWRITE_STYLES, type RewriteStyle } from "../vm/composeAi";
import { insertTranscript } from "../vm/dictation";
import { Glass } from "./Glass";
import { Icon } from "./Icon";
import { SheetModal } from "./SheetModal";
import { AppTextInput, NO_OUTLINE, Spinner, Txt } from "./ui";

export function ComposeAiSheet({
  ai,
  isReply,
  canRewrite,
  hasSelection,
  onWrite,
  onRewrite,
  onClose,
}: {
  ai: AiEnv;
  isReply: boolean;
  canRewrite: boolean;
  hasSelection: boolean;
  onWrite: (instruction: string) => void;
  onRewrite: (style: RewriteStyle) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const frame = useOverlayFrame();
  const prompt = useRef<TextInputInstance>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [instruction, setInstruction] = useState("");
  const [rewrites, setRewrites] = useState(false);
  const [voiceAttempted, setVoiceAttempted] = useState(false);
  const { phase, status, start, stop, cancel, elapsed } = useDictation({
    ai,
    onText: (transcript) => {
      const inserted = insertTranscript(instruction, selection.current, transcript);
      setInstruction(inserted.text);
      selection.current = { start: inserted.cursor, end: inserted.cursor };
      setCursor(inserted.cursor);
      prompt.current?.focus();
    },
  });
  const recording = phase.kind === "recording";
  const waiting = phase.kind === "starting" || phase.kind === "transcribing";
  const busy = recording || waiting;
  const empty = !instruction.trim();
  const showRewrite = canRewrite && empty && !busy;
  const problem = empty ? null : instructionProblem(instruction);
  const voiceProblem =
    voiceAttempted && status !== "ready"
      ? aiStatusText(status)
      : voiceAttempted && phase.kind === "error"
        ? phase.message
        : null;
  const submit = () => {
    if (!busy && !empty && !problem) onWrite(instruction.trim());
  };
  const close = () => {
    void cancel();
    onClose();
  };
  const mic = () => {
    if (recording) return void stop();
    setRewrites(false);
    setVoiceAttempted(true);
    void start();
  };
  const active = !empty && !problem;
  return (
    <SheetModal visible transparent fade onShow={() => prompt.current?.focus()} onRequestClose={close}>
      <SafeAreaView
        edges={["bottom"]}
        style={{ flex: 1, backgroundColor: t.colors.scrim }}
        accessibilityViewIsModal
        onAccessibilityEscape={close}
      >
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Write with AI"
            style={StyleSheet.absoluteFill}
            onPress={close}
          />
          <View
            pointerEvents="box-none"
            style={{
              flex: 1,
              justifyContent: "flex-end",
              alignItems: "center",
              paddingLeft: frame.left + 12,
              paddingRight: frame.right + 12,
              paddingBottom: 10,
              paddingTop: insets.top + 6,
            }}
          >
            <Glass style={{ width: "100%", maxWidth: 560, maxHeight: "100%", borderRadius: 29, padding: 7 }}>
              {rewrites && showRewrite ? (
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  style={{ flexGrow: 0 }}
                  contentContainerStyle={{ paddingHorizontal: 10, paddingTop: 6 }}
                >
                  <Txt variant="meta" tone="secondary">
                    {hasSelection ? "Rewrite selection" : "Rewrite draft"}
                  </Txt>
                  {REWRITE_STYLES.map((r) => (
                    <Pressable
                      key={r.style}
                      accessibilityRole="button"
                      onPress={() => onRewrite(r.style)}
                      style={({ pressed }) => ({
                        minHeight: 44,
                        justifyContent: "center",
                        opacity: pressed ? 0.55 : 1,
                      })}
                    >
                      <Txt>{r.label}</Txt>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              {problem || voiceProblem ? (
                <Txt
                  variant="meta"
                  tone="error"
                  accessibilityLiveRegion="polite"
                  style={{ paddingVertical: 6, paddingHorizontal: 14 }}
                >
                  {problem ?? voiceProblem}
                </Txt>
              ) : null}
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 7 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    recording ? "Stop dictation" : waiting ? "Transcribing" : "Dictate prompt"
                  }
                  accessibilityHint={busy ? undefined : "Use your voice to add instructions"}
                  disabled={waiting}
                  onPress={mic}
                  style={({ pressed }) => [
                    styles.action,
                    {
                      opacity: pressed ? 0.55 : 1,
                      backgroundColor: recording ? t.colors.accent : "transparent",
                    },
                  ]}
                >
                  {recording ? (
                    <View
                      style={{ width: 15, height: 15, borderRadius: 3, backgroundColor: t.colors.onAccent }}
                    />
                  ) : waiting ? (
                    <Spinner />
                  ) : (
                    <Icon name="mic" size={22} />
                  )}
                </Pressable>
                <AppTextInput
                  ref={prompt}
                  accessibilityLabel="AI prompt"
                  value={instruction}
                  onChangeText={(v) => {
                    setInstruction(v);
                    setVoiceAttempted(false);
                    setRewrites(false);
                  }}
                  onSelectionChange={(e) => {
                    selection.current = e.nativeEvent.selection;
                    if (cursor !== null) setCursor(null);
                  }}
                  {...(cursor !== null && { selection: { start: cursor, end: cursor } })}
                  onSubmitEditing={submit}
                  placeholder={
                    recording
                      ? "Listening…"
                      : phase.kind === "transcribing"
                        ? "Transcribing…"
                        : isReply
                          ? "What should I reply?"
                          : "What should I write?"
                  }
                  placeholderTextColor={t.colors.tertiary}
                  selectionColor={t.colors.dawn}
                  multiline
                  submitBehavior="submit"
                  returnKeyType="go"
                  style={[t.text.reading, styles.input, { color: t.colors.text }, NO_OUTLINE]}
                />
                {busy ? (
                  <>
                    {recording ? (
                      <Txt variant="code" tone="secondary" style={{ alignSelf: "center" }}>
                        {elapsed}
                      </Txt>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Cancel dictation"
                      onPress={() => void cancel()}
                      style={styles.action}
                    >
                      <Icon name="close" size={18} />
                    </Pressable>
                  </>
                ) : showRewrite ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Rewrite options"
                    accessibilityState={{ expanded: rewrites }}
                    onPress={() => setRewrites((v) => !v)}
                    style={styles.action}
                  >
                    <Icon name={rewrites ? "chevron-down" : "more"} size={21} />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Write"
                    accessibilityState={{ disabled: !active }}
                    disabled={!active}
                    onPress={submit}
                    style={({ pressed }) => [
                      styles.action,
                      {
                        backgroundColor: active ? t.colors.accent : t.colors.surfaceStrong,
                        opacity: pressed ? 0.65 : 1,
                      },
                    ]}
                  >
                    <Icon
                      name="arrow-up"
                      color={active ? t.colors.onAccent : t.colors.muted}
                      strokeWidth={2}
                      size={21}
                    />
                  </Pressable>
                )}
              </View>
            </Glass>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  action: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, minHeight: 44, maxHeight: 130, paddingVertical: 10, paddingHorizontal: 0 },
});
