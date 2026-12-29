// What Akatsuki remembers, to read, correct and take away: who you are, how you write, what it knows about people, and
// single facts. It is kept end-to-end encrypted, so this is also where a device gets the key.
import { EMPTY_MEMORY } from "@akatsuki/ai";
import { senderName } from "@akatsuki/ai/sender";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { useState } from "react";
import { View } from "react-native";
import { useMemory, type WaitingDevice } from "../../src/lib/memory";
import { useMail } from "../../src/state/mail";
import {
  editMemory,
  MEMORY_FIELD_MAX,
  removeFact,
  removePerson,
  vaultStatusText,
} from "../../src/vm/assistant";
import { curly } from "../logic/journal";
import { usePageState } from "../logic/PageProvider";
import { dayAndMonth, nameOf } from "../logic/pilot";
import { useAiChoice } from "../logic/useAiChoice";
import { AskLeaf } from "../parts/AskLeaf";
import { Button } from "../parts/Button";
import { Field } from "../parts/Field";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { Inline, Type, Word } from "../parts/Type";
import { Aside, fail, goTo, Head, Line, Section, say } from "./parts";

export function Memory() {
  const m = useMemory();
  const mail = useMail();
  const page = usePageState();
  const leaf = useLeaf();
  const ai = useAiChoice();
  const updateProfile = useMutation(api.me.updateProfile);
  const [code, setCode] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const memory = m.memory ?? EMPTY_MEMORY;
  const name = senderName(mail.me?.name);
  const run = (job: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    void job()
      .then(() => done && say(done))
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const known = (email: string) => {
    const who = page.people.find((x) => x.email.toLowerCase() === email.toLowerCase());
    return who ? nameOf(who) : email;
  };
  const write = (o: {
    title: string;
    text: string;
    max: number;
    lines?: number;
    hint: string;
    save: (text: string) => Promise<unknown>;
    forget?: () => void;
  }) => leaf.open(<WriteLeaf {...o} />, { label: o.title });
  const back = (before: typeof memory, text: string) =>
    say(text, { label: "Undo", run: () => run(() => m.save(before)) });

  const approve = (d: WaitingDevice) =>
    leaf.open(
      <AskLeaf
        title={`Does ${curly(d.name)} show ${d.fingerprint}?`}
        text={`Open Settings and What Akatsuki remembers on ${curly(d.name)}. Only when both codes are the same is it your device. It can then read all of this.`}
        yes="The codes are the same"
        no="They are not"
        onYes={() => run(() => m.approve(d), `${curly(d.name)} can read it now.`)}
      />,
      { label: "Compare the codes" },
    );

  if (m.status === "waiting")
    return (
      <Section title="What Akatsuki remembers" lead="This phone cannot read it yet.">
        <Type ink="soft">
          It is encrypted, and your other devices have the key. Open this page on one of them and approve this
          phone when it shows the same code.
        </Type>
        <Type as="page" selectable style={{ paddingVertical: 20 }}>
          {m.fingerprint ?? ""}
        </Type>
        <Field
          label="Or write your recovery code"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          placeholder="XXXXX-XXXXX"
        />
        <Button
          title="Open it with the code"
          style={{ marginTop: 14 }}
          disabled={busy || !code.trim()}
          onPress={() =>
            run(() => m.joinWithCode(code).then(() => setCode("")), "This phone can read it now.")
          }
        />
        <Word
          ink="faint"
          style={{ alignSelf: "flex-start", marginTop: 20 }}
          onPress={() =>
            leaf.open(
              <AskLeaf
                title="Start again on this phone?"
                text="What your other devices remember is deleted, and each of them has to be approved again."
                yes="Start again"
                onYes={() => run(m.startOver, "It starts with nothing.")}
              />,
              { label: "Start again" },
            )
          }
        >
          Start again without it
        </Word>
      </Section>
    );
  if (m.status === "loading") return <Section title="What Akatsuki remembers">{null}</Section>;

  const empty = !memory.about && !memory.voice && memory.people.length + memory.facts.length === 0;
  const about = () =>
    write({
      title: "Who you are",
      text: memory.about,
      max: MEMORY_FIELD_MAX.about,
      lines: 6,
      hint: "What you do, what you work on, the languages you write in.",
      save: (text) => m.save(editMemory(memory, { about: text })),
    });
  const voice = () =>
    write({
      title: "How you write",
      text: memory.voice,
      max: MEMORY_FIELD_MAX.voice,
      lines: 6,
      hint: "How you greet, how you end, how long, how formal.",
      save: (text) => m.save(editMemory(memory, { voice: text })),
    });
  return (
    <Section
      title="What Akatsuki remembers"
      lead={
        ai.offer || ai.needsProvider
          ? "It learns nothing while it does not read your mail."
          : "It learns from the letters you send. Tap anything to correct it."
      }
    >
      {empty ? (
        <Type as="past" ink="soft" style={{ paddingBottom: 26 }}>
          {"Nothing yet. "}
          {ai.offer || ai.needsProvider ? (
            <Inline onPress={() => goTo("ai")}>Let it read your mail</Inline>
          ) : (
            <Inline onPress={about}>Tell it who you are</Inline>
          )}
          .
        </Type>
      ) : null}
      <Line
        title={name || "Your name"}
        note={name ? "What you sign with" : "Not known. Letters are signed without it."}
        onPress={() =>
          write({
            title: "What you sign with",
            text: name,
            max: 200,
            hint: "Your name",
            save: (text) => updateProfile({ name: senderName(text) }),
          })
        }
      />
      <Prose title="Who you are" text={curly(memory.about)} onPress={about} />
      <Prose title="How you write" text={curly(memory.voice)} onPress={voice} />
      {memory.people.length > 0 ? <Head>People</Head> : null}
      {memory.people.map((x) => (
        <Line
          key={x.email}
          title={known(x.email)}
          note={curly(x.note)}
          onPress={() =>
            write({
              title: known(x.email),
              text: x.note,
              max: MEMORY_FIELD_MAX.note,
              lines: 3,
              hint: "What should Akatsuki know?",
              save: (text) =>
                m.save(
                  text.trim()
                    ? {
                        ...memory,
                        people: memory.people.map((y) => (y.email === x.email ? { ...y, note: text } : y)),
                      }
                    : removePerson(memory, x.email),
                ),
              forget: () =>
                run(() => m.save(removePerson(memory, x.email)).then(() => back(memory, "Forgotten."))),
            })
          }
        />
      ))}
      {memory.facts.length > 0 ? <Head>Other things</Head> : null}
      {memory.facts.map((f) => (
        <Line
          key={f}
          title={curly(f)}
          onPress={() =>
            write({
              title: "Something it remembers",
              text: f,
              max: MEMORY_FIELD_MAX.fact,
              lines: 3,
              hint: "What should Akatsuki know?",
              save: (text) =>
                m.save(
                  text.trim()
                    ? { ...memory, facts: memory.facts.map((y) => (y === f ? text : y)) }
                    : removeFact(memory, f),
                ),
              forget: () => run(() => m.save(removeFact(memory, f)).then(() => back(memory, "Forgotten."))),
            })
          }
        />
      ))}
      <View style={{ alignItems: "flex-start", paddingTop: 22 }}>
        <Word
          onPress={() =>
            write({
              title: "Something to remember",
              text: "",
              max: MEMORY_FIELD_MAX.fact,
              lines: 3,
              hint: "I never take calls on a Friday.",
              save: (text) => m.save({ ...memory, facts: [...memory.facts, text] }),
            })
          }
        >
          Tell it something
        </Word>
        {ai.offer || ai.needsProvider ? null : (
          <Word
            ink="soft"
            disabled={m.learning}
            onPress={() =>
              void m.learnNow().then((problem) => say(problem ?? "It has read your newest letters."))
            }
          >
            {m.learning ? "Reading your newest letters" : "Read my newest letters now"}
          </Word>
        )}
      </View>
      {memory.learnedAt ? (
        <Aside>{`It last learned on ${dayAndMonth(memory.learnedAt, page.now, mail.timeZone)}.`}</Aside>
      ) : null}

      {m.status === "ready" ? (
        <>
          <Head>Who can read this</Head>
          <Type ink="soft">{vaultStatusText(m.status)}</Type>
          {m.waiting.map((d) => (
            <Line
              key={d.deviceId}
              title={`${curly(d.name)} asks to read it`}
              note={`It shows ${d.fingerprint}`}
              onPress={() => approve(d)}
            />
          ))}
          {shown ? (
            <>
              <Type selectable accessibilityLabel={`Recovery code ${shown}`} style={{ paddingTop: 14 }}>
                {shown}
              </Type>
              <Aside>
                Write it down. It opens this on a new device when no other is at hand. Akatsuki never sees it.
              </Aside>
            </>
          ) : (
            <Word ink="soft" style={{ alignSelf: "flex-start" }} onPress={() => setShown(m.recoveryCode())}>
              Show the recovery code
            </Word>
          )}
        </>
      ) : null}
      {empty ? null : (
        <Word
          ink="faint"
          style={{ alignSelf: "flex-start", marginTop: 18 }}
          onPress={() =>
            leaf.open(
              <AskLeaf
                title="Forget everything?"
                text="All of this is deleted on every device. While Akatsuki reads your mail, it starts learning again."
                yes="Forget everything"
                no="Keep it"
                onYes={() => run(m.forget, "It remembers nothing.")}
              />,
              { label: "Forget everything" },
            )
          }
        >
          Forget everything
        </Word>
      )}
    </Section>
  );
}

function Prose({ title, text, onPress }: { title: string; text: string; onPress: () => void }) {
  if (!text) return <Line title={title} ink="soft" note="Not known yet" onPress={onPress} />;
  return (
    <View>
      <Head>{title}</Head>
      <Type as="past" ink="soft" accessibilityRole="button" accessibilityHint="Changes it" onPress={onPress}>
        {text}
      </Type>
    </View>
  );
}

function WriteLeaf({
  title,
  text,
  max,
  lines,
  hint,
  save,
  forget,
}: {
  title: string;
  text: string;
  max: number;
  lines?: number;
  hint: string;
  save: (text: string) => Promise<unknown>;
  forget?: () => void;
}) {
  const leaf = useLeaf();
  const [value, setValue] = useState(text);
  const [busy, setBusy] = useState(false);
  const done = () => {
    setBusy(true);
    void save(value.trim())
      .then(leaf.close)
      .catch((e) => {
        setBusy(false);
        fail(e);
      });
  };
  return (
    <LeafBody
      title={title}
      footer={<Button title="Save" disabled={busy || value.trim() === text.trim()} onPress={done} />}
    >
      <Field
        label={title}
        bare
        autoFocus={!text}
        autoCapitalize={lines ? "sentences" : "words"}
        autoCorrect={!!lines}
        {...(lines ? { lines } : { returnKeyType: "done" as const, onSubmitEditing: done })}
        value={value}
        maxLength={max}
        onChangeText={setValue}
        placeholder={hint}
      />
      {forget ? (
        <LeafLine
          title="Forget this"
          ink="faint"
          onPress={() => {
            leaf.close();
            forget();
          }}
        />
      ) : null}
    </LeafBody>
  );
}
