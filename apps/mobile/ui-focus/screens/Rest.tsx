// Everything that needs no answer: what was set aside, by kind and with one press each, and the people who only
// wanted to tell you something. After the run it is the finish, with the one sentence that says so.
import type { AsideGroup } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeThread } from "../../src/vm/home";
import { GoButton, QuietButton } from "../kit/Button";
import { SwipeRow } from "../kit/SwipeRow";
import { Txt } from "../kit/Txt";
import { fyiSentence } from "../logic/words";
import { useFocusActions } from "../state/actions";
import type { FocusRun } from "../state/run";
import { tally, tallySentence } from "../state/tally";
import { MOTION, RADIUS, SPACE, useFocus } from "../theme";

export function Rest({
  run,
  finished,
  bottom,
}: {
  run: FocusRun;
  /** Everyone was answered: this is the end of the run, not a look ahead. */
  finished: boolean;
  /** Free space kept below the paper. */
  bottom: number;
}) {
  const insets = useSafeAreaInsets();
  const { c } = useFocus();
  const did = tallySentence(useStore(tally));
  const { setAside, fyi } = run;
  // Without AI nobody judged them; all that is known is who sends to many people at once.
  const judged = setAside.some((g) => g.kind !== "other");
  const restSentence = judged ? "The rest needs no answer." : "The rest went to many people at once.";
  const nothing = setAside.length === 0 && fyi.length === 0;
  const reading = fyi.length > 0;
  const act = useFocusActions();
  const rest = setAside.flatMap((g) => g.threads);
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + (finished ? 128 : 68),
          paddingBottom: bottom + (reading || setAside.length > 1 ? 150 : 40),
        }}
      >
        <Animated.View
          entering={finished ? FadeIn.duration(MOTION.next).delay(120) : undefined}
          style={{ paddingHorizontal: SPACE.edge }}
        >
          <Txt testID="finish" size="title" medium accessibilityRole="header">
            {finished ? "That’s everyone." : "Set aside"}
          </Txt>
          {finished ? (
            <Txt size="body" tone="soft" style={{ marginTop: 10, maxWidth: 320 }}>
              {[did, nothing ? "Nothing else is waiting." : setAside.length ? restSentence : null]
                .filter(Boolean)
                .join(" ")}
            </Txt>
          ) : (
            <Txt size="body" tone="soft" style={{ marginTop: 10, maxWidth: 320 }}>
              {nothing
                ? "Nothing was set aside."
                : judged
                  ? "None of this needs an answer."
                  : "All of it went to many people at once."}
            </Txt>
          )}
        </Animated.View>
        <View style={{ height: 32 }} />
        {setAside.map((g) => (
          <Animated.View
            key={g.kind}
            exiting={FadeOut.duration(MOTION.quick)}
            layout={LinearTransition.duration(MOTION.base)}
          >
            <Group group={g} />
          </Animated.View>
        ))}
      </ScrollView>
      {reading ? (
        <Bar bottom={bottom} says={fyiSentence(fyi.map((f) => f.person.firstName))}>
          <GoButton
            testID="read"
            label={fyi.length === 1 ? "Read it" : "Read them"}
            onPress={() => router.push("/read")}
          />
        </Bar>
      ) : setAside.length > 1 ? (
        // Nobody is left: one press ends the day, and the line at the bottom takes it back.
        <Bar bottom={bottom} says="The archive keeps all of it.">
          <GoButton
            testID="archive-all"
            label={`Archive all ${rest.length}`}
            onPress={() => void act.archiveAll(rest)}
          />
        </Bar>
      ) : nothing ? (
        <Bar bottom={bottom} says="Is there someone you want to write to?">
          <GoButton testID="new" label="New message" onPress={() => router.push("/new")} />
        </Bar>
      ) : null}
    </View>
  );
}

function Group({ group }: { group: AsideGroup<HomeThread> }) {
  const { c } = useFocus();
  const act = useFocusActions();
  const [open, setOpen] = useState(false);
  const archive = () => void act.archiveGroup(group);
  return (
    <SwipeRow right={{ label: group.button, onSwipe: archive }}>
      <View
        style={{
          marginHorizontal: SPACE.edge,
          borderTopWidth: 0.5,
          borderTopColor: c.line,
          paddingVertical: 14,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <Pressable
            testID={`aside-${group.kind}`}
            accessibilityRole="button"
            accessibilityLabel={`${group.title}. ${group.line}`}
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((o) => !o)}
            style={({ pressed }) => ({ flex: 1, gap: 2, opacity: pressed ? 0.5 : 1 })}
          >
            <Txt size="body" medium numberOfLines={1}>
              {group.title}
            </Txt>
            <Txt tone="soft" numberOfLines={open ? 1 : 2}>
              {group.line}
            </Txt>
          </Pressable>
          <QuietButton
            testID={`archive-${group.kind}`}
            label={group.button}
            spoken={`Archive ${group.phrase}`}
            onPress={archive}
          />
        </View>
        {open ? (
          <Animated.View entering={FadeIn.duration(MOTION.base)} style={{ paddingTop: 8 }}>
            {group.threads.map((t) => (
              <Pressable
                key={t._id}
                testID={`row-${t._id}`}
                accessibilityRole="button"
                onPress={() => act.openThread(t._id)}
                style={({ pressed }) => ({
                  minHeight: 52,
                  justifyContent: "center",
                  opacity: pressed ? 0.5 : 1,
                })}
              >
                <Txt numberOfLines={1}>{t.subject?.trim() || "No subject"}</Txt>
                <Txt size="small" tone="faint" numberOfLines={1}>
                  {senderOf(t)}
                </Txt>
              </Pressable>
            ))}
          </Animated.View>
        ) : null}
      </View>
    </SwipeRow>
  );
}
const senderOf = (t: HomeThread) => {
  const p = t.participants[0];
  return p?.name?.trim() || p?.email || "";
};

/** Where the reply lay during the run: the one thing that is left to do. */
function Bar({ says, bottom, children }: { says: string; bottom: number; children: ReactNode }) {
  const { c } = useFocus();
  return (
    <Animated.View
      entering={FadeIn.duration(MOTION.next).delay(200)}
      style={{
        position: "absolute",
        left: SPACE.inset,
        right: SPACE.inset,
        bottom,
        borderRadius: RADIUS.paper,
        backgroundColor: c.paper,
        borderWidth: 0.5,
        borderColor: c.paperLine,
        boxShadow: c.shadow,
        padding: 8,
        paddingLeft: SPACE.paper,
        flexDirection: "row",
        alignItems: "center",
        gap: 16,
      }}
    >
      <Txt style={{ flex: 1, paddingVertical: 8 }}>{says}</Txt>
      {children}
    </Animated.View>
  );
}
