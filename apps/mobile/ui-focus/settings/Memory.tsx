// What Akatsuki learned about you: read it, change it, take single lines out, or have all of it forgotten. It is
// encrypted on the devices; a new one gets the key from one that has it, or from the recovery code.
import { EMPTY_MEMORY, type Memory } from "@akatsuki/ai";
import { api } from "@akatsuki/convex";
import { nameOf } from "@akatsuki/pilot";
import { useQuery } from "convex/react";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useAiEnv } from "../../src/lib/ai";
import { errorText } from "../../src/lib/errors";
import { useMemory } from "../../src/lib/memory";
import { editMemory, MEMORY_FIELD_MAX, removeFact, removePerson } from "../../src/vm/assistant";
import { GoButton, TextAction } from "../kit/Button";
import { ask } from "../kit/confirm";
import { Area, Field, FormPage, Group, Page, Question } from "../kit/Page";
import { Txt } from "../kit/Txt";
import { complain, say } from "../state/actions";
import { tell } from "../state/prefs";
import { useShow } from "../state/show";
import { SPACE } from "../theme";

const LEAD =
  "Learned from the mail you send, and used only to write for you. It is encrypted on your devices, so our servers cannot read it.";
const FEW = 5;
const edit = (what: "about" | "voice" | "fact") =>
  router.push({ pathname: "/settings/[page]", params: { page: "know", what } });

export function MemoryScreen() {
  const mem = useMemory();
  const ai = useAiEnv();
  const show = useShow();
  const [all, setAll] = useState({ people: false, facts: false });
  const [code, setCode] = useState(show === "code");
  const now = mem.memory ?? EMPTY_MEMORY;
  const emails = now.people.map((p) => p.email).slice(0, 12);
  const known = useQuery(api.vault.correspondents, emails.length > 0 ? { emails } : "skip") ?? [];
  const called = (email: string) =>
    nameOf({ email, name: known.find((k) => k.email.toLowerCase() === email.toLowerCase())?.name });

  if (mem.status === "loading") return <Page title="What Akatsuki knows about you" lead={LEAD} />;
  if (mem.status === "waiting") return <Waiting />;

  const forget = (next: Memory, what: string) =>
    void tell(mem.save(next)).then((ok) => ok && say(`Forgot ${what}`, () => void tell(mem.save(now))));
  const learn = () =>
    void mem
      .learnNow()
      .then((problem) => say(problem ?? "Read your newest sent mail"))
      .catch((e) => complain("learn", errorText(e)));
  const forgetAll = () =>
    ask(
      {
        title: "Forget everything?",
        text: "On every device, and it cannot be brought back. Akatsuki learns again from the mail you send next, unless you turn it off.",
        go: "Forget everything",
      },
      () => void tell(mem.forget(), "Akatsuki forgot everything about you"),
    );
  const off = ai.quickStatus("learn") !== "ready";
  const empty = !(now.about || now.voice || now.people.length || now.facts.length);
  const recovery = mem.status === "ready" ? mem.recoveryCode() : null;
  return (
    <Page testID="memory" title="What Akatsuki knows about you" lead={LEAD}>
      {mem.waiting.map((d) => (
        <Group key={d.deviceId}>
          <View style={{ paddingHorizontal: SPACE.edge }}>
            <Txt size="body">{`${d.name} asks to know this too. Let it in only if it shows this code:`}</Txt>
            <Txt size="ask" medium selectable style={{ marginTop: 8 }}>
              {d.fingerprint}
            </Txt>
            <TextAction
              label="Let it in"
              tone="ink"
              underline
              onPress={() => void tell(mem.approve(d), `${d.name} is let in`)}
              style={{ alignSelf: "flex-start" }}
            />
          </View>
        </Group>
      ))}
      <Said title="About you" text={now.about} onEdit={() => edit("about")} />
      <Said title="How you write" text={now.voice} onEdit={() => edit("voice")} />
      <Lines
        title="The people you write to"
        lines={now.people.map((p) => ({ key: p.email, who: called(p.email), text: p.note }))}
        all={all.people}
        onAll={() => setAll({ ...all, people: true })}
        onForget={(email) => forget(removePerson(now, email), called(email))}
      />
      <Lines
        title="Good to know"
        lines={now.facts.map((f) => ({ key: f, text: f }))}
        all={all.facts}
        onAll={() => setAll({ ...all, facts: true })}
        onForget={(f) => forget(removeFact(now, f), "this")}
        onAdd={() => edit("fact")}
      />
      <Group>
        <Question
          q={mem.learning ? "Reading your sent mail" : "Learn from recent mail"}
          note={off ? "Akatsuki is off, so it learns nothing new." : undefined}
          onPress={off || mem.learning ? undefined : learn}
        />
        {recovery ? (
          <Question
            testID="recovery"
            q="Recovery code"
            note={
              code
                ? "It opens this page on a new device when no other is at hand. We do not have it. Keep it where you keep your passwords."
                : undefined
            }
            answer={code ? undefined : "Show it"}
            onPress={() => setCode(!code)}
          />
        ) : null}
        {code && recovery ? (
          <View style={{ paddingHorizontal: SPACE.edge }}>
            <Txt size="body" medium selectable>
              {recovery}
            </Txt>
            <TextAction
              label="Copy"
              tone="ink"
              underline
              onPress={() => void tell(Clipboard.setStringAsync(recovery), "Copied the recovery code")}
              style={{ alignSelf: "flex-start" }}
            />
          </View>
        ) : null}
        {empty ? null : <Question q="Forget everything" tone="alert" onPress={forgetAll} />}
      </Group>
    </Page>
  );
}

function Head({
  title,
  action,
  spoken,
  onPress,
}: {
  title: string;
  action?: string;
  spoken?: string;
  onPress?: () => void;
}) {
  return (
    <View
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}
    >
      <Txt medium tone="soft" accessibilityRole="header">
        {title}
      </Txt>
      {action && onPress ? <TextAction label={action} spoken={spoken} tone="ink" onPress={onPress} /> : null}
    </View>
  );
}

function Said({ title, text, onEdit }: { title: string; text: string; onEdit: () => void }) {
  return (
    <View style={{ paddingHorizontal: SPACE.edge, marginBottom: 28 }}>
      <Head
        title={title}
        action={text ? "Edit" : "Write it"}
        spoken={`${text ? "Edit" : "Write"}: ${title}`}
        onPress={onEdit}
      />
      <Txt size="body" tone={text ? "ink" : "faint"}>
        {text || "Nothing yet."}
      </Txt>
    </View>
  );
}

function Lines({
  title,
  lines,
  all,
  onAll,
  onForget,
  onAdd,
}: {
  title: string;
  lines: readonly { key: string; who?: string; text: string }[];
  all: boolean;
  onAll: () => void;
  onForget: (key: string) => void;
  onAdd?: () => void;
}) {
  const shown = all ? lines : lines.slice(0, FEW);
  if (lines.length === 0 && !onAdd) return null;
  return (
    <View style={{ paddingHorizontal: SPACE.edge, marginBottom: 28 }}>
      <Head title={title} action={onAdd && "Add"} spoken="Tell Akatsuki something" onPress={onAdd} />
      {lines.length === 0 ? (
        <Txt size="body" tone="faint">
          Nothing yet.
        </Txt>
      ) : null}
      {shown.map((l) => (
        <View
          key={l.key}
          style={{ flexDirection: "row", alignItems: "flex-start", gap: 16, paddingVertical: 4 }}
        >
          <View style={{ flex: 1, paddingVertical: 8 }}>
            {l.who ? <Txt size="body">{l.who}</Txt> : null}
            <Txt
              size={l.who ? "label" : "body"}
              tone={l.who ? "soft" : "ink"}
              style={{ marginTop: l.who ? 2 : 0 }}
            >
              {l.text}
            </Txt>
          </View>
          <TextAction label="Forget" spoken={`Forget ${l.who ?? l.text}`} onPress={() => onForget(l.key)} />
        </View>
      ))}
      {lines.length > shown.length ? (
        <TextAction
          label={`Show all ${lines.length}`}
          tone="ink"
          onPress={onAll}
          style={{ alignSelf: "flex-start" }}
        />
      ) : null}
    </View>
  );
}

/** Another device has it and this one does not, yet. */
function Waiting() {
  const mem = useMemory();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const over = () =>
    ask(
      {
        title: "Start again?",
        text: "What your other devices know is deleted there too and cannot be brought back.",
        go: "Delete it and start again",
      },
      () => void tell(mem.startOver(), "Akatsuki starts from nothing"),
    );
  return (
    <Page
      title="Your other devices know you"
      lead="This one does not, yet. Open this page on one of them and let this iPhone in. It must show the same code:"
      foot={
        <>
          <TextAction label="Start again without it" onPress={over} />
          <GoButton
            label="Use it"
            held={!code.trim() || busy}
            onPress={() => {
              if (busy || !code.trim()) return;
              setBusy(true);
              void tell(mem.joinWithCode(code)).finally(() => setBusy(false));
            }}
          />
        </>
      }
    >
      <Txt size="ask" medium selectable style={{ paddingHorizontal: SPACE.edge, marginBottom: 32 }}>
        {mem.fingerprint ?? ""}
      </Txt>
      <Txt size="body" tone="soft" style={{ paddingHorizontal: SPACE.edge }}>
        Or use the recovery code you kept.
      </Txt>
      <Field
        label="Code"
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        placeholder="XXXXX-XXXXX"
        last
      />
    </Page>
  );
}

const ASKS = {
  about: {
    title: "About you",
    hint: "What you do, who you work with, what is going on.",
    max: MEMORY_FIELD_MAX.about,
  },
  voice: {
    title: "How you write",
    hint: "How long, how formal, how you begin and how you sign off.",
    max: MEMORY_FIELD_MAX.voice,
  },
  fact: {
    title: "What should Akatsuki know?",
    hint: "One sentence, as you would tell a new colleague.",
    max: MEMORY_FIELD_MAX.fact,
  },
} as const;

export function KnowScreen() {
  const { what } = useLocalSearchParams<{ what?: string }>();
  const mem = useMemory();
  const field = what === "voice" || what === "fact" ? what : "about";
  const now = mem.memory ?? EMPTY_MEMORY;
  const was = field === "fact" ? "" : now[field];
  const [text, setText] = useState(was);
  const q = ASKS[field];
  return (
    <FormPage
      title={q.title}
      save={field === "fact" ? "Remember it" : "Save"}
      dirty={text.trim() !== was}
      onSave={async () => {
        if (field !== "fact") return void (await mem.save(editMemory(now, { [field]: text.trim() })));
        const fact = text.replace(/\s+/g, " ").trim();
        if (!fact) return "Write one sentence.";
        if (now.facts.length >= MEMORY_FIELD_MAX.facts)
          return `It holds ${MEMORY_FIELD_MAX.facts} of these. Forget one first.`;
        await mem.save({ ...now, facts: [...now.facts.filter((f) => f !== fact), fact] });
        return null;
      }}
    >
      <Area
        label={q.hint}
        testID="know"
        autoFocus
        autoCorrect
        rows={field === "fact" ? 2 : 7}
        maxLength={q.max}
        value={text}
        onChangeText={setText}
        placeholder={field === "fact" ? "I never take calls on Fridays." : undefined}
      />
    </FormPage>
  );
}
