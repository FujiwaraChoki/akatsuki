// Memory (ARCHITECTURE §12.8): what Akatsuki remembers about the user, to read, correct and delete. It is built
// from the user's own sent mail and stored end-to-end encrypted; this screen is also where a device gets the key:
// approved from a device that has it (the user compares a short code), or with the recovery code.
import { EMPTY_MEMORY } from "@akatsuki/ai";
import { senderName } from "@akatsuki/ai/sender";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { Header } from "../../../src/components/Header";
import { Button, Field, Row, Screen, Section, Spinner, Txt } from "../../../src/components/ui";
import { errorText } from "../../../src/lib/errors";
import { useMemory, type WaitingDevice } from "../../../src/lib/memory";
import { useShortcuts } from "../../../src/state/keyboard";
import { useMail } from "../../../src/state/mail";
import { showToast } from "../../../src/state/toasts";
import { useTheme } from "../../../src/theme/ThemeProvider";
import {
  editMemory,
  MEMORY_FIELD_MAX,
  removeFact,
  removePerson,
  vaultStatusText,
} from "../../../src/vm/assistant";

const fail = (id: string) => (err: unknown) => showToast({ id, text: errorText(err), tone: "error" });

export default function MemoryScreen() {
  const t = useTheme();
  const m = useMemory();
  const savedName = senderName(useMail().me?.name);
  const updateProfile = useMutation(api.me.updateProfile);
  const [name, setName] = useState<string>();
  const [about, setAbout] = useState("");
  const [voice, setVoice] = useState("");
  const [code, setCode] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useShortcuts("list", { "nav.back": () => router.back() });

  // The fields follow the stored memory (a learn run or another device may change it) until the user types.
  const storedAbout = m.memory?.about ?? "";
  const storedVoice = m.memory?.voice ?? "";
  useEffect(() => setAbout(storedAbout), [storedAbout]);
  useEffect(() => setVoice(storedVoice), [storedVoice]);
  const dirty = about !== storedAbout || voice !== storedVoice;

  const run = (id: string, work: () => Promise<unknown>) => {
    setBusy(id);
    work()
      .catch(fail(`memory-${id}`))
      .finally(() => setBusy(null));
  };
  const current = () => m.memory ?? EMPTY_MEMORY;

  const approve = (d: WaitingDevice) =>
    Alert.alert(
      `Approve ${d.name}?`,
      `Check that ${d.name} shows this code under Settings, AI, Memory:\n\n${d.fingerprint}\n\nApprove only if the codes match. That device will then be able to read your memory.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "The codes match", onPress: () => run("approve", () => m.approve(d)) },
      ],
    );

  const forget = () =>
    Alert.alert(
      "Forget everything?",
      "Akatsuki deletes what it remembers about you on every device. It starts learning again from your sent mail while AI is on.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Forget everything", style: "destructive", onPress: () => run("forget", m.forget) },
      ],
    );

  const startOver = () =>
    Alert.alert(
      "Start over on this device?",
      "This makes a new key here. The memory your other devices hold is deleted and they will need approving again.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Start over", style: "destructive", onPress: () => run("reset", m.startOver) },
      ],
    );

  return (
    <Screen>
      <Header title="Memory" onBack={() => router.back()} />
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: t.space[8] }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ paddingHorizontal: t.space[2], gap: t.space[1] }}>
          <Txt variant="body" tone="secondary">
            Akatsuki learns how you write and who you write to from your sent mail, so summaries and drafts
            sound like you.
          </Txt>
          <Txt variant="meta" tone="muted" accessibilityLiveRegion="polite">
            {vaultStatusText(m.status)}
          </Txt>
        </View>

        <View style={{ paddingHorizontal: t.space[2], marginTop: t.space[3], gap: t.space[1] }}>
          <Field
            label="Your name"
            autoComplete="name"
            maxLength={200}
            value={name ?? savedName}
            onChangeText={setName}
            placeholder="The name you sign emails with"
          />
          <Txt variant="meta" tone="secondary">
            Your name is saved to your account profile.
          </Txt>
          {senderName(name) && senderName(name) !== savedName ? (
            <Button
              title="Save name"
              variant="primary"
              busy={busy === "name"}
              onPress={() =>
                run("name", async () => {
                  await updateProfile({ name: senderName(name) });
                  setName(undefined);
                })
              }
            />
          ) : null}
        </View>

        {m.status === "loading" ? (
          <View style={{ padding: t.space[4], alignItems: "center" }}>
            <Spinner />
          </View>
        ) : null}

        {m.status === "waiting" ? (
          <>
            <Section
              title="This device"
              footer="On a device that already shows your memory, open Settings, AI, Memory and approve this one. Check that it shows the same code."
            >
              <Row title={m.fingerprint ?? ""} detail="This device's code" />
            </Section>
            <View style={{ padding: t.space[2], gap: t.space[1] }}>
              <Field
                label="Or enter your recovery code"
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder="XXXXX-XXXXX-…"
                accessibilityLabel="Recovery code"
              />
              <Button
                title="Use recovery code"
                variant="primary"
                disabled={!code.trim()}
                busy={busy === "join"}
                onPress={() => run("join", () => m.joinWithCode(code).then(() => setCode("")))}
              />
              <Button
                title="Start over on this device"
                variant="ghost"
                busy={busy === "reset"}
                onPress={startOver}
              />
            </View>
          </>
        ) : null}

        {m.status === "ready" || m.status === "none" ? (
          <>
            <View style={{ paddingHorizontal: t.space[2], marginTop: t.space[3], gap: t.space[2] }}>
              <Field
                label="About you"
                value={about}
                onChangeText={setAbout}
                multiline
                maxLength={MEMORY_FIELD_MAX.about}
                placeholder="Your role, what you work on, the languages you write in."
                style={{ minHeight: 96, textAlignVertical: "top" }}
              />
              <Field
                label="How you write"
                value={voice}
                onChangeText={setVoice}
                multiline
                maxLength={MEMORY_FIELD_MAX.voice}
                placeholder="Greetings, sign-offs, length, tone."
                style={{ minHeight: 96, textAlignVertical: "top" }}
              />
              {dirty ? (
                <Button
                  title="Save"
                  variant="primary"
                  busy={busy === "save"}
                  onPress={() => run("save", () => m.save(editMemory(current(), { about, voice })))}
                />
              ) : null}
            </View>

            <Section
              title="People"
              footer={m.memory?.people.length ? "Tap a person to remove the note." : null}
            >
              {(m.memory?.people ?? []).length === 0 ? <Row title="No one yet" /> : null}
              {(m.memory?.people ?? []).map((p) => (
                <Row
                  key={p.email}
                  title={p.email}
                  detail={p.note}
                  accessibilityHint="Removes this note"
                  onPress={() =>
                    Alert.alert(`Forget ${p.email}?`, p.note, [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Remove",
                        style: "destructive",
                        onPress: () => run("save", () => m.save(removePerson(current(), p.email))),
                      },
                    ])
                  }
                />
              ))}
            </Section>

            <Section
              title="Things to remember"
              footer={m.memory?.facts.length ? "Tap one to remove it." : null}
            >
              {(m.memory?.facts ?? []).length === 0 ? <Row title="Nothing yet" /> : null}
              {(m.memory?.facts ?? []).map((f) => (
                <Row
                  key={f}
                  title={f}
                  accessibilityHint="Removes this"
                  onPress={() =>
                    Alert.alert("Forget this?", f, [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Remove",
                        style: "destructive",
                        onPress: () => run("save", () => m.save(removeFact(current(), f))),
                      },
                    ])
                  }
                />
              ))}
            </Section>

            <View style={{ padding: t.space[2], gap: t.space[1], marginTop: t.space[1] }}>
              <Button
                title="Update now"
                busy={m.learning}
                onPress={() =>
                  void m.learnNow().then((problem) =>
                    showToast({
                      id: "memory-learn",
                      text: problem ?? "Memory updated from your sent mail.",
                    }),
                  )
                }
              />
              {m.memory?.learnedAt ? (
                <Txt variant="meta" tone="muted">
                  Last updated {new Date(m.memory.learnedAt).toLocaleDateString()}.
                </Txt>
              ) : null}
            </View>
          </>
        ) : null}

        {m.status === "ready" ? (
          <>
            {m.waiting.length > 0 ? (
              <Section
                title="Waiting for approval"
                footer="Approve a device only when it shows the same code. It will then be able to read your memory."
              >
                {m.waiting.map((d) => (
                  <Row
                    key={d.deviceId}
                    title={d.name}
                    detail={`Code ${d.fingerprint}`}
                    onPress={() => approve(d)}
                    accessibilityHint="Approve this device after comparing its code"
                  />
                ))}
              </Section>
            ) : null}
            <Section
              title="Recovery code"
              footer="Write it down and keep it somewhere safe. It opens your memory on a new device when no other device is at hand. Akatsuki never sees it."
            >
              {shown ? (
                <View style={{ padding: t.space[2] }}>
                  <Txt variant="code" selectable accessibilityLabel={`Recovery code ${shown}`}>
                    {shown}
                  </Txt>
                </View>
              ) : (
                <Row title="Show recovery code" onPress={() => setShown(m.recoveryCode())} />
              )}
            </Section>
          </>
        ) : null}

        {m.status === "ready" || m.status === "waiting" ? (
          <View style={{ padding: t.space[2], marginTop: t.space[2] }}>
            <Button
              title="Forget everything"
              variant="destructive"
              busy={busy === "forget"}
              onPress={forget}
            />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
