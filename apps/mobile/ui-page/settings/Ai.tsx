// Whether Akatsuki reads the mail, and who does the reading: Akatsuki's own service, a provider with one's own key, or
// a model on the network. What leaves the phone, and where to, stands on the page and not behind a link.
import type { AiFeature, AiProfile } from "@akatsuki/ai";
import { api } from "@akatsuki/convex";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { testConnection } from "../../src/lib/aiTest";
import { getDeviceId } from "../../src/lib/device";
import { newUuidV4 } from "../../src/lib/ids";
import { SECURE_STORE_NAME, secureDelete, secureGet, secureSet } from "../../src/lib/secure";
import { recordAiKey } from "../../src/lib/session";
import { useMail } from "../../src/state/mail";
import {
  canTranscribe,
  consentAfterToggle,
  consentOutdated,
  consentText,
  defaultModel,
  defaultProfile,
  draftFromProfile,
  draftProblems,
  egressView,
  featureRoute,
  keyStatus,
  keyStorageName,
  modelRequired,
  newDraft,
  PROVIDER_CHOICES,
  type ProfileDraft,
  proactiveOn,
  profileFromDraft,
  providerChoice,
  removeProfile,
  routeChoices,
  setFeatureRoute,
  settingsOrEmpty,
  upsertProfile,
  withKeyOnDevice,
} from "../../src/vm/aiSettings";
import { useAiChoice } from "../logic/useAiChoice";
import { AskLeaf } from "../parts/AskLeaf";
import { Button } from "../parts/Button";
import { goBack } from "../parts/Chapter";
import { Field } from "../parts/Field";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { Type, Word } from "../parts/Type";
import { Aside, Change, fail, goTo, Head, Line, Para, Section, say, usePick } from "./parts";

/** What can be given to another reader, as things that are done. */
const WORK: readonly { feature: AiFeature; does: string }[] = [
  { feature: "brief", does: "Writes today’s page" },
  { feature: "thread_brief", does: "Prepares conversations" },
  { feature: "write", does: "Writes and changes letters" },
  { feature: "nl_search", does: "Understands searches" },
  { feature: "triage", does: "Sorts new mail" },
  { feature: "learn", does: "Learns how you write" },
  { feature: "dictation", does: "Listens when you speak" },
];

const KEY_WORDS = {
  not_needed: null,
  on_this_device: "The key is on this phone",
  on_other_devices: "The key is on another device, not on this phone",
  missing: "The key is missing",
} as const;

export function Ai() {
  const mail = useMail();
  const leaf = useLeaf();
  const pick = usePick();
  const choice = useAiChoice();
  const settings = settingsOrEmpty(useQuery(api.ai.getSettings, {}));
  const save = useMutation(api.ai.saveSettings);
  const [device, setDevice] = useState<string | null>(null);
  const [keys, setKeys] = useState<Readonly<Record<string, boolean>>>({});
  const { consent, profiles } = settings;
  const own = defaultProfile(settings);
  const on = consent.grantedAt !== undefined && !!own;
  const old = consentOutdated(consent);
  const managed = mail.me?.entitlement.managedAi === true;
  useEffect(() => {
    void getDeviceId().then(setDevice);
  }, []);
  useEffect(() => {
    let live = true;
    void Promise.all(
      profiles.map(
        async (x) =>
          [x.profileId, !!(await secureGet(keyStorageName(x.profileId)).catch(() => null))] as const,
      ),
    ).then((all) => live && setKeys(Object.fromEntries(all)));
    return () => {
      live = false;
    };
  }, [profiles]);

  const write = (next: Parameters<typeof save>[0]) => void save(next).catch(fail);
  const turn = (to: boolean) => {
    if (to) return void choice.turnOn();
    write({ consent: consentAfterToggle(consent, false, Date.now()) });
    say("Akatsuki reads nothing from now on.", { label: "Undo", run: () => write({ consent }) });
  };
  const add = () =>
    leaf.open(
      <LeafBody title="Who should read?">
        {PROVIDER_CHOICES.filter((x) => x.kind !== "akatsuki" || managed).map((x) => (
          <LeafLine
            key={x.kind}
            title={x.title}
            note={x.description}
            onPress={() => {
              leaf.close();
              goTo("provider", `new:${x.kind}`);
            }}
          />
        ))}
      </LeafBody>,
      { label: "Add a provider" },
    );
  const give = (feature: AiFeature, does: string) => {
    const now = featureRoute(settings, feature)?.profileId ?? null;
    pick<string | null>(
      `Who ${does.charAt(0).toLowerCase()}${does.slice(1)}?`,
      [
        { value: null, title: own ? `${own.label}, like the rest` : "Nobody" },
        ...routeChoices(settings, feature)
          .filter((x) => x.profileId !== own?.profileId || now === x.profileId)
          .map((x) => ({ value: x.profileId, title: x.label, note: `${egressView(x, feature).text}.` })),
      ],
      now,
      (v) => write({ routes: setFeatureRoute(settings, feature, v) }),
    );
  };

  if (!on)
    return (
      <Section title="Akatsuki does not read your mail">
        <Type as="past" ink="soft">
          Turned on, it writes your day as a page, has an answer ready in every conversation, and understands
          what you type on the line. It never sends anything by itself.
        </Type>
        {choice.needsProvider || (profiles.length === 0 && !managed) ? (
          <>
            <Type ink="soft" style={{ marginTop: 18 }}>
              This account has no reader of its own. Take one with your own key, or a model on your network.
            </Type>
            <Button title="Choose who should read" style={{ marginTop: 22 }} onPress={add} />
          </>
        ) : (
          <>
            <Type ink="soft" style={{ marginTop: 18 }}>
              {choice.terms}
            </Type>
            <Button title="Let it read my mail" style={{ marginTop: 22 }} onPress={() => turn(true)} />
            <Word ink="soft" style={{ alignSelf: "center", marginTop: 6 }} onPress={add}>
              Use my own key or model
            </Word>
          </>
        )}
        <Readers />
      </Section>
    );

  const readerOf = (feature: AiFeature) => {
    const route = featureRoute(settings, feature);
    return route ? profiles.find((x) => x.profileId === route.profileId) : own;
  };
  const listener = readerOf("dictation");
  const voice = listener ? egressView(listener, "dictation").text : null;
  const sorted = consent.autoTriage;
  const ahead = proactiveOn(consent);
  return (
    <Section title="Akatsuki reads for you">
      {old ? (
        <View style={{ paddingBottom: 26 }}>
          <Type ink="soft">
            Something is new: it can prepare a conversation when you open it, and remember how you write. It
            does neither until you agree.
          </Type>
          <Button title="Agree" style={{ marginTop: 14 }} onPress={() => turn(true)} />
        </View>
      ) : null}
      <Para first>
        {"The reading is done by "}
        <Change
          onPress={() =>
            pick(
              "Who does the reading?",
              [
                ...profiles.map((x) => ({
                  value: x.profileId,
                  title: x.label,
                  note: `${egressView(x).text}.`,
                })),
                { value: "", title: "Somebody else" },
              ],
              own.profileId,
              (v) => {
                if (!v) return add();
                write({
                  routes: [
                    { feature: "default", profileId: v, enabled: true },
                    ...settings.routes.filter((r) => r.feature !== "default"),
                  ],
                });
              },
            )
          }
        >
          {own.label}
        </Change>
        {". It prepares a conversation "}
        <Change
          onPress={() =>
            pick(
              "Prepare conversations",
              [
                {
                  value: true,
                  title: "When I open one",
                  note: "What it is about, what is asked of you, and the answer. Newsletters are left out.",
                },
                { value: false, title: "Only when I ask" },
              ],
              ahead,
              (v) => write({ consent: { ...consent, proactive: v } }),
            )
          }
        >
          {ahead ? "when you open it" : "only when you ask"}
        </Change>
        {", and new mail is "}
        <Change
          onPress={() =>
            pick(
              "New mail",
              [
                {
                  value: true,
                  title: "Is sorted as it arrives",
                  note: "For this only the sender, the subject and the first words are sent.",
                },
                { value: false, title: "Is not sorted" },
              ],
              sorted,
              (v) => write({ consent: { ...consent, autoTriage: v } }),
            )
          }
        >
          {sorted ? "sorted as it arrives" : "not sorted"}
        </Change>
        .
      </Para>
      <Head>What that means</Head>
      <Type ink="soft">{consentText(own)}</Type>
      {voice && voice !== egressView(own).text ? (
        <Type ink="soft" style={{ marginTop: 12 }}>{`What you say into the microphone: ${voice}.`}</Type>
      ) : null}
      <Readers />
      {profiles.length > 1 ? <Head>Who does what</Head> : null}
      {profiles.length > 1
        ? WORK.map((w) => {
            const by = readerOf(w.feature);
            return (
              <Line
                key={w.feature}
                title={w.does}
                note={by && by !== own ? `${egressView(by, w.feature).text}.` : null}
                detail={by?.label ?? "Nobody"}
                onPress={() => give(w.feature, w.does)}
              />
            );
          })
        : null}
      <View style={{ paddingTop: 26 }}>
        <Line title="What Akatsuki remembers" onPress={() => goTo("memory")} />
      </View>
      <Word
        ink="faint"
        style={{ alignSelf: "flex-start", marginTop: 14 }}
        onPress={() =>
          leaf.open(
            <AskLeaf
              title="Read no more of my mail?"
              text="Today becomes a plain list, and you write every letter yourself. What Akatsuki remembers stays until you delete it."
              yes="Stop reading"
              no="Go on"
              onYes={() => turn(false)}
            />,
            { label: "Turn Akatsuki off" },
          )
        }
      >
        Turn it off
      </Word>
    </Section>
  );

  function Readers() {
    if (profiles.length === 0) return null;
    return (
      <>
        <Head>Readers</Head>
        {profiles.map((x) => {
          const key = device ? KEY_WORDS[keyStatus(x, device, keys[x.profileId] === true)] : null;
          return (
            <Line
              key={x.profileId}
              title={x.label}
              note={`${egressView(x).text}.${key ? ` ${key}.` : ""}`}
              detail={on && x.profileId === own?.profileId ? "in use" : null}
              onPress={() => goTo("provider", x.profileId)}
            />
          );
        })}
        {on ? (
          <Word ink="soft" style={{ alignSelf: "flex-start" }} onPress={add}>
            Add another
          </Word>
        ) : null}
      </>
    );
  }
}

export function Provider({ id }: { id: string }) {
  const view = useQuery(api.ai.getSettings, {});
  const [device, setDevice] = useState<string | null>(null);
  const [fresh] = useState(() => newUuidV4());
  useEffect(() => {
    void getDeviceId().then(setDevice);
  }, []);
  if (view === undefined || !device) return <Section title="Reader">{null}</Section>;
  const settings = settingsOrEmpty(view);
  const kind = PROVIDER_CHOICES.find((x) => `new:${x.kind}` === id)?.kind;
  const saved = settings.profiles.find((x) => x.profileId === id);
  if (!kind && !saved)
    return (
      <Section title="Reader">
        <Type ink="faint">This one is no longer there.</Type>
      </Section>
    );
  return (
    <ProviderForm
      key={id}
      initial={saved ? draftFromProfile(saved) : newDraft(fresh, kind as ProfileDraft["kind"])}
      saved={saved}
      settings={settings}
      device={device}
    />
  );
}

function ProviderForm({
  initial,
  saved,
  settings,
  device,
}: {
  initial: ProfileDraft;
  saved: AiProfile | undefined;
  settings: ReturnType<typeof settingsOrEmpty>;
  device: string;
}) {
  const mail = useMail();
  const saveIt = useMutation(api.ai.saveSettings);
  const [d, setD] = useState(initial);
  const [key, setKey] = useState("");
  const [here, setHere] = useState(false);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [tried, setTried] = useState<{ ok: boolean; text: string } | "busy" | null>(null);
  const [busy, setBusy] = useState(false);
  const choice = providerChoice(d.kind);
  const store = keyStorageName(d.profileId);
  const current = defaultProfile(settings)?.profileId === d.profileId;
  const [first, setFirst] = useState(current || settings.profiles.length === 0);
  useEffect(() => {
    void secureGet(store)
      .then((v) => setHere(!!v))
      .catch(() => {});
  }, [store]);
  const profile = profileFromDraft(d, saved);
  const set = (patch: Partial<ProfileDraft>) => {
    setD((x) => ({ ...x, ...patch }));
    setProblems([]);
    setTried(null);
  };
  const about = (words: RegExp) => problems.find((x) => words.test(x)) ?? null;
  const test = async () => {
    setTried("busy");
    const r = await testConnection(profile, key.trim() || (await secureGet(store)) || undefined);
    setTried({ ok: r.ok, text: r.ok ? r.detail : r.error });
  };
  const save = async () => {
    const wrong = draftProblems(d, { managedAiAllowed: mail.me?.entitlement.managedAi === true });
    if (choice.needsKey && !key.trim() && !here && !saved?.keyOnDevices.length) wrong.push("Paste your key.");
    setProblems(wrong);
    if (wrong.length > 0) return;
    setBusy(true);
    try {
      if (key.trim()) {
        await secureSet(store, key.trim());
        await recordAiKey(store, true);
      }
      const kept = choice.needsKey ? withKeyOnDevice(profile, device, !!key.trim() || here) : profile;
      const next = upsertProfile(settings, kept, first);
      await saveIt({ profiles: next.profiles, routes: next.routes });
      say(`${kept.label} is saved.`);
      goBack();
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const drop = async () => {
    try {
      await secureDelete(store);
      await recordAiKey(store, false);
      const next = removeProfile(settings, d.profileId);
      await saveIt({ profiles: next.profiles, routes: next.routes });
      say(`${d.label} is gone, and its key with it.`);
      goBack();
    } catch (e) {
      fail(e);
    }
  };
  const forget = async () => {
    try {
      await secureDelete(store);
      await recordAiKey(store, false);
      setHere(false);
      if (saved) {
        const next = upsertProfile(settings, withKeyOnDevice(saved, device, false), false);
        await saveIt({ profiles: next.profiles, routes: next.routes });
      }
      say("The key is gone from this phone.");
    } catch (e) {
      fail(e);
    }
  };
  const rest = problems.filter((x) => !/key|address|name|model|localhost/i.test(x));
  return (
    <Section
      title={choice.title}
      lead={choice.description}
      right={
        <Word disabled={busy} onPress={() => void save()}>
          Save
        </Word>
      }
    >
      <View style={{ gap: 22 }}>
        <Type ink="soft">{`${egressView(profile).text}.`}</Type>
        {choice.baseUrl !== "none" ? (
          <Field
            label={d.kind === "ollama" ? "Address of the computer that runs it" : "Address of the server"}
            value={d.baseUrl}
            onChangeText={(v) => set({ baseUrl: v })}
            placeholder={choice.baseUrlPlaceholder}
            keyboardType="url"
            problem={about(/address|localhost/i)}
          />
        ) : null}
        {choice.needsKey || d.kind === "openai_compatible" ? (
          <View>
            <Field
              label={choice.needsKey ? "Your key" : "Your key, if it wants one"}
              value={key}
              onChangeText={(v) => {
                setKey(v);
                setProblems([]);
              }}
              placeholder={here ? "It is on this phone. Paste another to replace it." : choice.keyPlaceholder}
              secureTextEntry
              textContentType="password"
              problem={about(/key/i)}
              note={`It stays in ${SECURE_STORE_NAME} and goes to nobody but the provider.`}
            />
            {here ? (
              <Word as="note" ink="soft" style={{ alignSelf: "flex-start" }} onPress={() => void forget()}>
                Remove the key from this phone
              </Word>
            ) : null}
          </View>
        ) : null}
        {d.kind !== "akatsuki" ? (
          <>
            <Field
              label={modelRequired(d.kind) ? "Model" : "Model, if not the usual one"}
              value={d.model}
              onChangeText={(v) => set({ model: v })}
              placeholder={defaultModel(d.kind, "default") ?? (d.kind === "ollama" ? "llama3.3" : "model id")}
              problem={about(/model/i)}
            />
            <Field
              label="A faster model for sorting and searching"
              value={d.fastModel}
              onChangeText={(v) => set({ fastModel: v })}
              placeholder={defaultModel(d.kind, "fast") ?? "The same"}
            />
            {canTranscribe(d.kind) ? (
              <Field
                label="Model that listens when you speak"
                value={d.transcriptionModel}
                onChangeText={(v) => set({ transcriptionModel: v })}
                placeholder={defaultModel(d.kind, "transcription") ?? "whisper-1"}
              />
            ) : null}
            <Field
              label="What to call it"
              value={d.label}
              onChangeText={(v) => set({ label: v })}
              autoCapitalize="words"
              problem={about(/name/i)}
            />
          </>
        ) : null}
        {settings.profiles.some((x) => x.profileId !== d.profileId) ? (
          <Type as="past" ink="soft">
            {"It is used "}
            <Change onPress={() => setFirst((x) => !x)}>
              {first ? "for everything" : "only where you give it work"}
            </Change>
            .
          </Type>
        ) : null}
        {rest.map((x) => (
          <Aside key={x} tone="accent">
            {x}
          </Aside>
        ))}
        <View style={{ alignItems: "flex-start" }}>
          <Word ink="soft" disabled={tried === "busy"} onPress={() => void test()}>
            {tried === "busy" ? "Trying it" : "Try it now"}
          </Word>
          {tried && tried !== "busy" ? (
            <Type as="note" ink={tried.ok ? "soft" : "accent"} accessibilityLiveRegion="polite">
              {tried.text}
            </Type>
          ) : null}
          {saved ? (
            <Word ink="faint" onPress={() => void drop()}>
              Remove it
            </Word>
          ) : null}
        </View>
      </View>
    </Section>
  );
}
