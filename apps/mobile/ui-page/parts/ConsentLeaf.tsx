// Turning Akatsuki on: what it does and where the mail goes, before anything goes anywhere.
import { useState } from "react";
import { View } from "react-native";
import { useAiChoice } from "../logic/useAiChoice";
import { Button } from "./Button";
import { LeafBody, useLeaf } from "./Leaf";
import { Terms } from "./Terms";
import { Type } from "./Type";

export function ConsentLeaf() {
  const leaf = useLeaf();
  const ai = useAiChoice();
  const [busy, setBusy] = useState(false);
  return (
    <LeafBody
      title="Let Akatsuki read and write for you"
      footer={
        <Button
          title="Turn it on"
          disabled={busy}
          onPress={() => {
            setBusy(true);
            void ai.turnOn().then(leaf.close);
          }}
        />
      }
    >
      <Type>
        Your page is written as sentences, every conversation opens with a reply already there, and one line
        does the rest. Nothing is ever sent without you.
      </Type>
      <View style={{ marginTop: 16, marginBottom: 8 }}>
        <Terms text={ai.terms} />
        <Type as="note" ink="faint" style={{ marginTop: 14 }}>
          You can turn it off in Settings.
        </Type>
      </View>
    </LeafBody>
  );
}
