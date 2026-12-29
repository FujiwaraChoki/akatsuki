// Home: the run. One conversation at a time, the next one's edge under it, and at the end the sentence that says you
// are finished.
import { handle, jumpTo, type RunSession, skip } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { DeskLine, useLine } from "../kit/Line";
import { GlassButton, Menu } from "../kit/Menu";
import { RunSheet } from "../kit/RunSheet";
import { TopBar } from "../kit/TopBar";
import { Txt } from "../kit/Txt";
import { askSentence } from "../logic/words";
import { placesMenu } from "../stage/Card";
import { Deck, type DeckHandle, type DeckItem, useStrip } from "../stage/Deck";
import { useStageKeys } from "../stage/keys";
import { useOnline } from "../state/conversation";
import { type FocusRun, holdOrder, useRun } from "../state/run";
import { useShown } from "../state/show";
import { session } from "../state/stores";
import { MOTION, SPACE, useFocus } from "../theme";
import { Rest } from "./Rest";

const itemOf = (
  d: FocusRun["decisions"][number] | undefined,
  now: number,
  timeZone: string,
): DeckItem | null =>
  d
    ? {
        id: d.threadId,
        name: d.person.firstName,
        ask: d.ask ? askSentence(d.ask, d.deadline?.due, now, timeZone) : null,
      }
    : null;

export function RunScreen() {
  const { c } = useFocus();
  const { run, complete, now } = useRun();
  const { timeZone } = useMail();
  const online = useOnline();
  const line = useLine();
  const strip = useStrip();
  const deck = useRef<DeckHandle>(null);
  const [list, setList] = useState(false);
  const [menu, setMenu] = useState(false);
  const moved = useStore(session).handled.length > 0;

  const at = run?.current ? run.decisions.findIndex((d) => d.threadId === run.current!.threadId) : -1;
  const current = run?.current ?? null;
  // Whoever was skipped waits at the front of the line again after the last one.
  const following =
    run && at >= 0 && run.decisions.length > 1 ? run.decisions[(at + 1) % run.decisions.length] : undefined;
  const front = itemOf(current ?? undefined, now, timeZone);
  const next = itemOf(following, now, timeZone);
  const finished = !!run && !current && complete;

  const move = (change: (s: RunSession, r: FocusRun) => RunSession) => {
    if (!run) return;
    holdOrder();
    session.set((s) => change(s, run));
  };
  useStageKeys(() => deck.current?.card() ?? null, {
    next: () => move((s, r) => skip(s, r)),
    previous: () => move((s, r) => skip(s, r, -1)),
  });
  useShown("list", !!front, () => setList(true));
  useShown(
    "finish",
    !!run && complete,
    () => {
      session.set((s) =>
        handle(
          s,
          run!,
          run!.decisions.map((d) => d.threadId),
        ),
      );
    },
    50,
  );

  const finale = useRef(false);
  useEffect(() => {
    if (finished && moved && !finale.current) haptics.success();
    finale.current = finished;
  }, [finished, moved]);

  return (
    <View style={{ flex: 1, backgroundColor: c.desk }}>
      <Deck
        ref={deck}
        mode="decide"
        front={front}
        next={next}
        menuGroups={[placesMenu()]}
        behind={finished ? <Rest run={run} finished bottom={strip} /> : <Loading />}
      />
      <TopBar
        left={
          front ? (
            <Pressable
              testID="position"
              accessibilityRole="button"
              accessibilityLabel={`${run?.position?.text ?? ""}. Show everyone who needs you`}
              onPress={() => setList(true)}
              hitSlop={12}
              style={({ pressed }) => ({
                height: SPACE.hit,
                justifyContent: "center",
                opacity: pressed ? 0.5 : 1,
              })}
            >
              <Txt chrome medium tone="soft">
                {run?.position?.text}
                {online ? null : (
                  <Txt chrome tone="faint">
                    {"   No connection"}
                  </Txt>
                )}
              </Txt>
            </Pressable>
          ) : online ? null : (
            <Txt chrome tone="faint">
              No connection
            </Txt>
          )
        }
        right={
          <GlassButton
            testID="menu"
            icon="more"
            label="Menu"
            expanded={menu}
            onPress={() => (front ? deck.current?.card()?.menu() : setMenu(true))}
          />
        }
      />
      <Strip
        height={strip}
        next={line ? null : (following?.person.name ?? null)}
        onNext={() => following && move((s, r) => jumpTo(s, r, following.threadId))}
      />
      {line ? <DeskLine line={line} height={strip} /> : null}
      <Menu open={menu} onClose={() => setMenu(false)} groups={[placesMenu()]} />
      {run && run.decisions.length > 0 ? (
        <RunSheet
          run={run}
          now={now}
          open={list}
          onClose={() => setList(false)}
          onJump={(id) => {
            setList(false);
            if (id === current?.threadId) return;
            setTimeout(() => move((s, r) => jumpTo(s, r, id)), 160);
          }}
          onRest={() => {
            setList(false);
            setTimeout(() => router.push("/rest"), 180);
          }}
        />
      ) : null}
    </View>
  );
}

/** The edge of the next page says whose it is, and goes there. */
export function Strip({ height, next, onNext }: { height: number; next: string | null; onNext: () => void }) {
  if (!next) return null;
  return (
    <Animated.View
      key={next}
      entering={FadeIn.duration(MOTION.base).delay(180)}
      exiting={FadeOut.duration(MOTION.quick)}
      style={{ position: "absolute", left: 48, right: 48, bottom: 0, height, zIndex: 8 }}
    >
      <Pressable
        testID="next"
        accessibilityRole="button"
        accessibilityLabel={`Skip to ${next}`}
        onPress={onNext}
        style={({ pressed }) => ({
          height: 36,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.5 : 1,
        })}
      >
        <Txt chrome size="small" tone="faint" numberOfLines={1}>
          {`${next} is next`}
        </Txt>
      </Pressable>
    </Animated.View>
  );
}

/** Before the first answer: the page, and nothing on it until it takes long enough to need a word. */
function Loading() {
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{ flex: 1, backgroundColor: c.page, paddingTop: insets.top + 72, paddingHorizontal: SPACE.edge }}
    >
      <Animated.View entering={FadeIn.duration(MOTION.base).delay(500)}>
        <Txt size="ask" medium tone="faint" accessibilityLiveRegion="polite">
          Reading your mail
        </Txt>
      </Animated.View>
    </View>
  );
}
