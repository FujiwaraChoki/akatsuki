// One conversation full screen (compact windows: iPhone, a folded iPhone Duo). The conversation itself is
// src/components/ThreadView.tsx, shared with the reading pane of wide windows.
//
// Opened from a list (`from`) and the window turns wide (the Duo opens, iPad Split View widens): hand the
// conversation back to that list's pane and leave, so the user reads on beside the list.

import { type ErrorBoundaryProps, router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Header } from "../../../src/components/Header";
import { ThreadView } from "../../../src/components/ThreadView";
import { Button, Screen, Txt } from "../../../src/components/ui";
import { errorText } from "../../../src/lib/errors";
import { FoldProvider, useFold } from "../../../src/lib/fold";
import { type ReadingOwner, reading } from "../../../src/state/reading";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { splitLayout } from "../../../src/vm/split";

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const t = useTheme();
  return (
    <Screen>
      <Header title="Conversation" onBack={() => router.back()} />
      <View style={{ padding: t.space[3], gap: t.space[2] }}>
        <Txt variant="reading">{errorText(error)}</Txt>
        <Button title="Try again" onPress={retry} />
      </View>
    </Screen>
  );
}

const OWNERS: ReadonlySet<string> = new Set<ReadingOwner>(["inbox", "search"]);

function HandBack({ threadId, from }: { threadId: string; from: ReadingOwner }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const fold = useFold();
  const focused = useIsFocused();
  const wide = splitLayout(width, fold, insets).mode === "split";
  useEffect(() => {
    if (!wide || !focused || !router.canGoBack()) return;
    reading.set(from, threadId);
    router.back();
  }, [wide, focused, threadId, from]);
  return null;
}

export default function ThreadScreen() {
  const { threadId, from } = useLocalSearchParams<{ threadId: string; from?: string }>();
  return (
    <FoldProvider style={{ flex: 1 }}>
      {from && OWNERS.has(from) ? <HandBack threadId={threadId} from={from as ReadingOwner} /> : null}
      <ThreadView threadId={threadId} />
    </FoldProvider>
  );
}
