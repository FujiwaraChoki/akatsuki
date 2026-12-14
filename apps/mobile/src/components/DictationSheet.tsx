// Dictation sheet in the composer (§12.1 `dictation`, §12.7, D-128). Mounted only while open, so the recorder and
// the microphone are untouched until the user opens it. Before anything is recorded it says where the audio will
// go (the egress label for `dictation`); the microphone permission is asked for on the first Record. Audio is
// transcribed with the user's dictation route and the file is deleted afterwards.

import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type AiEnv, type AiStatus, aiStatusText } from "../lib/ai";
import { useOverlayFrame } from "../lib/fold";
import { useDictation } from "../lib/useDictation";
import { useTheme } from "../theme/ThemeProvider";
import { EgressLine } from "./Egress";
import { SheetModal } from "./SheetModal";
import { Button, Spinner, Txt } from "./ui";

export function DictationSheet({
  ai,
  onText,
  onClose,
}: {
  ai: AiEnv;
  onText: (text: string) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const frame = useOverlayFrame();
  const { phase, status, elapsed, start, stop, cancel } = useDictation({
    ai,
    onText: (text) => {
      onText(text);
      onClose();
    },
  });
  const close = () => {
    void cancel();
    onClose();
  };
  const egress = ai.egress("dictation");
  const blocked = status !== "ready" && status !== "loading";
  const recording = phase.kind === "recording";

  return (
    <SheetModal visible transparent onRequestClose={close}>
      <Pressable
        accessibilityLabel="Close dictation"
        style={{ flex: 1, backgroundColor: t.colors.scrim }}
        onPress={() => {
          if (!recording && phase.kind !== "transcribing") close();
        }}
      />
      <View
        accessibilityViewIsModal
        style={{
          backgroundColor: t.colors.background,
          borderTopLeftRadius: t.radius.xl,
          borderTopRightRadius: t.radius.xl,
          // Clear of the vertical bar rail, and beside the fold on an open iPhone Duo.
          marginLeft: frame.left,
          marginRight: frame.right,
          padding: t.space[2],
          paddingBottom: insets.bottom + t.space[2],
          gap: t.space["1_5"],
        }}
      >
        <Txt variant="title">Dictate</Txt>
        {egress ? <EgressLine text={egress} full /> : null}
        {blocked ? (
          <>
            <Txt variant="body" tone="secondary">
              {aiStatusText(status as Exclude<AiStatus, "ready">)}
            </Txt>
            <Button
              title="Open AI settings"
              onPress={() => {
                onClose();
                router.push("/settings/ai");
              }}
            />
          </>
        ) : (
          <>
            <Txt variant="meta" tone="muted">
              {recording
                ? "Speak now. Tap Stop when you are done; the text goes in where your cursor was."
                : phase.kind === "transcribing"
                  ? "Turning your recording into text…"
                  : "Nothing is recorded until you tap Record. The recording is deleted from this phone once it is transcribed."}
            </Txt>
            {recording ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: t.space[1] }}>
                {/* The recording dot is one of the few red marks (spec §2.4). */}
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.dawn }} />
                <Txt variant="code" style={{ fontSize: 17 }} accessibilityLiveRegion="polite">
                  {`Listening… ${elapsed}`}
                </Txt>
              </View>
            ) : null}
            {phase.kind === "transcribing" || phase.kind === "starting" ? <Spinner /> : null}
            {phase.kind === "error" ? (
              <Txt variant="meta" tone="error" accessibilityLiveRegion="assertive">
                {phase.message}
              </Txt>
            ) : null}
            {recording ? (
              <Button title="Stop" variant="primary" onPress={() => void stop()} />
            ) : (
              <Button
                title={phase.kind === "error" ? "Record again" : "Record"}
                variant="primary"
                disabled={status !== "ready" || phase.kind === "transcribing" || phase.kind === "starting"}
                onPress={() => void start()}
              />
            )}
          </>
        )}
        <Button title="Cancel" variant="ghost" onPress={close} />
      </View>
    </SheetModal>
  );
}
