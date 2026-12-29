// Home: today as a page. Who needs you in full ink, what is worth knowing quieter, what was set aside as one sentence,
// and the days before below. What is done turns into the past tense where it stood.
import { useStore } from "@akatsuki/pilot/react";
import { router, useIsFocused } from "expo-router";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import Animated, {
  interpolate,
  LinearTransition,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { asidePlan } from "../logic/aside";
import { useStaged } from "../logic/demo";
import { growFrom } from "../logic/heading";
import { curly, gathered, type WrittenParagraph, type WrittenSentence } from "../logic/journal";
import { type Row, usePageState } from "../logic/PageProvider";
import {
  cleanSubject,
  nameOf,
  type PageSentence,
  type PastDay,
  pageDate,
  personOf,
  sentenceText as plainText,
} from "../logic/pilot";
import { journal, undoOf } from "../logic/state";
import { useActs } from "../logic/useActs";
import { useAiChoice } from "../logic/useAiChoice";
import { found, useCommand } from "../logic/useCommand";
import { rowDate } from "../logic/when";
import { ActionLeaf } from "../parts/ActionLeaf";
import { Appear } from "../parts/Appear";
import { unread } from "../parts/a11y";
import { CommandLine, LINE_ROOM } from "../parts/CommandLine";
import { ConsentLeaf } from "../parts/ConsentLeaf";
import { Edge } from "../parts/Edge";
import { Entry } from "../parts/Entry";
import { useLeaf } from "../parts/Leaf";
import { Screen } from "../parts/Screen";
import { measureSentence, Sentence, Written } from "../parts/Sentence";
import { closeRow } from "../parts/Swipe";
import { ThreadLeaf } from "../parts/ThreadLeaf";
import { TimeLeaf } from "../parts/TimeLeaf";
import { Inline, Type, Word } from "../parts/Type";
import { MARGIN, MEASURE, MOTION, usePage } from "../theme";

const PULL = 84;
/** The newest gesture the page has already gone to; it outlives the screen. */
let shownEntry: string | null = null;
const sentenceText = (s: PageSentence): string => curly(plainText(s));

export function Today() {
  return (
    <Screen>
      <Page />
    </Screen>
  );
}

function openThread(threadId: string, text?: string, from?: { y: number; height: number }) {
  growFrom(from && text ? { threadId, text, ...from } : null);
  router.navigate({ pathname: "/thread/[threadId]", params: { threadId } });
}

function Page() {
  const p = usePage();
  const mail = useMail();
  const state = usePageState();
  const acts = useActs();
  const leaf = useLeaf();
  const command = useCommand(acts, {});
  const insets = useSafeAreaInsets();
  const staged = useStaged();
  const results = useStore(found);
  const date = pageDate(state.now, mail.timeZone);
  const window = useWindowDimensions();

  // ───────────── scrolling ─────────────
  const list = useAnimatedRef<Animated.ScrollView>();
  const y = useSharedValue(0);
  const [pulled, setPulled] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const { rewrite, loadDays } = state;
  const again = () => {
    if (rewriting) return;
    haptics.impact();
    setRewriting(true);
    void rewrite().finally(() => setRewriting(false));
  };
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const over = e.contentOffset.y < -PULL;
      if (over !== y.value < -PULL) scheduleOnRN(setPulled, over);
      y.value = e.contentOffset.y;
      const left = e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y;
      if (left < 900) scheduleOnRN(loadDays);
    },
    onBeginDrag: () => {
      scheduleOnRN(closeRow);
    },
    onEndDrag: (e) => {
      if (e.contentOffset.y < -PULL) scheduleOnRN(again);
    },
  });
  const top = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [70, 110], [0, 1], "clamp") }));
  const pull = useAnimatedStyle(() => ({
    opacity: interpolate(-y.value, [20, PULL], [0, 1], "clamp"),
    transform: [{ translateY: Math.max(0, -y.value) / 2 }],
  }));
  const toTop = useCallback(() => {
    scheduleOnUI(() => {
      "worklet";
      scrollTo(list, 0, 0, true);
    });
  }, [list]);
  const hasResults = results !== null;
  useEffect(() => {
    if (hasResults) toTop();
  }, [hasResults, toTop]);
  const ready = !state.loading;
  useEffect(() => {
    const to = Number(staged.scroll);
    if (!ready || !to) return;
    const t = setTimeout(() => {
      scheduleOnUI(() => {
        "worklet";
        scrollTo(list, 0, to, false);
      });
    }, 500);
    return () => clearTimeout(t);
  }, [ready, staged.scroll, list]);

  // ───────────── what a sentence can do ─────────────
  const later = (row: Row) =>
    leaf.open(
      <TimeLeaf purpose="later" note={cleanSubject(row.subject)} onPick={(at) => acts.later([row], at)} />,
      { label: "Later" },
    );
  const more = (row: Row) =>
    leaf.open(<ActionLeaf row={row} acts={acts} first title={nameOf(personOf(row, mail.selfEmails))} />, {
      label: "Actions",
    });
  const shown = useRef(false);
  useEffect(() => {
    const { open, ...rest } = staged;
    if (!open || !ready || shown.current || state.ai === "reading" || state.ai === "loading") return;
    shown.current = true;
    const s = state.page.flatMap((x) => x.sentences).find((x) => x.id === open);
    if (s) growFrom({ threadId: open, text: sentenceText(s), y: 300, height: 100 });
    router.navigate({ pathname: "/thread/[threadId]", params: { ...rest, threadId: open } });
  });
  useEffect(() => {
    if (!ready || shown.current || !staged.leaf) return;
    const row = state.run.decisions[0]?.thread;
    if (!row) return;
    shown.current = true;
    if (staged.leaf === "later") later(row);
    else if (staged.leaf === "more") more(row);
    else if (staged.leaf === "consent") leaf.open(<ConsentLeaf />, { label: "Turn on Akatsuki" });
    else if (staged.leaf === "aside") command.show(asidePlan(state.run.setAside));
  });

  // What was just written may stand further down: the page goes there, so that it is seen being written.
  const entries = useStore(journal);
  const focused = useIsFocused();
  useEffect(() => {
    const newest = entries.at(-1);
    if (!focused || !ready || !newest || newest.id === shownEntry) return;
    const t = setTimeout(() => {
      measureSentence(newest.id, (at, height) => {
        shownEntry = newest.id;
        if (height === 0) return;
        if (at > insets.top + 60 && at + height < window.height - insets.bottom - LINE_ROOM - 20) return;
        scheduleOnUI(
          (by: number) => {
            "worklet";
            scrollTo(list, 0, Math.max(0, y.value + by), true);
          },
          at - window.height * 0.36,
        );
      });
    }, 160);
    return () => clearTimeout(t);
  }, [entries, focused, ready, insets, window, list, y]);

  const examples = useMemo(() => {
    const first = state.run.decisions[0]?.person.firstName;
    const second = state.run.decisions[1]?.person.firstName;
    const other = state.people.find((x) => x.name)?.name?.split(" ")[0];
    return [
      ...(first ? [`Tell ${first} yes`] : []),
      ...(second ? [`Snooze ${second} until Monday`] : []),
      ...(state.run.setAside[0]
        ? [
            `Archive the ${state.run.setAside[0].kind === "other" ? "newsletters" : state.run.setAside[0].kind}`,
          ]
        : []),
      ...(other ? [`Find the last file from ${other}`, `Write to ${other} about `.trimEnd()] : []),
    ].slice(0, 4);
  }, [state.run, state.people]);

  let n = 0;
  const sentence = (s: WrittenSentence, kind: WrittenParagraph["kind"]) => {
    const delay = Math.min(n++, 10) * 45;
    const text = sentenceText(s);
    if (s.entry) {
      const undo = undoOf.get(s.entry.id);
      // A new letter has no conversation until it was sent and came back.
      const only = s.threadIds.length === 1 && state.rowOf(s.id) ? s.id : undefined;
      return (
        <Sentence
          key={s.id}
          id={s.id}
          entry={s.entry.id}
          text={text}
          ink="faint"
          delay={delay}
          onUndo={undo}
          onOpen={only ? () => openThread(only) : undefined}
        />
      );
    }
    const row = state.rowOf(s.id);
    return (
      <Sentence
        key={s.id}
        id={s.id}
        text={text}
        ink={kind === "knowing" ? "soft" : s.ink}
        delay={delay}
        label={text}
        onOpen={(from) => openThread(s.id, text, from)}
        {...(row && {
          onMore: () => more(row),
          onLater: () => later(row),
          onArchive: () => void acts.archive([row]),
        })}
      />
    );
  };

  const needs = state.page.find((x) => x.kind === "needs");
  const lead = needs?.sentences.find((s) => s.role === "lead");
  const free = ready && !state.empty && state.run.decisions.length === 0;
  const body = { width: "100%", maxWidth: MEASURE, alignSelf: "center" } as const;

  return (
    <View style={{ flex: 1 }}>
      <Animated.ScrollView
        ref={list}
        onScroll={onScroll}
        scrollEventThrottle={16}
        // In a browser every scroll counts as a drag, also the page's own.
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingBottom: insets.bottom + LINE_ROOM + 24 }}
        scrollsToTop
      >
        <View style={body}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingTop: insets.top + 4,
              paddingHorizontal: MARGIN,
              gap: 22,
            }}
          >
            <View
              {...unread()}
              style={{
                width: 11,
                height: 11,
                borderRadius: 6,
                backgroundColor: p.ink.accent,
                marginRight: "auto",
              }}
            />
            <Word onPress={() => router.navigate("/compose")}>Write</Word>
            <Word onPress={() => router.navigate("/mail")}>Index</Word>
            <Word onPress={() => router.navigate("/settings")}>Settings</Word>
          </View>

          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${date.weekday}, ${date.date}`}
            accessibilityActions={[{ name: "again", label: "Write today again" }]}
            onAccessibilityAction={again}
            style={{ paddingHorizontal: MARGIN, paddingTop: 36, paddingBottom: 30 }}
          >
            <Type as="title">{date.weekday}</Type>
            <Type as="title" ink="faint">
              {date.date}
            </Type>
          </View>

          <Quiet rewriting={rewriting} />

          {!ready ? (
            <Reading />
          ) : state.empty ? (
            <Block>
              <Type as="page">There is no mail here yet.</Type>
              <Type as="page" ink="faint">
                The first letter that arrives starts the page.
              </Type>
            </Block>
          ) : (
            <>
              {results ? <Results onOpen={openThread} /> : null}
              {lead ? (
                <Block style={{ paddingBottom: 0 }}>
                  <Written id="lead" text={sentenceText(lead)} ink="full" />
                </Block>
              ) : null}
              <View style={{ gap: 14, paddingTop: 14 }}>
                {gathered(needs?.sentences.filter((s) => s.role !== "lead") ?? []).map((s) =>
                  s.id === "gathered" ? (
                    <Block key={s.id}>
                      <Run
                        sentence={s}
                        ink="faint"
                        as="page"
                        quiet
                        onPress={(ids) => ids[0] && openThread(ids[0])}
                      />
                    </Block>
                  ) : (
                    sentence(s, "needs")
                  ),
                )}
              </View>
              {state.page
                .filter((x) => x.kind === "knowing")
                .map((x) => (
                  <Part key="knowing" space={free ? 120 : 44}>
                    <Block style={{ paddingBottom: 12 }}>
                      <Type as="page" ink="faint" accessibilityRole="header">
                        {sentenceText(x.sentences[0] as PageSentence)}
                      </Type>
                    </Block>
                    <View style={{ gap: 12 }}>
                      {x.sentences.slice(1).map((s) =>
                        s.role === "group" ? (
                          <Block key={s.id}>
                            <Run
                              sentence={s}
                              ink="soft"
                              as="page"
                              onPress={(ids, text) =>
                                leaf.open(<ThreadLeaf title={text} threadIds={ids} onOpen={openThread} />)
                              }
                            />
                          </Block>
                        ) : (
                          sentence(s, "knowing")
                        ),
                      )}
                    </View>
                  </Part>
                ))}
              {state.page
                .filter((x) => x.kind === "aside")
                .map((x) => (
                  <Part key="aside" space={44}>
                    <Aside
                      paragraph={x}
                      onGroup={(ids) => {
                        const group = state.run.setAside.filter((g) => g.threadIds[0] === ids[0]);
                        haptics.tick();
                        command.show(asidePlan(group));
                      }}
                      onAll={() => {
                        haptics.tick();
                        command.show(asidePlan(state.run.setAside));
                      }}
                      count={state.run.setAside.reduce((sum, g) => sum + g.count, 0)}
                    />
                  </Part>
                ))}
              <Days
                days={state.days}
                onPress={(ids, text) =>
                  ids.length === 1 && ids[0]
                    ? openThread(ids[0])
                    : leaf.open(<ThreadLeaf title={text} threadIds={ids} onOpen={openThread} />, {
                        label: text,
                      })
                }
              />
            </>
          )}
        </View>
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="none"
        style={[
          { position: "absolute", left: 0, right: 0, top: insets.top + 12, alignItems: "center" },
          pull,
        ]}
      >
        <Type as="note" ink="faint">
          {pulled ? "Let go to write today again" : "Pull to write today again"}
        </Type>
      </Animated.View>

      <Edge style={top} height={insets.top + 40}>
        <Type as="note" ink="soft" style={{ paddingVertical: 8 }}>
          {`${date.weekday}, ${date.date}`}
        </Type>
      </Edge>

      <CommandLine
        command={command}
        placeholder="Tell Akatsuki what to do"
        examples={examples}
        initial={staged.open ? undefined : { text: staged.line, focus: staged.focus === "line" }}
      />
    </View>
  );
}

function Block({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[{ paddingHorizontal: MARGIN }, style]}>{children}</View>;
}

function Part({ children, space }: { children: ReactNode; space: number }) {
  return (
    <Animated.View
      layout={LinearTransition.duration(MOTION.unfold).easing(MOTION.ease)}
      style={{ paddingTop: space }}
    >
      {children}
    </Animated.View>
  );
}

/** Lines about the page itself: no connection, still reading, could not read, off. One at a time, in small type. */
function Quiet({ rewriting }: { rewriting: boolean }) {
  const state = usePageState();
  const leaf = useLeaf();
  const ai = useAiChoice();
  const line = state.offline
    ? { text: "No connection. This is your mail as it was; what you do now goes out later.", act: null }
    : state.loading
      ? null
      : rewriting
        ? { text: "Writing today again.", act: null }
        : state.ai === "failed"
          ? {
              text: `The page is written without Akatsuki. ${state.aiProblem ?? "It did not answer."}`,
              act: { title: "Try again", run: () => void state.rewrite() },
            }
          : ai.why
            ? {
                text: ai.why,
                act: ai.offer
                  ? { title: ai.offer, run: () => leaf.open(<ConsentLeaf />, { label: "Turn on Akatsuki" }) }
                  : ai.status === "off"
                    ? {
                        title: "Turn it on",
                        run: () => router.navigate({ pathname: "/settings", params: { at: "ai" } }),
                      }
                    : null,
              }
            : state.ai === "reading"
              ? { text: "Reading your mail.", act: null }
              : null;
  if (!line) return null;
  return (
    <Appear
      duration={MOTION.turn}
      style={{ paddingHorizontal: MARGIN, paddingBottom: 18 }}
      accessibilityLiveRegion="polite"
    >
      <Type as="note" ink="faint" style={{ fontSize: 14, lineHeight: 20 }}>
        {line.text}
        {line.act ? (
          <>
            {" "}
            <Inline ink="full" onPress={line.act.run}>
              {line.act.title}
            </Inline>
          </>
        ) : null}
      </Type>
    </Appear>
  );
}

/** Before anything has arrived: nothing for a moment, then one line. No skeletons: a page is empty until written. */
function Reading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 700);
    return () => clearTimeout(t);
  }, []);
  return slow ? (
    <Appear style={{ paddingHorizontal: MARGIN }}>
      <Type as="page" ink="faint" accessibilityLiveRegion="polite">
        Fetching your mail.
      </Type>
    </Appear>
  ) : null;
}

/** A sentence whose parts stand for conversations: "Six newsletters, two receipts and three notifications." */
function Run({
  sentence,
  ink,
  as,
  quiet = false,
  onPress,
}: {
  /** Without the thread under each part: names of what is done, which can be opened but need nothing. */
  quiet?: boolean;
  sentence: PageSentence;
  ink: "soft" | "faint";
  as: "page" | "past";
  onPress: (threadIds: string[], text: string) => void;
}) {
  return (
    <Type as={as} ink={ink}>
      {sentence.segments.map((seg, i) =>
        seg.threadIds.length > 0 ? (
          <Inline
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one sentence have no other name
            key={i}
            accessibilityLabel={seg.text}
            onPress={() => onPress(seg.threadIds, seg.text)}
            style={quiet && { textDecorationLine: "none" }}
          >
            {/* "three notifications" breaks as one word, or its line runs on over the space. */}
            {curly(seg.text).replace(/ /g, "\u00a0")}
          </Inline>
        ) : (
          curly(seg.text)
        ),
      )}
    </Type>
  );
}

function Aside({
  paragraph,
  count,
  onGroup,
  onAll,
}: {
  paragraph: WrittenParagraph;
  count: number;
  onGroup: (threadIds: string[]) => void;
  onAll: () => void;
}) {
  const [lead, ...rest] = paragraph.sentences;
  const groups = rest.filter((s) => s.role === "group");
  const done = rest.filter((s) => s.entry);
  return (
    <>
      <Block>
        <Type as="page" ink="faint" accessibilityRole="header">
          {lead ? sentenceText(lead) : "Set aside."}
        </Type>
        {groups.map((s) => (
          <View key={s.id} style={{ paddingTop: 10 }}>
            <Run sentence={s} ink="faint" as="page" onPress={onGroup} />
          </View>
        ))}
      </Block>
      {done.map((s) => (
        <View key={s.id} style={{ paddingTop: 10 }}>
          <Sentence
            id={s.id}
            entry={s.entry?.id}
            text={sentenceText(s)}
            ink="faint"
            onUndo={s.entry && undoOf.get(s.entry.id)}
          />
        </View>
      ))}
      {count > 1 ? (
        <Block style={{ paddingTop: 6, alignItems: "flex-start" }}>
          <Word ink="soft" onPress={onAll}>{`Archive all ${count}`}</Word>
        </Block>
      ) : null}
    </>
  );
}

/** What was found, written at the top of the page until it is put away. */
function Results({ onOpen }: { onOpen: (threadId: string) => void }) {
  const p = usePage();
  const mail = useMail();
  const state = usePageState();
  const r = useStore(found);
  if (!r) return null;
  const rows = r.rows.slice(0, 6);
  return (
    <Appear accessibilityLiveRegion="polite" style={{ paddingHorizontal: MARGIN, paddingBottom: 44 }}>
      <Type as="page" accessibilityRole="header" style={{ paddingBottom: 8 }}>
        {curly(r.title)}
      </Type>
      {r.explanation ? (
        <Type as="note" ink="faint" style={{ paddingBottom: 6 }}>
          {r.explanation}
        </Type>
      ) : null}
      <View style={{ marginHorizontal: -MARGIN }}>
        {rows.map((row) => (
          <Entry
            key={row._id}
            id={`found:${row._id}`}
            name={nameOf(personOf(row, mail.selfEmails))}
            line={cleanSubject(row.subject) || row.snippet}
            date={rowDate(row.lastMessageAt, state.now, mail.timeZone)}
            fresh={row.unreadCount > 0}
            onOpen={() => onOpen(row._id)}
          />
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 24 }}>
        {r.rows.length > rows.length ? (
          <Word ink="soft" onPress={() => router.navigate({ pathname: "/search", params: { q: r.query } })}>
            {`All ${r.rows.length}`}
          </Word>
        ) : null}
        <Word ink="soft" onPress={() => found.set(null)}>
          Put away
        </Word>
      </View>
      <View style={{ height: 1, marginTop: 20, backgroundColor: p.rule, width: 32 }} />
    </Appear>
  );
}

function Days({
  days,
  onPress,
}: {
  days: readonly PastDay[];
  onPress: (threadIds: string[], text: string) => void;
}) {
  return (
    <View style={{ paddingTop: 72, gap: 40 }}>
      {days.map((d) => (
        <Block key={d.id}>
          <Type as="past" ink="soft" accessibilityRole="header" style={{ paddingBottom: 6 }}>
            {d.title}
          </Type>
          <Type as="past" ink="faint">
            {d.paragraph.sentences.map((s, i) => (
              <Type as="past" ink="faint" key={s.id}>
                {i > 0 ? " " : ""}
                {s.segments.map((seg, j) =>
                  seg.threadIds.length > 0 ? (
                    <Type
                      as="past"
                      ink="faint"
                      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one sentence have no other name
                      key={j}
                      accessibilityRole="link"
                      onPress={() => onPress(seg.threadIds, seg.text.replace(/\.$/, ""))}
                    >
                      {curly(seg.text)}
                    </Type>
                  ) : (
                    curly(seg.text)
                  ),
                )}
              </Type>
            ))}
          </Type>
        </Block>
      ))}
    </View>
  );
}
