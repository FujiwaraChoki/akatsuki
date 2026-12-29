// What the hand can do here, and what the keys of a keyboard do. The first part is all most people need.
import { api } from "@akatsuki/convex";
import { formatKeys, keysFor, SHORTCUTS } from "@akatsuki/shortcuts";
import { useMutation } from "convex/react";
import { View } from "react-native";
import { useKeyboard } from "../../src/state/keyboard";
import { KEYS } from "../logic/keys";
import { Type } from "../parts/Type";
import { Change, fail, Head, Para, Section, usePick } from "./parts";

const HANDS: readonly [string, string][] = [
  ["Tap a sentence", "It opens as the conversation, with the answer written."],
  ["Swipe a sentence to the left", "Later. All the way: Archive."],
  ["Hold a sentence", "Everything else that can be done to it."],
  ["Pull a conversation down", "It folds back into its sentence. A swipe from the left edge does the same."],
  ["Hold Send", "Choose when it leaves."],
  ["Hold the microphone", "Say it. It is done when you let go."],
  ["Pull today down", "New mail is fetched, and the page is written again."],
];

export function Help() {
  const keyboard = useKeyboard();
  const pick = usePick();
  const update = useMutation(api.me.updatePrefs);
  const { platform, keymap } = keyboard;
  return (
    <Section title="Gestures and keys">
      {HANDS.map(([what, then]) => (
        <View key={what} accessible style={{ paddingBottom: 18 }}>
          <Type as="past">{what}</Type>
          <Type ink="faint">{then}</Type>
        </View>
      ))}
      <Para>
        {"With a keyboard, the keys are those of "}
        <Change
          onPress={() =>
            pick(
              "Whose keys?",
              [
                { value: "superhuman" as const, title: "Superhuman", note: "E archives, H puts off." },
                {
                  value: "gmail" as const,
                  title: "Gmail",
                  note: "As in Gmail with its shortcuts turned on.",
                },
              ],
              keymap,
              (v) => void update({ patch: { keymap: v } }).catch(fail),
            )
          }
        >
          {keymap === "gmail" ? "Gmail" : "Superhuman"}
        </Change>
        .
      </Para>
      {KEYS.map((g) => (
        <View key={g.title}>
          <Head>{g.title}</Head>
          {g.keys.map((k) => {
            const s = SHORTCUTS.find((x) => x.id === k.id);
            const keys = s ? keysFor(s, platform, keymap).map((x) => formatKeys(x, platform)) : [];
            if (keys.length === 0) return null;
            return (
              <View
                key={k.id}
                accessible
                style={{ flexDirection: "row", gap: 16, minHeight: 34, alignItems: "baseline" }}
              >
                <Type style={{ flex: 1 }}>{k.does}</Type>
                <Type as="note" ink="soft">
                  {keys.slice(0, 2).join(" or ")}
                </Type>
              </View>
            );
          })}
        </View>
      ))}
    </Section>
  );
}
