// A provider with your own key, or a computer of your own that runs a model. The key stays in this iPhone's keychain;
// what syncs only says on which devices there is one.
import type { AiProfile, ProviderKind } from "@akatsuki/ai";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useAiEnv } from "../../src/lib/ai";
import { testConnection } from "../../src/lib/aiTest";
import { getDeviceId } from "../../src/lib/device";
import { newUuidV4 } from "../../src/lib/ids";
import { secureDelete, secureGet, secureSet } from "../../src/lib/secure";
import { recordAiKey } from "../../src/lib/session";
import {
  canTranscribe,
  defaultModel,
  defaultProfile,
  draftFromProfile,
  draftProblems,
  FEATURE_ROWS,
  featureRoute,
  keyStorageName,
  modelRequired,
  newDraft,
  PROVIDER_CHOICES,
  type ProfileDraft,
  profileFromDraft,
  providerChoice,
  removeProfile,
  routeChoices,
  setFeatureRoute,
  upsertProfile,
  withKeyOnDevice,
} from "../../src/vm/aiSettings";
import { TextAction } from "../kit/Button";
import { ask } from "../kit/confirm";
import { ChoiceSheet, Field, FormPage, Group, Page, Question } from "../kit/Page";
import { Txt } from "../kit/Txt";
import { tell } from "../state/prefs";
import { SPACE } from "../theme";

const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));
const kindOf = (kind: string | undefined): ProviderKind =>
  PROVIDER_CHOICES.find((k) => k.kind === kind && k.kind !== "akatsuki")?.kind ?? "openrouter";

export function ProviderScreen() {
  const { id, kind } = useLocalSearchParams<{ id?: string; kind?: string }>();
  const ai = useAiEnv();
  const existing = ai.settings.profiles.find((p) => p.profileId === id);
  if (ai.quickStatus("write") === "loading") return <Page title="" />;
  return (
    <ProviderForm
      key={existing?.profileId ?? "new"}
      existing={existing}
      kind={existing?.kind ?? kindOf(kind)}
    />
  );
}

function ProviderForm({ existing, kind }: { existing?: AiProfile; kind: ProviderKind }) {
  const { settings, managedAi } = useAiEnv();
  const save = useMutation(api.ai.saveSettings);
  const start = useMemo<ProfileDraft>(
    () => (existing ? draftFromProfile(existing) : newDraft(newUuidV4(), kind)),
    [existing, kind],
  );
  const [d, setD] = useState(start);
  const [key, setKey] = useState("");
  const [has, setHas] = useState(false);
  const [test, setTest] = useState<{ busy?: boolean; ok?: boolean; text?: string }>({});
  const choice = providerChoice(kind);
  const name = keyStorageName(d.profileId);
  useEffect(() => {
    secureGet(name)
      .then((v) => setHas(!!v))
      .catch(() => {});
  }, [name]);
  const edit = (k: keyof ProfileDraft) => (v: string) => {
    setTest({});
    setD((x) => ({ ...x, [k]: v }));
  };
  const problem = () => {
    const wrong = draftProblems(d, { managedAiAllowed: managedAi })[0];
    if (wrong) return wrong;
    return choice.needsKey && !key.trim() && !has ? "Paste your key." : null;
  };
  const submit = async () => {
    const wrong = problem();
    if (wrong) return wrong;
    if (key.trim()) {
      await secureSet(name, key.trim());
      await recordAiKey(name, true);
    }
    const made = profileFromDraft(d, existing);
    const profile = choice.needsKey ? withKeyOnDevice(made, await getDeviceId(), !!key.trim() || has) : made;
    // The first one does the writing; after that adding one changes nothing by itself.
    const next = upsertProfile(settings, profile, !defaultProfile(settings));
    await save({ profiles: next.profiles, routes: next.routes });
    return null;
  };
  const remove = () =>
    ask(
      {
        title: `Remove ${existing!.label}?`,
        text: "Its key is deleted from this iPhone. Whatever it did goes back to the one that does the writing.",
        go: "Remove",
      },
      () =>
        void tell(
          (async () => {
            const next = removeProfile(settings, d.profileId);
            const heir = next.profiles[0];
            const routes =
              heir && !next.routes.some((r) => r.feature === "default")
                ? [{ feature: "default" as const, profileId: heir.profileId, enabled: true }, ...next.routes]
                : next.routes;
            await save({ profiles: next.profiles, routes });
            await secureDelete(name);
            await recordAiKey(name, false);
          })(),
          `${existing!.label} is removed`,
        ).then((ok) => ok && back()),
    );
  const tryIt = async () => {
    const wrong = problem();
    if (wrong) return setTest({ text: wrong });
    setTest({ busy: true });
    const r = await testConnection(
      profileFromDraft(d, existing),
      key.trim() || (await secureGet(name).catch(() => null)) || undefined,
    );
    setTest(r.ok ? { ok: true, text: r.detail } : { text: r.error });
  };
  const code = { autoCapitalize: "none", autoCorrect: false } as const;
  return (
    <FormPage
      title={existing?.label ?? choice.title}
      lead={
        choice.needsKey
          ? `Your mail goes from this iPhone straight to ${choice.title}, with your own key. Their terms apply.`
          : choice.description
      }
      save={existing ? "Save" : "Add"}
      dirty={!!key || JSON.stringify(d) !== JSON.stringify(start)}
      onSave={submit}
      onDone={back}
      aside={existing ? <TextAction label="Remove" tone="alert" onPress={remove} /> : null}
    >
      {choice.baseUrl !== "none" ? (
        <Field
          label="Address"
          value={d.baseUrl}
          onChangeText={edit("baseUrl")}
          placeholder={choice.baseUrlPlaceholder}
          keyboardType="url"
          {...code}
        />
      ) : null}
      {choice.needsKey || kind === "openai_compatible" ? (
        <Field
          label="Key"
          testID="provider-key"
          value={key}
          onChangeText={(v) => {
            setTest({});
            setKey(v);
          }}
          placeholder={has ? "Saved. Paste another" : choice.needsKey ? "Paste your key" : "If it wants one"}
          secureTextEntry
          textContentType="password"
          {...code}
        />
      ) : null}
      <Field
        label="Model"
        value={d.model}
        onChangeText={edit("model")}
        placeholder={defaultModel(kind, "default") ?? (modelRequired(kind) ? "Its name" : "Its usual one")}
        {...code}
      />
      <Field
        label="Quick tasks"
        value={d.fastModel}
        onChangeText={edit("fastModel")}
        placeholder={defaultModel(kind, "fast") ?? "The same model"}
        {...code}
      />
      {canTranscribe(kind) ? (
        <Field
          label="Dictation"
          value={d.transcriptionModel}
          onChangeText={edit("transcriptionModel")}
          placeholder={defaultModel(kind, "transcription") ?? "whisper-1"}
          {...code}
        />
      ) : null}
      <Field label="Name here" value={d.label} onChangeText={edit("label")} maxLength={80} last />
      <View style={{ paddingHorizontal: SPACE.edge, paddingTop: 12 }}>
        {choice.needsKey ? (
          <Txt tone="soft">
            The key is kept in this iPhone's keychain. It is never sent to Akatsuki, and your other devices do
            not get it.
          </Txt>
        ) : null}
        <TextAction
          testID="try"
          label={test.busy ? "Asking" : "Try it"}
          tone="ink"
          underline
          disabled={test.busy}
          onPress={() => void tryIt()}
          style={{ alignSelf: "flex-start", marginTop: 4 }}
        />
        {test.text ? (
          <Txt tone={test.ok ? "soft" : "alert"} accessibilityLiveRegion="polite">
            {test.text}
          </Txt>
        ) : null}
      </View>
    </FormPage>
  );
}

const TASK: Partial<Record<(typeof FEATURE_ROWS)[number]["feature"], string>> = {
  thread_brief: "Reading conversations",
  write: "Writing",
  rewrite: "Changing a text",
  nl_search: "Search",
  learn: "Learning from sent mail",
  triage: "Finding out who waits",
  brief: "The morning overview",
  dictation: "Dictation",
};
const SAME = "same";

export function TasksScreen() {
  const { settings } = useAiEnv();
  const save = useMutation(api.ai.saveSettings);
  const [open, setOpen] = useState<(typeof FEATURE_ROWS)[number]["feature"] | null>(null);
  const main = defaultProfile(settings);
  return (
    <Page
      title="Who does what"
      lead={`${main?.label ?? "Nobody"} does everything, except what you give to another here.`}
    >
      <Group>
        {FEATURE_ROWS.map(({ feature }) => {
          const own = featureRoute(settings, feature);
          return (
            <Question
              key={feature}
              q={TASK[feature] ?? feature}
              answer={settings.profiles.find((p) => p.profileId === own?.profileId)?.label ?? "The same"}
              onPress={() => setOpen(feature)}
            />
          );
        })}
      </Group>
      <ChoiceSheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title={(open && TASK[open]) ?? ""}
        value={(open && featureRoute(settings, open)?.profileId) || SAME}
        options={[
          { id: SAME, label: main ? `The same, ${main.label}` : "The same as the rest" },
          ...(open
            ? routeChoices(settings, open)
                .filter((p) => p.profileId !== main?.profileId)
                .map((p) => ({ id: p.profileId, label: p.label }))
            : []),
        ]}
        onPick={(id) =>
          open && void tell(save({ routes: setFeatureRoute(settings, open, id === SAME ? null : id) }))
        }
      />
    </Page>
  );
}
