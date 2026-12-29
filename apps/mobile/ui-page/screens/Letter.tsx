// A new letter. It starts with one question; the answer names the people and says what to write. Then it lies there like
// any other letter: who, about what and every word can be changed where it stands.

import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, TextInput, type TextInputInstance, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { convex } from "../../src/lib/clients";
import * as haptics from "../../src/lib/haptics";
import { newClientId } from "../../src/lib/ids";
import { useMail } from "../../src/state/mail";
import { dismissToast, showToast } from "../../src/state/toasts";
import { composeFromThread, emptyCompose, parseAddress } from "../../src/vm/compose";
import { useStaged } from "../logic/demo";
import { takeOver } from "../logic/handover";
import { ABOUT, subjectIn } from "../logic/heading";
import { DISCARD_MS } from "../logic/letters";
import { usePageState } from "../logic/PageProvider";
import {
  type Addr,
  cleanSubject,
  findBlanks,
  type LetterStart,
  letterKey,
  missingSentence,
  nameOf,
  startLetter,
  subjectFor,
} from "../logic/pilot";
import { blankStart, letters, replies } from "../logic/state";
import { useActs } from "../logic/useActs";
import { type Command, useCommand } from "../logic/useCommand";
import { useLetter } from "../logic/useLetter";
import { useSend } from "../logic/useSend";
import { useWriter } from "../logic/useWriter";
import { Appear } from "../parts/Appear";
import { unread } from "../parts/a11y";
import { Button } from "../parts/Button";
import { CommandLine, LINE_ROOM } from "../parts/CommandLine";
import { ComposeKeys } from "../parts/ComposeKeys";
import { Edge } from "../parts/Edge";
import type { EditorHandle } from "../parts/Editor";
import { useCaretInView, useKeyboardInset } from "../parts/keyboard";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { ByHand, History, LetterText } from "../parts/LetterText";
import { PeopleLeaf } from "../parts/PeopleLeaf";
import { TimeLeaf } from "../parts/TimeLeaf";
import { Inline, Type, Word } from "../parts/Type";
import { HEAD_TOP, Unfold, Unfolded, useFolding } from "../parts/Unfold";
import { HIT, MARGIN, MAX_SCALE, MEASURE, MOTION, TYPE, usePage } from "../theme";

/** A note about a letter that was put away, once its sheet is gone: its button may open the letter again. */
const afterFold = (note: Parameters<typeof showToast>[0]) =>
  void setTimeout(() => showToast(note), MOTION.unfold + 80);

type Unknown = LetterStart["unresolved"][number];

export function Letter() {
  const params = useLocalSearchParams<{ letter?: string }>();
  const [key] = useState(() => params.letter ?? letterKey(newClientId()));
  return (
    <Unfold
      origin={null}
      onFold={() => {
        const s = letters.whole(key);
        if (!s || !letters.touched(key)) return;
        void letters.flush(key);
        afterFold({
          id: "kept",
          text: "Your letter is kept in Drafts.",
          actions: [
            {
              label: "Open",
              run: () => {
                dismissToast("kept");
                router.navigate({ pathname: "/compose", params: { letter: key } });
              },
            },
          ],
        });
      }}
    >
      <Writing letterId={key} />
    </Unfold>
  );
}

function Writing({ letterId: key }: { letterId: string }) {
  const p = usePage();
  const mail = useMail();
  const page = usePageState();
  const params = useLocalSearchParams<{ letter?: string; forward?: string; to?: string; name?: string }>();
  const insets = useSafeAreaInsets();
  const leaf = useLeaf();
  const { fold } = useFolding();
  const keyboard = useKeyboardInset();
  const staged = useStaged();
  const acts = useActs();
  const send = useSend(acts);
  const letter = useLetter(key);
  const command = useCommand(acts, {
    letter: true,
    revise: (instruction) => void revise(key, instruction),
    onSend: (at) => later(at),
  });
  const { revise, egress, status } = useWriter();
  const editor = useRef<EditorHandle>(null);
  const subject = useRef<TextInputInstance>(null);
  const [unknown, setUnknown] = useState<readonly Unknown[]>([]);
  const [asked, setAsked] = useState(!!params.letter);
  const [named, setNamed] = useState(false);
  const [editing, setEditing] = useState(false);
  const { state, reply: r } = letter;
  const forward = useQuery(
    api.mail.getThread,
    params.forward ? { threadId: params.forward as Id<"threads"> } : "skip",
  );

  const from = mail.defaultIdentity;
  const make = useCallback(() => {
    const id = key.slice(letterKey("").length);
    const known = params.to ? parseAddress(params.to) : null;
    if (params.forward && forward)
      return composeFromThread("forward", {
        clientDraftId: id,
        threadId: params.forward,
        subject: forward.thread.subject,
        messages: forward.messages,
        selfEmails: mail.selfEmails,
        identityEmail:
          mail.identities.find((i) => i.accountId === forward.account._id && i.isDefault)?.email ??
          forward.account.email,
      });
    const empty = emptyCompose(id, (from?.accountId as string | undefined) ?? null, from?.email ?? null);
    return known ? { ...empty, to: [{ ...known, ...(params.name ? { name: params.name } : {}) }] } : empty;
  }, [key, params.to, params.name, params.forward, forward, from, mail.selfEmails, mail.identities]);
  const can = !!from && (!params.forward || !!forward);
  useEffect(() => {
    if (can) void letters.open(key, make);
  }, [can, key, make]);
  // Without AI there is no question to ask: the empty letter is the start.
  const off = status !== "ready" && status !== "loading";
  useEffect(() => {
    if (off) replies.turnOff(key);
  }, [off, key]);

  const lookup = useCallback(
    async (name: string): Promise<Addr[]> =>
      ((await convex?.query(api.contacts.search, { q: name, limit: 5 }).catch(() => [])) ?? []) as Addr[],
    [],
  );
  const { people } = page;
  /** The first line: who, and what to say. */
  const begin = useCallback(
    async (line: string) => {
      const start = await startLetter(line, { people, lookup });
      setUnknown(start.unresolved);
      setAsked(true);
      letters.change(key, (s) => ({
        ...s,
        to: s.to.length > 0 && start.to.length === 0 ? s.to : start.to,
        cc: start.cc,
        bcc: start.bcc,
        subject: s.subject || start.subject,
      }));
      if (!start.instruction) return void setTimeout(() => editor.current?.focus(), 80);
      haptics.tick();
      const said = start.subject;
      const done = await revise(key, start.instruction);
      if (done === "replaced") setTimeout(() => editor.current?.focus(), 80);
      if (done !== "done") return;
      // The words are better at naming the letter than the order was, unless the person named it.
      const better = subjectFor(start.instruction, replies.get(key).text);
      letters.change(key, (s) =>
        s.kind === "new" && s.subject === said && better ? { ...s, subject: better } : s,
      );
    },
    [people, lookup, key, revise],
  );
  const first = useMemo<Command>(
    () => ({
      ...command,
      run: async (line) => {
        await begin(line);
        return false;
      },
    }),
    [command, begin],
  );
  const handed = useRef(false);
  const ready = !!state;
  useEffect(() => {
    if (!ready || handed.current) return;
    handed.current = true;
    const h = takeOver("compose");
    if (h) return void begin(h.say);
    if (!blankStart.get() || replies.get(key).text) return;
    replies.writeMyself(key);
    setAsked(true);
  }, [ready, begin, key]);

  // ───────────── sending ─────────────
  const blank = r.author === "akatsuki" ? findBlanks(r.text)[0] : undefined;
  const go = (at?: number, bare = false): unknown => {
    if (blank) {
      haptics.warning();
      return editor.current?.fill();
    }
    const s = letters.get(key);
    if (!s) return;
    if (s.to.length + s.cc.length + s.bcc.length === 0)
      return leaf.open(<PeopleLeaf letterKey={key} />, { label: "Who gets it" });
    if (!s.subject.trim() && !bare)
      return leaf.open(
        <LeafBody title="It has no subject">
          <LeafLine
            title="Add one"
            onPress={() => {
              leaf.close();
              setTimeout(() => subject.current?.focus(), 300);
            }}
          />
          <LeafLine
            title="Send it without"
            ink="soft"
            onPress={() => {
              leaf.close();
              go(at, true);
            }}
          />
        </LeafBody>,
        { label: "No subject" },
      );
    const problem = send(key, at !== undefined ? { at } : {});
    if (problem) return command.show({ kind: "nothing", title: problem });
    fold();
  };
  const later = (initial: number | null) =>
    leaf.open(<TimeLeaf purpose="send" initial={initial} onPick={(at) => go(at)} />, { label: "Send later" });
  const discard = () => {
    haptics.impact();
    const restore = letters.discard(key);
    fold();
    afterFold({
      id: "kept",
      text: "The letter is gone.",
      durationMs: DISCARD_MS - 500,
      actions: [
        {
          label: "Undo",
          run: () => {
            restore();
            router.navigate({ pathname: "/compose", params: { letter: key } });
          },
        },
      ],
    });
  };

  const list = useAnimatedRef<Animated.ScrollView>();
  const y = useSharedValue(0);
  const onCaret = useCaretInView(list, y);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.value = e.contentOffset.y;
    },
    onEndDrag: (e) => {
      if (e.contentOffset.y < -76) scheduleOnRN(fold);
    },
  });
  const cover = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [2, 18], [0, 1], "clamp") }));

  const writing = r.status === "writing";
  const lying = asked || off || r.text.trim() !== "" || letter.files.length > 0;
  const holds = r.text.trim() !== "" || letter.files.length > 0 || state?.kind === "forward";
  const everyone = state ? [...state.to, ...state.cc, ...state.bcc] : [];
  // Without AI the empty letter lies there from the start, and its first line still says who and what.
  const begins = !lying || (off && !asked && !holds && everyone.length === 0);
  const names = everyone.map(nameOf);

  return (
    <View style={{ flex: 1 }}>
      <ComposeKeys send={() => void go()} later={() => later(null)} discard={discard} out={fold} />
      <Animated.ScrollView
        ref={list}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{
          paddingTop: insets.top + HEAD_TOP,
          paddingBottom: (keyboard.open > 0 ? keyboard.open : insets.bottom) + LINE_ROOM + 16,
        }}
      >
        <View style={{ width: "100%", maxWidth: MEASURE, alignSelf: "center", paddingHorizontal: MARGIN }}>
          {lying ? (
            <Appear>
              <Type as="page" accessibilityRole="header">
                {"To "}
                {names.length === 0 ? (
                  <Inline
                    ink="faint"
                    onPress={() => leaf.open(<PeopleLeaf letterKey={key} />, { label: "Who gets it" })}
                  >
                    somebody
                  </Inline>
                ) : (
                  <Inline onPress={() => leaf.open(<PeopleLeaf letterKey={key} />, { label: "Who gets it" })}>
                    {names.length > 3
                      ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`
                      : join(names)}
                  </Inline>
                )}
                ,
              </Type>
              <View>
                {!state?.subject && !(writing && !named) ? (
                  <View style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none" {...unread()}>
                    <Type as="page">
                      <Type as="page" style={{ color: p.ink.clear }}>
                        {ABOUT}
                      </Type>
                      <Type as="page" ink="faint">
                        what?
                      </Type>
                    </Type>
                  </View>
                ) : null}
                <TextInput
                  ref={subject}
                  value={ABOUT + (state?.subject ?? "")}
                  onChangeText={(t) => {
                    setNamed(true);
                    letters.change(key, (s) => ({ ...s, subject: subjectIn(t) }));
                  }}
                  multiline
                  scrollEnabled={false}
                  submitBehavior="blurAndSubmit"
                  onSubmitEditing={() => editor.current?.focus()}
                  returnKeyType="next"
                  selectionColor={p.ink.full}
                  keyboardAppearance={p.mode}
                  accessibilityLabel="Subject"
                  maxFontSizeMultiplier={MAX_SCALE.page}
                  {...(Platform.OS === "web" && { rows: 1 })}
                  style={[
                    TYPE.page,
                    { color: p.ink.full, padding: 0, paddingTop: 0, paddingBottom: 0, minHeight: 36 },
                    Platform.OS === "web" &&
                      ({
                        outlineStyle: "none",
                        fieldSizing: "content",
                        resize: "none",
                        overflow: "hidden",
                      } as object),
                  ]}
                />
              </View>
              {unknown.length > 0 ? (
                <Unknowns
                  list={unknown}
                  onPick={(u, who) => {
                    letter.add(u.field, who);
                    setUnknown((l) => l.filter((x) => x !== u));
                  }}
                  onAdd={(u) => {
                    setUnknown((l) => l.filter((x) => x !== u));
                    leaf.open(<PeopleLeaf letterKey={key} />, { label: "Who gets it" });
                  }}
                />
              ) : null}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 20,
                  minHeight: HIT,
                  marginBottom: 10,
                }}
              >
                <Type as="note" ink="faint" numberOfLines={1} style={{ flex: 1 }}>
                  {[
                    r.author === "you" && r.text.trim() ? "Written by you" : "",
                    state?.identityEmail ? `from ${state.identityEmail}` : "",
                  ]
                    .filter(Boolean)
                    .join(", ")
                    .replace(/^from/, "From")}
                </Type>
                <History letterKey={key} canUndo={r.canUndo && !writing} canRedo={r.canRedo && !writing} />
                <ByHand letter={letter} editor={editor} />
              </View>
              {letter.state ? (
                <LetterText
                  letter={letter}
                  editor={editor}
                  byline={false}
                  placeholder={
                    state?.kind === "forward" ? "Add a few words, or send it as it is" : "Write it here"
                  }
                  egress={r.hasAkatsuki ? egress : null}
                  onRetry={() => void replies.retry(key)}
                  onFocusChange={setEditing}
                  onCaret={onCaret}
                  room={175}
                  words={[{ title: "Discard", onPress: discard }]}
                />
              ) : null}
            </Appear>
          ) : (
            <Appear>
              <Type as="title" accessibilityRole="header">
                {params.to
                  ? `What do you want to say to ${params.name?.split(" ")[0] || params.to}?`
                  : params.forward
                    ? "Who should have it, and what do you want to add?"
                    : "What do you want to say, and to whom?"}
              </Type>
              {params.forward && forward ? (
                <Type as="note" ink="faint" style={{ paddingTop: 12 }}>
                  {`“${cleanSubject(forward.thread.subject)}” goes along.`}
                </Type>
              ) : null}
              <Word
                ink="soft"
                style={{ marginTop: 12 }}
                onPress={() => {
                  setAsked(true);
                  replies.writeMyself(key);
                  setTimeout(() => (everyone.length > 0 ? editor.current?.focus() : null), 80);
                  if (everyone.length === 0)
                    leaf.open(<PeopleLeaf letterKey={key} />, { label: "Who gets it" });
                }}
              >
                Write it myself
              </Word>
            </Appear>
          )}
        </View>
      </Animated.ScrollView>
      <Edge style={cover} height={insets.top + 48} />
      <View
        style={{ position: "absolute", left: 0, right: 0, top: 0, alignItems: "center" }}
        pointerEvents="box-none"
      >
        <Unfolded
          style={{
            width: "100%",
            maxWidth: MEASURE,
            flexDirection: "row",
            paddingTop: insets.top + 4,
            paddingHorizontal: MARGIN,
          }}
        >
          <Word onPress={fold} accessibilityLabel="Back to today">
            Today
          </Word>
        </Unfolded>
      </View>
      <CommandLine
        key={lying ? "revise" : "ask"}
        command={begins ? first : command}
        bare={!lying}
        placeholder={
          begins
            ? "Tell Tomas dinner moves to eight"
            : off
              ? "Tell Akatsuki what to do"
              : holds
                ? "Say it differently"
                : "Say what it should say"
        }
        examples={begins ? [] : off ? ["Send it on Monday"] : ["Shorter", "Warmer", "More formal"]}
        beside={
          lying && !holds && !writing && r.author !== "you" && r.error?.retryable && !page.offline ? (
            <Button
              title="Try again"
              onPress={() => {
                haptics.tick();
                void replies.retry(key);
              }}
            />
          ) : lying && (holds || writing || editing) ? (
            <Button
              title={
                holds && everyone.length === 0 && !blank
                  ? "Say who gets it"
                  : blank
                    ? (missingSentence([blank]) ?? "").replace(/ before you send\.$/, "")
                    : "Send"
              }
              hint={blank || everyone.length === 0 ? "Send waits for this" : "Hold to send it later"}
              disabled={writing || !holds || (page.offline && !blank)}
              onPress={() => go()}
              onLongPress={() => {
                haptics.impact();
                later(null);
              }}
            />
          ) : null
        }
        initial={lying ? undefined : { text: staged.line, focus: !handed.current }}
      />
    </View>
  );
}

/** Names the line had and nobody answers to, or several people do. */
function Unknowns({
  list,
  onPick,
  onAdd,
}: {
  list: readonly Unknown[];
  onPick: (u: Unknown, who: Addr) => void;
  onAdd: (u: Unknown) => void;
}) {
  return (
    <View style={{ paddingTop: 10 }}>
      {list.map((u) =>
        u.choices.length > 0 ? (
          <View key={u.text}>
            <Type as="note" ink="faint">
              {`Which ${u.text}?`}
            </Type>
            {u.choices.slice(0, 4).map((c) => (
              <LeafLine key={c.email} title={nameOf(c)} note={c.email} onPress={() => onPick(u, c)} />
            ))}
          </View>
        ) : (
          <Type key={u.text} as="note" ink="faint" style={{ paddingVertical: 4 }}>
            {`I have no address for ${u.text}. `}
            <Inline ink="full" onPress={() => onAdd(u)}>
              Add one
            </Inline>
          </Type>
        ),
      )}
    </View>
  );
}

const join = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
