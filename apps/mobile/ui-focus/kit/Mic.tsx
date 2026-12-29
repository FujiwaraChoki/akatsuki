// Hold to speak, let go when done. A short tap works too: once to start, once to finish. The words go to whoever put
// the button there; where the audio goes is the account's dictation route, said under every written text.
import { useEffect, useRef } from "react";
import { Pressable } from "react-native";
import { aiStatusText, useAiEnv } from "../../src/lib/ai";
import { useDictation } from "../../src/lib/useDictation";
import { complain } from "../state/actions";
import { SPACE, useFocus } from "../theme";
import { Glyph } from "./Glyph";

export type Listening =
  | { kind: "off" }
  | { kind: "on"; held: boolean; elapsed: string }
  | { kind: "writing" };

export function Mic({
  onText,
  onListening,
  label,
  testID = "mic",
}: {
  onText: (text: string) => void;
  onListening?: (l: Listening) => void;
  /** "Say what to change". */
  label: string;
  testID?: string;
}) {
  const { c } = useFocus();
  const ai = useAiEnv();
  const d = useDictation({ ai, onText });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const { kind } = d.phase;
  const live = kind === "starting" || kind === "recording";
  const busy = kind === "transcribing";
  const message = d.phase.kind === "error" ? d.phase.message : null;

  const report = useRef(onListening);
  report.current = onListening;
  useEffect(() => {
    report.current?.(
      live
        ? { kind: "on", held: held.current, elapsed: d.elapsed }
        : busy
          ? { kind: "writing" }
          : { kind: "off" },
    );
  }, [live, busy, d.elapsed]);
  useEffect(() => {
    if (message) complain("dictation", message);
  }, [message]);
  useEffect(() => () => clearTimeout(timer.current ?? undefined), []);

  const start = () => {
    if (d.status !== "ready") return complain("dictation", aiStatusText(d.status));
    void d.start();
  };
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={live ? "Finish speaking" : label}
      accessibilityHint={live ? undefined : "Hold to speak, or tap to start and tap to finish"}
      disabled={busy}
      onPressIn={() => {
        if (live) return;
        timer.current = setTimeout(() => {
          held.current = true;
          start();
        }, 220);
      }}
      onPressOut={() => {
        clearTimeout(timer.current ?? undefined);
        if (!held.current) return;
        held.current = false;
        void d.stop();
      }}
      onPress={() => {
        if (live) void d.stop();
        else if (!held.current) start();
      }}
      style={({ pressed }) => ({
        width: SPACE.hit,
        height: SPACE.hit,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: live ? c.ink : "transparent",
        opacity: busy ? 0.4 : pressed && !live ? 0.5 : 1,
      })}
    >
      <Glyph name={live ? "stop" : "mic"} size={live ? 15 : 19} color={live ? c.page : c.ink} />
    </Pressable>
  );
}
