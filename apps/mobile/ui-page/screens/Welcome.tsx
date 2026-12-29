// The first three pages of somebody new: which mail, whether Akatsuki may read it, and that it is ready. Nothing is
// read by a model before the second page is answered, and "without" is a real answer: the app is whole without it.
import { api } from "@akatsuki/convex";
import { useMutation, useQuery } from "convex/react";
import { Redirect, router } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { signOutEverywhereOnDevice } from "../../src/lib/session";
import { useMail } from "../../src/state/mail";
import { useStaged } from "../logic/demo";
import { listOf } from "../logic/pilot";
import { useAiChoice } from "../logic/useAiChoice";
import { Button } from "../parts/Button";
import { Screen } from "../parts/Screen";
import { Step } from "../parts/Step";
import { Terms } from "../parts/Terms";
import { Type, Word } from "../parts/Type";
import { ConnectStep } from "./Connect";

export function Welcome() {
  const mail = useMail();
  const ai = useAiChoice();
  const updateProfile = useMutation(api.me.updateProfile);
  const { step } = useStaged();
  const [at, setAt] = useState<"mail" | "ai" | "ready">(step === "ai" || step === "ready" ? step : "mail");
  const [busy, setBusy] = useState(false);
  const [plain, setPlain] = useState(false);
  // Somebody who has mail already did not come here to connect it.
  const loaded = useQuery(api.accounts.list, {}) !== undefined && !!mail.me;
  const had = useRef<boolean | null>(null);
  if (loaded && had.current === null) had.current = mail.accounts.length > 0;
  if (!loaded) return <Screen>{null}</Screen>;
  if (had.current && mail.entitled) return <Redirect href="/" />;
  const connected = () => {
    void updateProfile({ onboarding: "done" }).catch(() => {});
    // Whoever took their last mailbox away has decided about Akatsuki already.
    setAt(ai.offer || ai.needsProvider ? "ai" : "ready");
  };
  const out = () => {
    void signOutEverywhereOnDevice()
      .catch(() => {})
      .then(() => router.replace("/sign-in"));
  };
  if (at === "mail")
    return (
      <Screen>
        <ConnectStep first onDone={connected} top={<Word onPress={out}>Sign out</Word>} />
      </Screen>
    );
  if (at === "ai")
    return (
      <Screen>
        <Step
          id="ai"
          title={"May Akatsuki\nread it for you?"}
          text="It writes your day as a page and has an answer ready in every conversation. It never sends anything by itself."
          room={150}
          below={
            <>
              <Button
                title={
                  ai.needsProvider
                    ? "Choose who does the reading"
                    : busy
                      ? "Turning it on"
                      : "Yes, read it for me"
                }
                disabled={busy}
                onPress={() => {
                  if (ai.needsProvider) {
                    router.replace("/");
                    router.navigate({ pathname: "/settings", params: { at: "ai" } });
                    return;
                  }
                  setBusy(true);
                  void ai.turnOn().then((ok) => {
                    setBusy(false);
                    if (ok) setAt("ready");
                  });
                }}
              />
              <View style={{ alignItems: "center" }}>
                <Word
                  ink="soft"
                  disabled={busy}
                  onPress={() => {
                    setPlain(true);
                    setAt("ready");
                  }}
                >
                  Use Akatsuki without AI
                </Word>
              </View>
            </>
          }
        >
          <Terms
            text={
              ai.needsProvider
                ? "This account has no reader of its own. With your own key, or a model on your network, your mail goes there and nowhere else."
                : ai.terms
            }
          />
          <Type as="note" ink="faint" style={{ marginTop: 20 }}>
            Without it you have the same mail and write every letter yourself. You can change your mind in
            Settings.
          </Type>
        </Step>
      </Screen>
    );
  const names = mail.accounts.map((a) => a.email);
  return (
    <Screen>
      <Step
        id="ready"
        title={"Your mail\nis on its way."}
        text={
          names.length > 0 ? `It comes from ${listOf(names)}, the newest first.` : "The newest comes first."
        }
        room={110}
        below={<Button title="Read today’s page" onPress={() => router.replace("/")} />}
      >
        <Type ink="faint">
          {plain
            ? "The line at the bottom of the page finds things and does things. Write is at the top."
            : "The line at the bottom of the page does everything: say “archive the newsletters”, or “tell Mara I will be late”."}
        </Type>
      </Step>
    </Screen>
  );
}
