// From signed in to the first conversation: where the mail is, your name, whether Akatsuki writes, and the door.
// One question at a time; the server knows how far you are, so closing the app loses nothing.
import { senderName } from "@akatsuki/ai/sender";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { useShortcuts } from "../../src/state/keyboard";
import { useMail } from "../../src/state/mail";
import { planStatus } from "../../src/vm/plan";
import { fieldStyle, GoButton, TextAction } from "../kit/Button";
import { ConsentWords } from "../kit/ConsentWords";
import { Thing } from "../kit/Page";
import { Txt } from "../kit/Txt";
import { accountState } from "../logic/account";
import { complain } from "../state/actions";
import { useWriting } from "../state/consent";
import { signOut } from "../state/leave";
import { useShow, useShown } from "../state/show";
import { RADIUS, SPACE, TYPE, useFocus } from "../theme";
import { AskPage, Under } from "./Ask";
import { MAIL_STAYS, OtherMailbox, Providers } from "./Connect";

export function Welcome({ onDone }: { onDone: () => void }) {
  const mail = useMail();
  const writing = useWriting();
  const updateProfile = useMutation(api.me.updateProfile);
  const show = useShow();
  const { c } = useFocus();
  const [more, setMore] = useState(false);
  const [other, setOther] = useState(show === "servers" || show === "imap");
  const [named, setNamed] = useState(false);
  const [chosen, setChosen] = useState<null | "on" | "off">(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  // Nothing here goes back by a key; the keys of the screens behind it must not act either.
  useShortcuts("list", {});

  const out = <TextAction testID="sign-out" label="Sign out" onPress={signOut} />;
  const add = (again?: boolean) => {
    setOther(false);
    setMore(false);
    if (again) haptics.success();
  };
  const accounts = mail.accounts.filter((a) => a.status !== "removing");
  useShown(
    "ready",
    accounts.length > 0 && !writing.on,
    () => void writing.turnOn().then(() => setChosen("on")),
  );
  const me = mail.me;
  if (!me) return <AskPage title="" />;

  // The app sells nothing (App Store 3.1.1), so it only says how things are.
  if (!mail.entitled) {
    const plan = planStatus(me.entitlement, me.billing, Date.now(), mail.timeZone);
    return (
      <AskPage
        step="plan"
        title="This account has no plan yet."
        lead={`You are signed in as ${me.email}. ${plan.detail ?? "Mail is not available on this account yet."} As soon as it is, this page moves on by itself.`}
        right={out}
      />
    );
  }

  if (other) return <OtherMailbox onBack={() => setOther(false)} onConnected={() => add()} />;
  if (accounts.length === 0 || more)
    return (
      <AskPage
        step="where"
        title={more ? "Which mailbox do you want to add?" : "Where is your mail?"}
        lead={MAIL_STAYS}
        left={more ? <TextAction label="Back" onPress={() => setMore(false)} /> : null}
        right={more ? null : out}
        paper={
          <View style={{ paddingVertical: 10, borderRadius: RADIUS.paper, overflow: "hidden" }}>
            <Providers edge={SPACE.paper} onConnected={add} onOther={() => setOther(true)} />
          </View>
        }
      />
    );

  if (!named && !senderName(me.name)) {
    const save = async () => {
      const next = senderName(name);
      if (!next) {
        haptics.warning();
        setProblem("Write the name people know you by.");
        return field.current?.focus();
      }
      setBusy(true);
      try {
        await updateProfile({ name: next });
        setNamed(true);
      } catch (e) {
        setProblem(errorText(e));
      }
      setBusy(false);
    };
    return (
      <AskPage
        step="name"
        title="What name do you sign with?"
        lead="It stands under your messages and beside your address."
        right={out}
        paper={
          <View style={{ paddingLeft: SPACE.paper, paddingRight: 8, paddingBottom: 8, paddingTop: 16 }}>
            <TextInput
              ref={field}
              testID="name"
              autoFocus
              accessibilityLabel="Your name"
              value={name}
              onChangeText={(v) => {
                setName(v);
                setProblem(null);
              }}
              maxLength={200}
              autoComplete="name"
              textContentType="name"
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              submitBehavior="submit"
              onSubmitEditing={() => void save()}
              placeholder="First and last name"
              placeholderTextColor={c.faint}
              selectionColor={c.ink}
              style={[fieldStyle(c.ink, "ask"), { height: 52, fontSize: TYPE.ask.fontSize }]}
            />
            <Under problem={problem} />
            <GoButton
              testID="name-save"
              label="Continue"
              held={busy || !name.trim()}
              onPress={() => void save()}
              style={{ alignSelf: "flex-end" }}
            />
          </View>
        }
      />
    );
  }

  if (!writing.on && chosen === null) {
    const yes = async () => {
      setBusy(true);
      try {
        await writing.turnOn();
        haptics.success();
        setChosen("on");
      } catch (e) {
        complain("consent", errorText(e));
      }
      setBusy(false);
    };
    return (
      <AskPage
        step="consent"
        title="Shall Akatsuki write your first drafts?"
        paper={
          <View style={{ padding: 8, paddingTop: 16 }}>
            <Txt style={{ textAlign: "center", marginBottom: 14 }}>Nothing is ever sent without you.</Txt>
            <GoButton
              testID="consent-yes"
              wide
              label={busy ? "One moment" : "Yes, write for me"}
              held={busy}
              onPress={() => !busy && void yes()}
            />
            <TextAction
              testID="consent-no"
              size="body"
              tone="ink"
              label="No, I write myself"
              hint="Everything else works the same. You can change this in Settings."
              disabled={busy}
              onPress={() => setChosen("off")}
              style={{ alignItems: "center", height: 52 }}
            />
          </View>
        }
      >
        <View style={{ paddingHorizontal: SPACE.edge, marginTop: 20 }}>
          <ConsentWords managed={writing.managed} />
        </View>
      </AskPage>
    );
  }

  const open = () => {
    // Connecting said so already where it worked; this is for a mailbox that was there before.
    updateProfile({ onboarding: "done" }).catch(() => undefined);
    onDone();
  };
  return (
    <AskPage
      step="ready"
      title="Your mail is on its way."
      lead={`The newest comes first, the rest follows while you work. Whoever waits for an answer is shown one at a time${
        writing.on && writing.provided ? ", with a reply to change or send." : "."
      }`}
      paper={
        <View style={{ padding: 8 }}>
          <GoButton testID="open-mail" wide label="Open your mail" onPress={open} />
          <TextAction
            testID="add-another"
            size="body"
            tone="ink"
            label="Add another mailbox"
            onPress={() => setMore(true)}
            style={{ alignItems: "center", height: 52 }}
          />
        </View>
      }
    >
      <View style={{ height: 20 }} />
      {accounts.map((a) => (
        <Thing key={a._id} title={a.email} {...accountState(a.status)} />
      ))}
    </AskPage>
  );
}

/** Keeps the person in the setup until they open their mail themselves, although connecting already ends it. */
export function useSetup(): { needed: boolean; end: () => void } {
  const mail = useMail();
  const state = mail.me?.profile.onboarding;
  const [phase, setPhase] = useState<"unknown" | "setup" | "done">("unknown");
  useEffect(() => {
    if (phase === "unknown" && state) setPhase(state === "done" ? "done" : "setup");
  }, [phase, state]);
  return {
    needed: phase === "setup" || (phase === "unknown" && !!state && state !== "done"),
    end: () => setPhase("done"),
  };
}
