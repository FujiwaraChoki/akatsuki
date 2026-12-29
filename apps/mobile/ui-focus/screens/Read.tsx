// The people who wrote without a question, one at a time, with a single thing to press.
import { useStore } from "@akatsuki/pilot/react";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { DeskLine, useLine } from "../kit/Line";
import { GlassButton } from "../kit/Menu";
import { TopBar } from "../kit/TopBar";
import { Txt } from "../kit/Txt";
import { placesMenu } from "../stage/Card";
import { Deck, type DeckHandle, useStrip } from "../stage/Deck";
import { useStageKeys } from "../stage/keys";
import { useRun } from "../state/run";
import { session } from "../state/stores";
import { useFocus } from "../theme";
import { Strip } from "./Run";

export function ReadScreen() {
  const { c } = useFocus();
  const { run } = useRun();
  const line = useLine();
  const strip = useStrip();
  const deck = useRef<DeckHandle>(null);
  const handled = useStore(session).handled;
  // Whoever was here when the reading began, so that "2 of 4" keeps its meaning.
  const [start, setStart] = useState<string[] | null>(null);
  const fyi = run?.fyi ?? [];
  if (run && !start) setStart(fyi.map((f) => f.threadId));
  const [at, setAt] = useState<string | null>(null);
  const index = Math.max(
    0,
    fyi.findIndex((f) => f.threadId === at),
  );
  const current = fyi[index];
  const next = fyi.length > 1 ? fyi[(index + 1) % fyi.length] : undefined;
  const left = !!run && !!start && fyi.length === 0;
  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));

  // The last one is read: back to the finish, which now has one thing less.
  useEffect(() => {
    if (!left) return;
    const id = setTimeout(() => (router.canGoBack() ? router.back() : router.replace("/")), 260);
    return () => clearTimeout(id);
  }, [left]);
  useStageKeys(() => deck.current?.card() ?? null, {
    next: () => next && setAt(next.threadId),
    back: close,
  });
  const total = start?.length ?? 0;
  const place =
    start && current ? start.filter((id) => handled.some((h) => h.threadId === id)).length + 1 : 0;
  return (
    <View style={{ flex: 1, backgroundColor: c.desk }}>
      <Deck
        ref={deck}
        mode="read"
        front={current ? { id: current.threadId, name: current.person.firstName } : null}
        next={next ? { id: next.threadId, name: next.person.firstName } : null}
        menuGroups={[placesMenu()]}
        behind={<View style={{ flex: 1, backgroundColor: c.page }} />}
      />
      <TopBar
        left={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginLeft: -8 }}>
            <GlassButton testID="back" icon="close" label="Close" onPress={close} />
            {place ? (
              <Txt chrome medium tone="soft">
                {`${Math.min(place, total)} of ${total}`}
              </Txt>
            ) : null}
          </View>
        }
        right={
          <GlassButton testID="menu" icon="more" label="Menu" onPress={() => deck.current?.card()?.menu()} />
        }
      />
      <Strip
        height={strip}
        next={line ? null : (next?.person.name ?? null)}
        onNext={() => next && setAt(next.threadId)}
      />
      {line ? <DeskLine line={line} height={strip} /> : null}
    </View>
  );
}
