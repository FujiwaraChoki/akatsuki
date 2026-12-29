// A new message starts with one question. The answer names who and says what; the paper then has everyone, a subject
// and the text, and every part of it can be changed.
import { api } from "@akatsuki/convex";
import { letterKey, startLetter, subjectFor } from "@akatsuki/pilot";
import { useReply } from "@akatsuki/pilot/react";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAiEnv } from "../../src/lib/ai";
import { convex } from "../../src/lib/clients";
import * as haptics from "../../src/lib/haptics";
import { newClientId } from "../../src/lib/ids";
import { useMail } from "../../src/state/mail";
import { type Addr, emptyCompose } from "../../src/vm/compose";
import { fieldStyle, GoButton, TextAction } from "../kit/Button";
import { ConsentSheet } from "../kit/ConsentSheet";
import { useKeyboard } from "../kit/keyboard";
import { FloatingLine } from "../kit/Line";
import { GlassButton } from "../kit/Menu";
import { type Listening, Mic } from "../kit/Mic";
import { TimeSheet } from "../kit/TimeSheet";
import { TopBar } from "../kit/TopBar";
import { Txt } from "../kit/Txt";
import { callName } from "../logic/words";
import { useLetter } from "../stage/Fields";
import { Paper, type PaperHandle } from "../stage/Paper";
import { complain, useFocusActions } from "../state/actions";
import { useShown } from "../state/show";
import { letters, replies } from "../state/stores";
import { useWriter } from "../state/writer";
import { MOTION, SPACE, TYPE, useFocus } from "../theme";

const EXAMPLE = "Invite Kwame to dinner on Saturday";

export function NewScreen() {
  const params = useLocalSearchParams<{ letter?: string; to?: string; say?: string }>();
  const [clientDraftId] = useState(() => params.letter ?? newClientId());
  const id = letterKey(clientDraftId);
  const { c } = useFocus();
  const mail = useMail();
  const ai = useAiEnv();
  const act = useFocusActions();
  const writer = useWriter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboard();
  const reply = useReply(replies, id);
  const letter = useLetter(id);
  const paper = useRef<PaperHandle>(null);
  const low = useSharedValue(0);
  const lift = useSharedValue(0);
  const [line, setLine] = useState(params.say ?? "");
  // A letter that came back (Undo, or it could not be sent) opens where it was left.
  const [started, setStarted] = useState(!!params.letter);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState<Listening>({ kind: "off" });
  const [time, setTime] = useState(false);
  const [consent, setConsent] = useState(false);
  const status = ai.quickStatus("write");
  const canWrite = status === "ready" || status === "loading";
  /** The subject the app chose, to know when the person has their own. */
  const chosen = useRef<string | null>(null);

  useEffect(() => {
    const from = mail.identities.find((i) => i.isDefault) ?? mail.identities[0];
    if (!from) return;
    const state = emptyCompose(clientDraftId, from.accountId, from.email);
    letters.open(id, params.to ? { ...state, to: [{ email: params.to }] } : state);
  }, [id, clientDraftId, mail.identities, params.to]);

  const close = useCallback(() => {
    void letters.flush();
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, []);

  const subject = useCallback(
    (next: string) => {
      if (!next) return;
      letters.update(
        id,
        (s) => {
          // Whatever the person typed there stays.
          if (s.subject.trim() && s.subject !== chosen.current) return s;
          chosen.current = next;
          return { ...s, subject: next };
        },
        "app",
      );
    },
    [id],
  );

  const write = async (said: string) => {
    const text = said.trim();
    if (!text || busy) return;
    setBusy(true);
    haptics.tick();
    try {
      const start = await startLetter(text, {
        people: [],
        lookup: async (name) =>
          ((await convex?.query(api.contacts.search, { q: name, limit: 5 }).catch(() => [])) ?? []) as Addr[],
      });
      letters.update(id, (s) => {
        const pending = { ...s.pending };
        for (const u of start.unresolved) pending[u.field] = u.text;
        return {
          ...s,
          to: start.to.length ? start.to : s.to,
          cc: start.cc,
          bcc: start.bcc,
          pending,
        };
      });
      subject(start.subject);
      if (!start.instruction) {
        // Only a name: the paper asks what to say.
        setStarted(true);
        return;
      }
      setStarted(true);
      if (start.unresolved.length) setTimeout(() => paper.current?.fields(), 400);
      const r = await writer.revise(id, start.instruction);
      if ("problem" in r) complain("write", r.problem);
      else if (r.result === "done") {
        haptics.impact();
        subject(start.subject || subjectFor(start.instruction, replies.get(id).text));
      }
    } finally {
      setBusy(false);
    }
  };
  const byHand = () => {
    haptics.tick();
    replies.writeMyself(id);
    if (line.trim()) replies.edit(id, line.trim());
    setStarted(true);
    setTimeout(() => paper.current?.fields(), 350);
  };

  // A letter that is for nobody yet, like one that is forwarded, asks for that first.
  const forNobody = started && !!params.letter && !!letter && !letter.to.length && !letter.cc.length;
  const asked = useRef(false);
  useEffect(() => {
    if (!forNobody || asked.current) return;
    asked.current = true;
    const t = setTimeout(() => paper.current?.fields(), 350);
    return () => clearTimeout(t);
  }, [forNobody]);

  const everyone = letter ? [...letter.to, ...letter.cc] : [];
  const who = everyone[0] ? callName(everyone[0]) : "";
  const send = (sendAt?: number) =>
    act.send(id, {
      ...(sendAt !== undefined && { sendAt }),
      onGone: () => {
        lift.set(1);
        close();
      },
      onBack: () => router.push({ pathname: "/new", params: { letter: clientDraftId } }),
    });

  useShown("written", mail.identities.length > 0 && status === "ready", () => void write(line || EXAMPLE));
  useShown("byhand", mail.identities.length > 0, byHand);

  const foot = useAnimatedStyle(() => ({
    paddingBottom: Math.max(insets.bottom, keyboard.height.get()) + SPACE.inset,
  }));
  const listeningNow = listening.kind !== "off";
  return (
    <View style={{ flex: 1, backgroundColor: started ? c.desk : c.page }}>
      {started ? (
        <Animated.View entering={FadeIn.duration(MOTION.base)} style={{ flex: 1 }}>
          <Paper
            ref={paper}
            fresh
            id={id}
            who={who}
            retry={() => void replies.retry(id)}
            aiStatus={status}
            egress={writer.egress}
            active
            height={height}
            top={insets.top + 56}
            bottom={Math.max(insets.bottom - 8, SPACE.inset)}
            strip={0}
            low={low}
            lift={lift}
            keyboard={keyboard}
            onSend={() => send()}
            onSendLater={() => setTime(true)}
            onLater={() => {}}
            onDone={() => {}}
            onTurnOn={() => setConsent(true)}
            onClose={close}
          />
        </Animated.View>
      ) : (
        <Animated.View
          exiting={FadeOut.duration(MOTION.quick)}
          style={{ flex: 1, paddingTop: insets.top + 68 }}
        >
          <View style={{ flex: 1, paddingHorizontal: SPACE.edge }}>
            <Txt size="ask" medium accessibilityRole="header" nativeID="question">
              {"What do you want to say,\nand to whom?"}
            </Txt>
            <TextInput
              testID="question"
              accessibilityLabel="What do you want to say, and to whom?"
              multiline
              autoFocus={!params.say}
              value={line}
              onChangeText={setLine}
              placeholder={listeningNow ? "" : EXAMPLE}
              placeholderTextColor={c.faint}
              selectionColor={c.ink}
              submitBehavior="blurAndSubmit"
              returnKeyType="go"
              onSubmitEditing={() => (canWrite ? void write(line) : byHand())}
              style={[
                fieldStyle(c.ink, "ask"),
                { marginTop: 10, lineHeight: TYPE.ask.lineHeight, minHeight: 120, flexShrink: 1 },
              ]}
            />
            {listeningNow ? (
              <Txt tone="soft" accessibilityLiveRegion="polite">
                {listening.kind === "writing"
                  ? "Writing down what you said"
                  : listening.kind === "on"
                    ? `${listening.elapsed}   ${listening.held ? "Let go when you are done" : "Tap when you are done"}`
                    : ""}
              </Txt>
            ) : null}
          </View>
          <Animated.View
            style={[
              { flexDirection: "row", alignItems: "center", paddingLeft: SPACE.edge, paddingRight: 20 },
              foot,
            ]}
          >
            {canWrite ? (
              <>
                <TextAction testID="write-myself" label="Write it myself" onPress={byHand} />
                <View style={{ flex: 1 }} />
                <Mic
                  label="Say it"
                  onListening={setListening}
                  onText={(t) => {
                    setLine((l) => [l.trim(), t].filter(Boolean).join(" "));
                  }}
                />
                <View style={{ width: 8 }} />
                <GoButton
                  testID="write"
                  label="Write"
                  disabled={!line.trim() || busy}
                  onPress={() => void write(line)}
                />
              </>
            ) : (
              <>
                <TextAction label="Let Akatsuki write it" onPress={() => setConsent(true)} />
                <View style={{ flex: 1 }} />
                <GoButton testID="write" label="Go on" onPress={byHand} />
              </>
            )}
          </Animated.View>
        </Animated.View>
      )}
      <TopBar
        left={
          <View style={{ marginLeft: -8 }}>
            <GlassButton
              testID="close"
              icon="close"
              label={reply.text.trim() ? "Close and keep the draft" : "Close"}
              onPress={close}
            />
          </View>
        }
      />
      <TimeSheet
        use={time ? "send" : null}
        who={who}
        onClose={() => setTime(false)}
        onPick={(at) => {
          setTime(false);
          const hold = send(at);
          if (hold) complain("send", hold.sentence);
        }}
      />
      <ConsentSheet open={consent} onClose={() => setConsent(false)} />
      <FloatingLine top />
    </View>
  );
}
