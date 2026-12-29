// `akatsuki://auth/callback?code=...` from a sign-in link. `acceptHandoff` checks that this device asked for it.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { acceptHandoff } from "../../src/lib/auth";
import { GoButton } from "../kit/Button";
import { AskPage } from "./Ask";

export function CallbackScreen() {
  const { code, error } = useLocalSearchParams<{ code?: string; error?: string }>();
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    acceptHandoff({ code, error })
      .catch(() => ({ ok: false as const, error: "Check your connection and open the link again." }))
      .then((r) => {
        if (!live) return;
        if (r.ok) router.replace("/");
        else setProblem(r.error);
      });
    return () => {
      live = false;
    };
  }, [code, error]);
  return problem ? (
    <AskPage
      title="That did not work."
      lead={problem}
      paper={
        <View style={{ padding: 8 }}>
          <GoButton wide label="Back to sign in" onPress={() => router.replace("/sign-in")} />
        </View>
      }
    />
  ) : (
    <AskPage title="One moment." lead="You are being signed in." />
  );
}
