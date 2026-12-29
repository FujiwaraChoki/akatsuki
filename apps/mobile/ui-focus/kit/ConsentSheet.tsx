// Turning Akatsuki's writing on, where the person misses it: what happens with their mail, in full, and one button.
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { aiStatusText } from "../../src/lib/ai";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { complain } from "../state/actions";
import { useWriting } from "../state/consent";
import { SPACE } from "../theme";
import { GoButton, TextAction } from "./Button";
import { ConsentWords } from "./ConsentWords";
import { Sheet } from "./Sheet";
import { Txt } from "./Txt";

export function ConsentSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { ai, on, managed, provided, turnOn } = useWriting();
  const [busy, setBusy] = useState(false);
  const status = ai.quickStatus("thread_brief");
  // Everything but the permission needs a choice that belongs in Settings.
  const here = provided && status !== "ready" && status !== "loading" && (!on || status === "consent");
  const settings = () => {
    onClose();
    setTimeout(() => router.push("/settings/ai"), 200);
  };
  const allow = () => {
    setBusy(true);
    turnOn()
      .then(() => {
        haptics.success();
        onClose();
      })
      .catch((e) => complain("consent", errorText(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Sheet open={open} onClose={onClose} title="Let Akatsuki write first">
      <ScrollView bounces={false} style={{ flexGrow: 0 }}>
        <View style={{ paddingHorizontal: SPACE.paper }}>
          {here ? (
            <ConsentWords managed={managed} />
          ) : (
            <Txt size="body" tone="soft">
              {status === "ready" ? "It is on." : aiStatusText(status)}
            </Txt>
          )}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: SPACE.paper, paddingTop: 24, paddingBottom: 12 }}>
        <GoButton
          testID="consent-allow"
          wide
          label={here ? "Turn it on" : "Open settings"}
          disabled={busy}
          onPress={here ? allow : settings}
        />
        <TextAction label="Not now" onPress={onClose} style={{ alignSelf: "center", marginTop: 4 }} />
      </View>
    </Sheet>
  );
}
