// What turning Akatsuki on means, sentence by sentence: what it does with mail, what it keeps, and in full ink where
// the mail goes. The words are the consent's own (src/vm/aiSettings.ts) and are never shortened.
import { View } from "react-native";
import { Type } from "./Type";

/** The sentences that say where mail and sound go. */
const GOES = /^(Sent to|Stays on|Leaves this|What you dictate)/;

export function Terms({ text }: { text: string }) {
  const sentences = text.split(/(?<=[.!?]) (?=\p{Lu})/u);
  return (
    <View style={{ gap: 12 }}>
      {sentences.map((s) => (
        <Type key={s} ink={GOES.test(s) ? "full" : "soft"}>
          {s}
        </Type>
      ))}
    </View>
  );
}
