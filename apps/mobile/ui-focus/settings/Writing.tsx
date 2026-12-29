// Whether Akatsuki writes, when it reads, and who does the work. Before the permission this page is the permission.
import type { AiSettings } from "@akatsuki/ai";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { getDeviceId } from "../../src/lib/device";
import { newClientId } from "../../src/lib/ids";
import { secureGet } from "../../src/lib/secure";
import {
  CONSENT_VERSION,
  consentOutdated,
  defaultProfile,
  egressView,
  keyStatus,
  keyStorageName,
  PROVIDER_CHOICES,
  providerChoice,
} from "../../src/vm/aiSettings";
import { GoButton, TextAction } from "../kit/Button";
import { ConsentWords } from "../kit/ConsentWords";
import { ChoiceSheet, Group, Page, Question, Thing } from "../kit/Page";
import { useWriting } from "../state/consent";
import { tell } from "../state/prefs";
import { useShown } from "../state/show";
import { SPACE } from "../theme";

type When = "ahead" | "asked" | "never";
const provider = (params: { id?: string; kind?: string }) =>
  router.push({ pathname: "/settings/[page]", params: { page: "provider", ...params } });

/** What stands under a provider: where its mail goes, or that its key is missing here. */
function useKeyLines(settings: AiSettings): Record<string, { line: string; alert?: boolean }> {
  const [lines, setLines] = useState<Record<string, { line: string; alert?: boolean }>>({});
  useEffect(() => {
    let live = true;
    (async () => {
      const deviceId = await getDeviceId();
      const all = await Promise.all(
        settings.profiles.map(async (p) => {
          const key = await secureGet(keyStorageName(p.profileId)).catch(() => null);
          const status = keyStatus(p, deviceId, !!key);
          return [
            p.profileId,
            status === "missing"
              ? { line: "Its key is missing on this iPhone.", alert: true }
              : status === "on_other_devices"
                ? { line: "Its key is on another device, not on this one.", alert: true }
                : { line: `${egressView(p).text}.` },
          ] as const;
        }),
      );
      if (live) setLines(Object.fromEntries(all));
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [settings.profiles]);
  return lines;
}

export function WritingScreen() {
  const { ai, on, managed, provided, turnOn, turnOff } = useWriting();
  const save = useMutation(api.ai.saveSettings);
  const [open, setOpen] = useState<null | "when" | "sort" | "who" | "add">(null);
  const [busy, setBusy] = useState(false);
  const s = ai.settings;
  const lines = useKeyLines(s);
  useShown("when", on, () => setOpen("when"));
  useShown("add", on, () => setOpen("add"));
  if (ai.quickStatus("thread_brief") === "loading") return <Page title="Akatsuki" />;

  const { consent, profiles } = s;
  const outdated = consentOutdated(consent);
  // With a key of their own to choose from, the questions below lead there.
  const chooses = consent.grantedAt !== undefined && !provided;
  if ((!on && !chooses) || outdated)
    return (
      <Page
        testID="writing"
        title={outdated ? "Something new to agree to" : "You write every answer"}
        lead={
          outdated
            ? "Akatsuki now reads ahead and remembers how you write. Until you agree, it only writes when you ask."
            : "Akatsuki is off and reads nothing. This is what happens if you let it write first drafts:"
        }
        foot={
          <>
            {outdated ? <TextAction label="Turn it off" onPress={() => void tell(turnOff())} /> : <View />}
            <GoButton
              testID="turn-on"
              label={outdated ? "I agree" : "Write for me"}
              held={busy}
              onPress={() => {
                if (busy) return;
                setBusy(true);
                void tell(turnOn(), "Akatsuki writes your first drafts").finally(() => setBusy(false));
              }}
            />
          </>
        }
      >
        <View style={{ paddingHorizontal: SPACE.edge }}>
          <ConsentWords managed={managed} />
        </View>
      </Page>
    );

  const when: When = consent.proactive !== false ? "ahead" : "asked";
  const current = defaultProfile(s);
  const mine = profiles.some((p) => p.kind === "akatsuki");
  const others = s.routes.filter((r) => r.feature !== "default" && r.enabled).length;
  const setWhen = (to: When) => {
    if (to === "never") return void tell(turnOff(), "Akatsuki is off");
    void tell(save({ consent: { ...consent, version: CONSENT_VERSION, proactive: to === "ahead" } }));
  };
  const useProfile = (id: string) => {
    const rest = s.routes.filter((r) => r.feature !== "default");
    if (id !== "managed")
      return void tell(
        save({ routes: [{ feature: "default" as const, profileId: id, enabled: true }, ...rest] }),
      );
    const profileId = newClientId();
    void tell(
      save({
        profiles: [
          ...profiles,
          { profileId, label: "Akatsuki AI", kind: "akatsuki", models: {}, keyOnDevices: [] },
        ],
        routes: [{ feature: "default" as const, profileId, enabled: true }, ...rest],
      }),
    );
  };
  return (
    <Page
      testID="writing"
      title={on ? "Akatsuki writes first" : "Nobody writes yet"}
      lead={
        on
          ? undefined
          : "Akatsuki may write for you, but nothing does the work yet. Add your own key or computer."
      }
    >
      <Group>
        <Question
          testID="ai-when"
          q="When does it write a first draft?"
          answer={when === "ahead" ? "Before I look" : "When I ask"}
          note={
            when === "ahead"
              ? "It reads the conversations that need an answer, and the ones you open. Newsletters and other automatic mail are left out."
              : "You start with a blank message. It reads a conversation when you press Write it for me."
          }
          onPress={() => setOpen("when")}
        />
        <Question
          q="Does it sort new mail?"
          answer={consent.autoTriage ? "Yes" : "No"}
          note="It finds out who waits for an answer. For this it sees the sender, the subject and the preview."
          onPress={() => setOpen("sort")}
        />
        <Question
          testID="ai-who"
          q="Who does the writing?"
          answer={current?.label ?? "Nobody yet"}
          note={current ? `${egressView(current).text}.` : "Choose one, or add your own below."}
          onPress={() => setOpen("who")}
        />
      </Group>
      {profiles.some((p) => p.kind !== "akatsuki") ? (
        <Group title="Your own">
          {profiles
            .filter((p) => p.kind !== "akatsuki")
            .map((p) => (
              <Thing
                key={p.profileId}
                title={p.label}
                {...(lines[p.profileId] ?? { line: " " })}
                onPress={() => provider({ id: p.profileId })}
              />
            ))}
        </Group>
      ) : null}
      <Group>
        {profiles.length < 10 ? (
          <Question
            testID="ai-add"
            q="Use your own key or your own computer"
            leads
            onPress={() => setOpen("add")}
          />
        ) : null}
        {profiles.length > 1 ? (
          <Question
            q="Who does what"
            answer={others > 0 ? `${others} elsewhere` : "One does it all"}
            leads
            onPress={() => router.push({ pathname: "/settings/[page]", params: { page: "tasks" } })}
          />
        ) : null}
        <Question
          q="What Akatsuki knows about you"
          leads
          onPress={() => router.push({ pathname: "/settings/[page]", params: { page: "memory" } })}
        />
      </Group>

      <ChoiceSheet<When>
        open={open === "when"}
        onClose={() => setOpen(null)}
        title="When does it write a first draft?"
        value={when}
        options={[
          { id: "ahead", label: "Before I look", text: "The answer is there when you open the message." },
          { id: "asked", label: "When I ask", text: "Start with a blank message, every time." },
          {
            id: "never",
            label: "Never",
            text: "Turns Akatsuki off. Nothing is read, nothing is sent anywhere.",
          },
        ]}
        onPick={setWhen}
      />
      <ChoiceSheet
        open={open === "sort"}
        onClose={() => setOpen(null)}
        title="Does it sort new mail?"
        value={consent.autoTriage ? "yes" : "no"}
        options={[
          { id: "yes", label: "Yes" },
          {
            id: "no",
            label: "No",
            text: "People you know still come first; the rest is only sorted by who wrote.",
          },
        ]}
        onPick={(v) => void tell(save({ consent: { ...consent, autoTriage: v === "yes" } }))}
      />
      <ChoiceSheet
        open={open === "who"}
        onClose={() => setOpen(null)}
        title="Who does the writing?"
        value={current?.profileId ?? null}
        options={[
          ...profiles.map((p) => ({ id: p.profileId, label: p.label, text: `${egressView(p).text}.` })),
          ...(ai.managedAi && !mine
            ? [{ id: "managed", label: "Akatsuki AI", text: `${egressView({ kind: "akatsuki" }).text}.` }]
            : []),
        ]}
        note={
          profiles.length === 0 && !ai.managedAi ? "Add a key or a computer of your own first." : undefined
        }
        onPick={useProfile}
      />
      <ChoiceSheet
        open={open === "add"}
        onClose={() => setOpen(null)}
        title="Your own key or computer"
        value={null}
        options={PROVIDER_CHOICES.filter((k) => k.kind !== "akatsuki").map((k) => ({
          id: k.kind,
          label: providerChoice(k.kind).title,
          text: k.needsKey ? undefined : k.description,
        }))}
        onPick={(kind) => setTimeout(() => provider({ kind }), 200)}
      />
    </Page>
  );
}
