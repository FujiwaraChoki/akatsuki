// Akatsuki itself: whether it reads and writes, what it does without being asked, and which model does the work.
import { senderName } from "@akatsuki/ai/sender";
import { capitalize } from "@akatsuki/pilot";
import { useEffect, useState, useSyncExternalStore } from "react";
import { keyStore } from "../../../ai/keyStore.ts";
import { useAiModule } from "../../../ai/module.ts";
import { navigate } from "../../../app/router.tsx";
import { useBackend } from "../../../backend/context.tsx";
import type { AiSettingsView } from "../../../backend/types.ts";
import { deviceId } from "../../../lib/ids.ts";
import { type TestResult, testConnection } from "../../../settings/aiTest.ts";
import { Choice, Field, Saved } from "../../kit/Inline.tsx";
import { notify } from "../../kit/notices.tsx";
import { Unfold } from "../../kit/Unfold.tsx";
import { Button, Word } from "../../kit/Word.tsx";
import { CONSENT_VERSION, turnOn } from "../../state/consent.ts";
import { useMail } from "../../state/mail.tsx";
import { ConsentWords } from "../Offer.tsx";
import { attempt, Line, Note, P, Part, Sure } from "./parts.tsx";

type Profile = AiSettingsView["profiles"][number];
type Route = AiSettingsView["routes"][number];
type Kind = Profile["kind"];

const KINDS: Record<Kind, { name: string; what: string; key?: true; model?: true; dictates?: true }> = {
  akatsuki: {
    name: "Akatsuki AI",
    what: "Part of Pro. Text is not stored or trained on. OpenAI takes dictation and may keep the sound for up to 30 days.",
    dictates: true,
  },
  ollama: { name: "Ollama", what: "Runs on this computer. Nothing leaves it.", model: true },
  openai_compatible: {
    name: "Another server",
    what: "LM Studio, llama.cpp, vLLM, or anything that speaks the OpenAI way.",
    model: true,
    dictates: true,
  },
  openrouter: { name: "OpenRouter", what: "With your key. Asked to keep nothing.", key: true },
  anthropic: { name: "Anthropic", what: "With your key.", key: true },
  openai: {
    name: "OpenAI",
    what: "With your key. Also takes dictation.",
    key: true,
    model: true,
    dictates: true,
  },
  google: { name: "Google", what: "With your key from AI Studio.", key: true, model: true },
  gateway: { name: "Vercel AI Gateway", what: "With your key.", key: true },
};

const JOBS: readonly { id: Exclude<Route["feature"], "default">; name: string }[] = [
  { id: "thread_brief", name: "Answers and summaries" },
  { id: "write", name: "Letters and changes" },
  { id: "rewrite", name: "Rewriting" },
  { id: "nl_search", name: "Finding" },
  { id: "triage", name: "Sorting new mail" },
  { id: "brief", name: "The page of today" },
  { id: "learn", name: "Memory" },
  { id: "dictation", name: "Dictation" },
];

/** Why nothing is written although it is on. The remedy is on this page. */
const TROUBLE = {
  no_model: "It has no model to write with. Choose one below.",
  no_key: "Its key is not on this device. Add it below.",
  not_entitled: "Akatsuki AI is part of Pro. Subscribe, or use your own key or computer below.",
  no_api: "Akatsuki AI is not part of this build. Use your own key or computer below.",
  unreachable: "It could not be loaded. It is tried again when there is a connection.",
} as const;

/** Saves AI settings after the shared schema has looked at them. */
export function useSaveAi() {
  const { ai, m } = useMail();
  const mod = useAiModule();
  return (patch: Parameters<typeof m.saveAiSettings>[0], said?: string): Promise<boolean> =>
    attempt(async () => {
      if (mod) {
        const next: Record<string, unknown> = { ...ai.settings, ...patch };
        if (next.voiceProfile == null) delete next.voiceProfile;
        const r = mod.zAiSettings.safeParse(next);
        if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Those settings are not valid.");
      }
      await m.saveAiSettings(patch);
    }, said);
}

export function Akatsuki() {
  const { ai, m, me } = useMail();
  const save = useSaveAi();
  const s = ai.settings;
  const { consent } = s;
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  if (ai.view === undefined) return null;
  const main = s.routes.find((r) => r.feature === "default" && r.enabled)?.profileId;
  const chosen = s.profiles.find((p) => p.profileId === (main ?? s.profiles[0]?.profileId));
  const status = ai.status("write");
  const egress = ai.egress("write");

  if (consent.grantedAt === undefined)
    return (
      <>
        <P>Akatsuki does not read or write anything here.</P>
        <ConsentWords provider={chosen && chosen.kind !== "akatsuki" ? chosen.label : null} />
        <div className="pa-acts pa-set__foot">
          <Button
            held={busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              await turnOn(ai, m);
              setBusy(false);
            }}
          >
            Turn it on
          </Button>
        </div>
        <Providers />
      </>
    );
  const ahead = (consent.version ?? 0) >= CONSENT_VERSION && consent.proactive !== false;
  const who = (
    <Choice
      label="Who does the writing"
      value={main ?? ""}
      options={[
        ...s.profiles.map((p) => ({ value: p.profileId, label: p.label })),
        { value: "", label: main ? "nobody" : "nobody yet" },
      ]}
      onChange={(profileId) =>
        void save({
          routes: [
            ...s.routes.filter((r) => r.feature !== "default"),
            ...(profileId ? [{ feature: "default" as const, profileId, enabled: true }] : []),
          ],
        })
      }
    />
  );
  if (!main)
    return (
      <>
        <P>Akatsuki is on, but the writing is done by {who}. Until you choose, nothing is read or written.</P>
        <Providers />
      </>
    );
  return (
    <>
      <P>
        Akatsuki{" "}
        <Choice
          label="When it reads"
          value={ahead}
          options={[
            { value: true, label: "reads ahead", hint: "Answers are ready" },
            { value: false, label: "waits until you ask", hint: "Nothing goes out by itself" },
          ]}
          onChange={(proactive) =>
            void save({ consent: { ...consent, version: CONSENT_VERSION, proactive } })
          }
        />{" "}
        and writes in your voice. It{" "}
        <Choice
          label="New mail"
          value={consent.autoTriage}
          options={[
            { value: true, label: "sorts new mail", hint: "From sender, subject and first words" },
            { value: false, label: "leaves new mail unsorted" },
          ]}
          onChange={(autoTriage) => void save({ consent: { ...consent, autoTriage } })}
        />
        , so the page {consent.autoTriage ? "knows who needs you" : "cannot say who needs you"}.
      </P>
      <P>
        Letters are signed{" "}
        <Saved
          label="The name under your letters"
          value={senderName(me.name)}
          empty={false}
          autoCapitalize="words"
          maxLength={200}
          save={(name) => m.updateProfile({ name: senderName(name) })}
        />
        . The writing is done by {who}.
      </P>
      <Note>
        {status in TROUBLE ? `${TROUBLE[status as keyof typeof TROUBLE]} ` : ""}
        {egress ? `${egress.replace(/\.?$/, ".")} ` : ""}
        Nothing is ever sent, archived or deleted unless you press for it.
      </Note>
      <div className="pa-acts pa-set__foot">
        <Word onClick={() => navigate("/settings/memory")}>What it knows about you</Word>
        <Word onClick={() => setLeaving(true)}>Turn Akatsuki off</Word>
      </div>
      <Providers />
      {leaving && (
        <Sure
          title="Turn Akatsuki off?"
          button="Turn it off"
          onClose={() => setLeaving(false)}
          onYes={async () => {
            if (
              await save({
                consent: { autoTriage: false, syncVoiceProfile: consent.syncVoiceProfile },
              })
            )
              setLeaving(false);
          }}
        >
          <p>
            The page will list who wrote and what about, and you write every answer yourself. This goes for
            all your devices. What Akatsuki knows about you stays until you delete it in Memory.
          </p>
        </Sure>
      )}
    </>
  );
}

// ───────────── who does the work ─────────────

function Providers() {
  const { ai } = useMail();
  const save = useSaveAi();
  const s = ai.settings;
  const [adding, setAdding] = useState<Kind | null>(null);
  const [jobs, setJobs] = useState(false);
  const kinds = (Object.keys(KINDS) as Kind[]).filter(
    (k) => k !== "akatsuki" || (ai.managedAi && !s.profiles.some((p) => p.kind === "akatsuki")),
  );
  const add = async (p: Profile) => {
    const routes = s.routes.some((r) => r.feature === "default")
      ? s.routes
      : [...s.routes, { feature: "default" as const, profileId: p.profileId, enabled: true }];
    if (await save({ profiles: [...s.profiles, p], routes }, `${p.label} is set up.`)) setAdding(null);
  };
  const own = JOBS.filter((j) => s.routes.some((r) => r.feature === j.id && r.enabled)).length;
  return (
    <>
      <Part title="Who does the work">
        {s.profiles.length > 0 && (
          <ul className="pa-set__list" aria-label="Who does the work">
            {s.profiles.map((p) => (
              <Provider key={p.profileId} p={p} />
            ))}
          </ul>
        )}
        {s.profiles.length < 10 && (
          <p className="pa-set__more">
            {s.profiles.length === 0 ? "Nobody yet. Use " : "Use "}
            <Choice
              label="Add"
              value={adding ?? undefined}
              placeholder={s.profiles.length === 0 ? "one of these" : "another one"}
              options={kinds.map((k) => ({ value: k, label: KINDS[k].name }))}
              onChange={(k) =>
                k === "akatsuki"
                  ? void add({
                      profileId: crypto.randomUUID(),
                      label: "Akatsuki AI",
                      kind: "akatsuki",
                      models: {},
                      keyOnDevices: [],
                    })
                  : setAdding(k)
              }
            />
            , also a model on your own computer.
          </p>
        )}
        {adding && (
          <NewProvider
            key={adding}
            kind={adding}
            onAdd={(p) => void add(p)}
            onCancel={() => setAdding(null)}
          />
        )}
      </Part>
      {s.routes.some((r) => r.feature === "default" && r.enabled) && (
        <Part>
          <p className="pa-set__more">
            {own > 0
              ? `${capitalize(own === 1 ? "one kind" : `${own} kinds`)} of work ${own === 1 ? "is" : "are"} done by someone else. `
              : "All of the work goes to one place. "}
            <Word inline aria-expanded={jobs} onClick={() => setJobs(!jobs)}>
              {jobs ? "Close the list" : "Choose for each kind of work"}
            </Word>
            .
          </p>
          <Unfold open={jobs}>
            <ul className="pa-set__list">
              {JOBS.map((j) => (
                <Job key={j.id} {...j} />
              ))}
            </ul>
          </Unfold>
        </Part>
      )}
    </>
  );
}

function Job({ id, name }: { id: Route["feature"]; name: string }) {
  const { ai } = useMail();
  const save = useSaveAi();
  const s = ai.settings;
  const route = s.routes.find((r) => r.feature === id && r.enabled);
  const p = s.profiles.find((x) => x.profileId === route?.profileId);
  const set = (profileId: string, model?: string) =>
    save({
      routes: [
        ...s.routes.filter((r) => r.feature !== id),
        ...(profileId ? [{ feature: id, profileId, enabled: true, ...(model && { model }) }] : []),
      ],
    });
  return (
    <Line name={name}>
      <Choice
        label={name}
        value={route?.profileId ?? ""}
        options={[
          { value: "", label: "the same as everything" },
          ...s.profiles
            .filter((x) => id !== "dictation" || KINDS[x.kind].dictates)
            .map((x) => ({ value: x.profileId, label: x.label })),
        ]}
        onChange={(v) => void set(v)}
      />
      {route && p && p.kind !== "akatsuki" && (
        <>
          , with{" "}
          <Saved
            label={`Model for ${name}`}
            value={route.model ?? ""}
            placeholder="its usual model"
            save={(model) => set(route.profileId, model)}
          />
        </>
      )}
    </Line>
  );
}

/** http to another machine: allowed by the settings, blocked by browsers on an https page. */
const plainHttp = (url: string): boolean => {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" && !/^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(u.hostname);
  } catch {
    return false;
  }
};

function NewProvider({
  kind,
  onAdd,
  onCancel,
}: {
  kind: Kind;
  onAdd: (p: Profile) => void;
  onCancel: () => void;
}) {
  const info = KINDS[kind];
  const mod = useAiModule();
  const [name, setName] = useState(info.name);
  const [url, setUrl] = useState(kind === "openai_compatible" ? "http://localhost:1234/v1" : "");
  const [model, setModel] = useState("");
  const [tried, setTried] = useState(false);
  const problem = url.trim()
    ? mod?.baseUrlProblem(url.trim())
    : kind === "openai_compatible"
      ? "is needed"
      : null;
  const wrong = problem
    ? `The address ${problem}.`
    : info.model && !model.trim()
      ? "Say which model it should use."
      : null;
  return (
    <form
      className="pa-set__form"
      aria-label={`Set up ${info.name}`}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (wrong) return;
        onAdd({
          profileId: crypto.randomUUID(),
          label: name.trim() || info.name,
          kind,
          ...(url.trim() && { baseUrl: url.trim().replace(/\/+$/, "") }),
          models: model.trim() ? { default: model.trim(), fast: model.trim() } : {},
          keyOnDevices: [],
        });
      }}
    >
      <p>
        {info.what} It is called <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        , answers at{" "}
        <Field
          label="Address"
          inputMode="url"
          placeholder={kind === "ollama" ? "http://127.0.0.1:11434" : "its own address"}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />{" "}
        and uses{" "}
        <Field
          label="Model"
          placeholder={kind === "ollama" ? "llama3.2" : info.model ? "which model" : "its usual model"}
          value={model}
          onChange={(e) => setModel(e.target.value)}
        />
        .
      </p>
      {plainHttp(url) && !problem && (
        <Note>
          Browsers do not let this page talk to another machine over plain http. Serve it over https, or run
          it on this computer.
        </Note>
      )}
      {tried && wrong && (
        <p className="pa-set__error" role="alert">
          {wrong}
        </p>
      )}
      <div className="pa-acts">
        <Word full type="submit">
          Set it up
        </Word>
        <Word onClick={onCancel}>Cancel</Word>
      </div>
    </form>
  );
}

function Provider({ p }: { p: Profile }) {
  const { ai } = useMail();
  const { api } = useBackend();
  const save = useSaveAi();
  const mod = useAiModule();
  const keys = keyStore();
  useSyncExternalStore(keys.subscribe, keys.getVersion, keys.getVersion);
  const info = KINDS[p.kind];
  const has = keys.has(p.profileId);
  const missing = !!info.key && !has;
  const [open, setOpen] = useState(missing);
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(true);
  const [test, setTest] = useState<TestResult | "busy" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const s = ai.settings;
  const here = deviceId();
  const elsewhere = p.keyOnDevices.filter((d) => d !== here).length;
  const change = (next: Profile) =>
    save({ profiles: s.profiles.map((x) => (x.profileId === p.profileId ? next : x)) });
  // biome-ignore lint/correctness/useExhaustiveDependencies: another key or model has to prove itself again
  useEffect(() => setTest(null), [p, has]);
  const saveKey = async () => {
    if (!key.trim()) return;
    const kept = remember && keys.canRemember;
    await keys.set(p.profileId, key.trim(), kept);
    setKey("");
    notify({
      title: kept ? "The key is kept on this device, encrypted." : "The key is kept until you leave.",
    });
    const on = new Set(p.keyOnDevices);
    if (kept) on.add(here);
    else on.delete(here);
    if (on.size !== p.keyOnDevices.length) await change({ ...p, keyOnDevices: [...on] });
  };
  return (
    <li className="pa-set__line pa-set__line--open">
      <div className="pa-set__name">
        <Word full aria-expanded={open} onClick={() => setOpen(!open)}>
          {p.label}
        </Word>
      </div>
      <div className="pa-set__about">
        {missing
          ? "Its key is not on this device."
          : p.kind === "akatsuki"
            ? info.what
            : (mod?.egressText(p, "default") ?? info.what)}
      </div>
      <Unfold open={open} className="pa-set__inside">
        <div className="pa-set__form">
          {info.key && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void saveKey();
              }}
            >
              <p>
                {has
                  ? keys.isRemembered(p.profileId)
                    ? "Its key is on this device, encrypted, and goes nowhere else. Replace it with "
                    : "Its key is here until you leave. Replace it with "
                  : `${elsewhere > 0 ? `The key is on ${elsewhere === 1 ? "another device" : `${elsewhere} other devices`} and does not travel. ` : ""}Its key is `}
                <Field
                  label={`Key for ${p.label}`}
                  type="password"
                  className="pa-field--secret"
                  autoComplete="off"
                  placeholder="paste it here"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
                {keys.canRemember && (
                  <>
                    , and it is kept{" "}
                    <Choice
                      label="How long the key is kept"
                      value={remember}
                      options={[
                        { value: true, label: "on this device" },
                        { value: false, label: "until you leave" },
                      ]}
                      onChange={setRemember}
                    />
                  </>
                )}
                .
              </p>
              <div className="pa-acts">
                {key.trim() && (
                  <Word full type="submit">
                    Keep the key
                  </Word>
                )}
                {has && (
                  <Word
                    onClick={async () => {
                      await keys.remove(p.profileId);
                      if (p.keyOnDevices.includes(here))
                        await change({ ...p, keyOnDevices: p.keyOnDevices.filter((d) => d !== here) });
                    }}
                  >
                    Remove the key
                  </Word>
                )}
              </div>
            </form>
          )}
          {p.kind !== "akatsuki" && (
            <p>
              It writes with{" "}
              <Model p={p} tier="default" usual={mod?.tableModel("default", p.kind)} onSave={change} />, sorts
              and finds with{" "}
              <Model p={p} tier="fast" usual={mod?.tableModel("fast", p.kind)} onSave={change} />
              {info.dictates && (
                <>
                  {" "}
                  and takes dictation with{" "}
                  <Model
                    p={p}
                    tier="transcription"
                    usual={mod?.tableModel("transcription", p.kind) ?? "whisper-1"}
                    onSave={change}
                  />
                </>
              )}
              .
            </p>
          )}
          <div className="pa-acts">
            <Word
              full
              disabled={test === "busy"}
              onClick={async () => {
                setTest("busy");
                setTest(await testConnection(p, keys.get(p.profileId), api));
              }}
            >
              {test === "busy" ? "Trying it" : "Try it"}
            </Word>
            <Word onClick={() => setLeaving(true)}>Remove</Word>
          </div>
          {test && test !== "busy" && (
            <p className={test.ok ? "pa-quiet" : "pa-set__error"} role="status">
              {test.detail}
            </p>
          )}
        </div>
      </Unfold>
      {leaving && (
        <Sure
          title={`Remove ${p.label}?`}
          button="Remove it"
          onClose={() => setLeaving(false)}
          onYes={async () => {
            const ok = await save({
              profiles: s.profiles.filter((x) => x.profileId !== p.profileId),
              routes: s.routes.filter((r) => r.profileId !== p.profileId),
            });
            if (ok) await keys.remove(p.profileId);
          }}
        >
          <p>
            Work that was given to it stops until you choose someone else. Its key is deleted from this
            device.
          </p>
        </Sure>
      )}
    </li>
  );
}

function Model({
  p,
  tier,
  usual,
  onSave,
}: {
  p: Profile;
  tier: "default" | "fast" | "transcription";
  usual: string | undefined;
  onSave: (p: Profile) => Promise<unknown>;
}) {
  return (
    <Saved
      label={
        { default: "Model for writing", fast: "Model for sorting", transcription: "Model for dictation" }[
          tier
        ]
      }
      value={p.models[tier] ?? ""}
      placeholder={usual ?? "which model"}
      save={(v) => {
        const models = { ...p.models };
        if (v) models[tier] = v;
        else delete models[tier];
        return onSave({ ...p, models });
      }}
    />
  );
}
