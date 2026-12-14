// Settings: AI (ARCHITECTURE §12.2). Consent first (nothing runs before it, §12.7 rule 1). Then providers
// ("profiles"): Akatsuki managed (Pro), OpenRouter, Anthropic, OpenAI, Google, AI Gateway, Ollama and any
// OpenAI-compatible endpoint (LM Studio, llama.cpp, vLLM, a local Whisper server). Keys stay in this browser:
// memory for the session, or IndexedDB under a non-extractable WebCrypto key with "Remember on this browser"
// (D-009); `keyOnDevices` only lists device ids. Then one route per feature (or the default) with an optional
// model override, and the egress label under each row. Test connection runs from this device.
import { senderName } from "@akatsuki/ai/sender";
import { Button, errorMessage, useToast } from "@akatsuki/ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import { keyStore } from "../../ai/keyStore.ts";
import { useAiModule } from "../../ai/module.ts";
import { type AiFeatureId, useAi } from "../../ai/useAi.ts";
import { useBackend } from "../../backend/context.tsx";
import type { AiSettingsView, MeView } from "../../backend/types.ts";
import { IconChevronDown } from "../../components/Icons.tsx";
import { deviceId } from "../../lib/ids.ts";
import { type TestResult, testConnection } from "../aiTest.ts";
import { Row, Section, Switch } from "../ui.tsx";
import { MemorySection } from "./Memory.tsx";

type Profile = AiSettingsView["profiles"][number];
type Route = AiSettingsView["routes"][number];
type Kind = Profile["kind"];

/** 2: conversations are prepared as they are opened, and a memory is built from sent mail (§12.8, §12.9). */
export const CONSENT_VERSION = 2;

const KINDS: { kind: Kind; label: string; hint: string; needsKey: boolean; needsModel: boolean }[] = [
  {
    kind: "akatsuki",
    label: "Akatsuki AI",
    hint: "Included with Pro. Zero data retention, never used for training.",
    needsKey: false,
    needsModel: false,
  },
  {
    kind: "ollama",
    label: "Ollama (local)",
    hint: "Runs on this computer. Nothing leaves the device.",
    needsKey: false,
    needsModel: true,
  },
  {
    kind: "openai_compatible",
    label: "OpenAI-compatible endpoint",
    hint: "LM Studio, llama.cpp, vLLM, a local Whisper server, or any OpenAI-style API.",
    needsKey: false,
    needsModel: true,
  },
  {
    kind: "openrouter",
    label: "OpenRouter",
    hint: "Your OpenRouter key. Requests ask for zero-data-retention routing.",
    needsKey: true,
    needsModel: false,
  },
  {
    kind: "anthropic",
    label: "Anthropic",
    hint: "Your Anthropic API key.",
    needsKey: true,
    needsModel: false,
  },
  {
    kind: "openai",
    label: "OpenAI",
    hint: "Your OpenAI API key. Also used for dictation.",
    needsKey: true,
    needsModel: true,
  },
  { kind: "google", label: "Google", hint: "Your Google AI Studio key.", needsKey: true, needsModel: true },
  {
    kind: "gateway",
    label: "Vercel AI Gateway",
    hint: "Your AI Gateway key.",
    needsKey: true,
    needsModel: false,
  },
];
const kindInfo = (k: Kind) => KINDS.find((x) => x.kind === k)!;
const supportsDictation = (kind: Kind) => ["akatsuki", "openai", "openai_compatible"].includes(kind);

const FEATURES: { id: AiFeatureId | "dictation"; label: string }[] = [
  { id: "thread_brief", label: "Conversation briefs" },
  { id: "write", label: "Write with AI" },
  { id: "rewrite", label: "Rewrite" },
  { id: "nl_search", label: "Search with AI" },
  { id: "triage", label: "Auto-triage" },
  { id: "brief", label: "Home brief" },
  { id: "learn", label: "Memory" },
  { id: "dictation", label: "Dictation" },
];

function ProfileName({ me }: { me: MeView }) {
  const m = useBackend().useMutations();
  const { toast } = useToast();
  const saved = senderName(me.name);
  const [name, setName] = useState(saved);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await m.updateProfile({ name: senderName(name) });
      toast({ title: "Name saved." });
    } catch (e) {
      toast({ title: errorMessage(e), tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Profile" description="AI uses your profile name to sign drafts and suggested replies.">
      <label className="ak-settings__row-label" htmlFor="profile-name">
        Your name
      </label>
      <input
        id="profile-name"
        className="ak-input"
        autoComplete="name"
        maxLength={200}
        value={name}
        disabled={busy}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="ak-settings__actions">
        <Button
          size="sm"
          variant="primary"
          loading={busy}
          disabled={!senderName(name) || senderName(name) === saved}
          onClick={() => void save()}
        >
          Save name
        </Button>
      </div>
    </Section>
  );
}

export function AiSection({ me }: { me: MeView }) {
  const backend = useBackend();
  const m = backend.useMutations();
  const ai = useAi();
  const mod = useAiModule();
  const { toast } = useToast();
  const view = ai.view;
  const s = ai.settings;
  const consented = s.consent.grantedAt !== undefined;
  const defaultProvider = s.routes.find((r) => r.feature === "default" && r.enabled)?.profileId;
  const [adding, setAdding] = useState<Kind | null>(null);

  const save = async (patch: Parameters<typeof m.saveAiSettings>[0]) => {
    if (mod) {
      const next = {
        ...s,
        ...patch,
        voiceProfile: patch.voiceProfile === null ? undefined : (patch.voiceProfile ?? s.voiceProfile),
      };
      if (next.voiceProfile === undefined) delete next.voiceProfile;
      const r = mod.zAiSettings.safeParse(next);
      if (!r.success) {
        toast({ title: r.error.issues[0]?.message ?? "Those settings are not valid.", tone: "error" });
        return false;
      }
    }
    try {
      await m.saveAiSettings(patch);
      return true;
    } catch (e) {
      toast({ title: errorMessage(e), tone: "error" });
      return false;
    }
  };

  const addProfile = async (p: Profile) => {
    const routes = s.routes.some((r) => r.feature === "default")
      ? s.routes
      : [...s.routes, { feature: "default" as const, profileId: p.profileId, enabled: true }];
    if (await save({ profiles: [...s.profiles, p], routes })) {
      setAdding(null);
      toast({ title: `${p.label} added.` });
    }
  };

  if (view === undefined) return null;
  return (
    <>
      <Section title="AI">
        {!consented ? (
          <div className="ak-settings__consent">
            <p>
              When you open a conversation, Akatsuki sends it to your chosen provider to summarize it,
              identify requests and suggest three replies. It skips newsletters and other automated mail. You
              can turn off automatic preparation below.
            </p>
            <p>
              Akatsuki learns about you, your writing style and your contacts from sent mail. Your device
              encrypts this memory before syncing it, so Akatsuki’s servers can’t read it. You can review,
              edit or erase it below.
            </p>
            <p>
              Each action shows where your data goes. Your provider receives your draft for a rewrite and
              headers and previews for auto-triage. Models running on this computer keep your mail here.
            </p>
            <p>
              Akatsuki AI (Pro) uses zero data retention for text and never uses your mail for training.
              OpenAI processes dictation for Akatsuki and may keep audio for up to 30 days for abuse
              monitoring.
            </p>
            <Button
              variant="primary"
              onClick={() =>
                void save({
                  consent: { ...s.consent, grantedAt: Date.now(), version: CONSENT_VERSION, proactive: true },
                }).then((ok) => ok && toast({ title: "AI features are on." }))
              }
            >
              Turn on AI features
            </Button>
          </div>
        ) : (
          <>
            <Row label="AI features" hint="Applies to all your devices.">
              <Switch
                label="AI features"
                checked
                onChange={() =>
                  void save({ consent: { autoTriage: false, syncVoiceProfile: s.consent.syncVoiceProfile } })
                }
              />
            </Row>
            <Row
              label="Prepare conversations as I open them"
              hint="A summary, what is asked of you and three replies, ready when you open a conversation. Each one you open is sent to your AI provider. Off: press Shift S to prepare one."
            >
              <Switch
                label="Prepare conversations as I open them"
                checked={(s.consent.version ?? 0) >= CONSENT_VERSION && s.consent.proactive !== false}
                onChange={(proactive) =>
                  void save({ consent: { ...s.consent, version: CONSENT_VERSION, proactive } })
                }
              />
            </Row>
            <Row
              label="Auto-triage new mail"
              hint="Use headers and previews to sort mail and flag messages that need a reply."
            >
              <Switch
                label="Auto-triage"
                checked={s.consent.autoTriage}
                onChange={(autoTriage) => void save({ consent: { ...s.consent, autoTriage } })}
              />
            </Row>
          </>
        )}
      </Section>

      <Section
        title="Providers"
        actions={
          <select
            className="ak-input ak-input--select"
            aria-label="Add a provider"
            value={adding ?? ""}
            disabled={s.profiles.length >= 10}
            onChange={(e) => setAdding((e.target.value as Kind) || null)}
          >
            <option value="">Add a provider…</option>
            {KINDS.filter(
              (k) =>
                k.kind !== "akatsuki" || (ai.managedAi && !s.profiles.some((p) => p.kind === "akatsuki")),
            ).map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
        }
      >
        {adding && (
          <NewProfile
            key={adding}
            kind={adding}
            onCancel={() => setAdding(null)}
            onAdd={(p) => void addProfile(p)}
          />
        )}
        {s.profiles.length === 0 && !adding ? (
          <div className="ak-settings__emptystate">
            <p className="ak-settings__emptytext">
              {ai.managedAi
                ? "Use Akatsuki AI with Pro, add a local model or bring your own key."
                : "Add a local model or a provider with your own key."}
            </p>
            {ai.managedAi && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void addProfile({
                    profileId: crypto.randomUUID(),
                    label: "Akatsuki AI",
                    kind: "akatsuki",
                    models: {},
                    keyOnDevices: [],
                  })
                }
              >
                Use Akatsuki AI
              </Button>
            )}
          </div>
        ) : (
          <ul className="ak-settings__cards">
            {s.profiles.map((p) => (
              <ProfileCard
                key={p.profileId}
                profile={p}
                isDefault={p.profileId === defaultProvider}
                onChange={(next) =>
                  void save({ profiles: s.profiles.map((x) => (x.profileId === p.profileId ? next : x)) })
                }
                onRemove={() =>
                  void save({
                    profiles: s.profiles.filter((x) => x.profileId !== p.profileId),
                    routes: s.routes.filter((r) => r.profileId !== p.profileId),
                  }).then((ok) => {
                    if (ok) void keyStore().remove(p.profileId);
                  })
                }
              />
            ))}
          </ul>
        )}
      </Section>

      {s.profiles.length > 0 && <RoutesTable onSave={(routes) => void save({ routes })} />}

      <ProfileName key={me.name} me={me} />
      <MemorySection ai={ai} />
    </>
  );
}

/** http to a non-loopback host: allowed by the settings schema, blocked by the browser on app.akatsuki.vc. */
function lanHttp(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" && !/^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(u.hostname);
  } catch {
    return false;
  }
}

function NewProfile({
  kind,
  onAdd,
  onCancel,
}: {
  kind: Kind;
  onAdd: (p: Profile) => void;
  onCancel: () => void;
}) {
  const info = kindInfo(kind);
  const [label, setLabel] = useState(info.label);
  const [baseUrl, setBaseUrl] = useState(kind === "openai_compatible" ? "http://localhost:1234/v1" : "");
  const [model, setModel] = useState("");
  const mod = useAiModule();
  const problem =
    baseUrl.trim() && mod
      ? mod.baseUrlProblem(baseUrl.trim())
      : kind === "openai_compatible" && !baseUrl.trim()
        ? "needs a URL"
        : null;
  return (
    <form
      className="ak-settings__card ak-rule-form"
      aria-label={`Add ${info.label}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (problem) return;
        onAdd({
          profileId: crypto.randomUUID(),
          label: label.trim() || info.label,
          kind,
          ...(baseUrl.trim() && kind !== "akatsuki" && { baseUrl: baseUrl.trim().replace(/\/+$/, "") }),
          models: model.trim() ? { default: model.trim(), fast: model.trim() } : {},
          keyOnDevices: [],
        });
      }}
    >
      <p className="ak-settings__hint">{info.hint}</p>
      <Row label="Name" htmlFor="np-label">
        <input id="np-label" className="ak-input" value={label} onChange={(e) => setLabel(e.target.value)} />
      </Row>
      {kind !== "akatsuki" && (
        <Row
          label="Server URL"
          htmlFor="np-url"
          hint={
            kind === "ollama"
              ? "Leave empty for http://127.0.0.1:11434."
              : kind === "openai_compatible"
                ? "Required."
                : "Optional, for proxies."
          }
        >
          <input
            id="np-url"
            className="ak-input ak-input--mono"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            aria-invalid={problem ? true : undefined}
          />
        </Row>
      )}
      {problem && (
        <p className="ak-compose__error" role="alert">
          The URL {problem}.
        </p>
      )}
      {!problem && lanHttp(baseUrl) && (
        <p className="ak-settings__hint" role="note">
          Browsers block plain http to other machines from an https page. Serve this endpoint over https, use
          it from the desktop app, or run it on this computer (localhost).
        </p>
      )}
      {info.needsModel && (
        <Row label="Model" htmlFor="np-model">
          <input
            id="np-model"
            className="ak-input ak-input--mono"
            placeholder={kind === "ollama" ? "e.g. llama3.2" : "Model ID"}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
        </Row>
      )}
      <div className="ak-settings__actions">
        <Button type="submit" variant="primary">
          Add provider
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ProfileCard({
  profile: p,
  isDefault,
  onChange,
  onRemove,
}: {
  profile: Profile;
  isDefault: boolean;
  onChange: (p: Profile) => void;
  onRemove: () => void;
}) {
  const backend = useBackend();
  const keys = keyStore();
  useSyncExternalStore(keys.subscribe, keys.getVersion, keys.getVersion);
  const info = kindInfo(p.kind);
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(true);
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [models, setModels] = useState(p.models);
  const me = deviceId();
  const hasKey = keys.has(p.profileId);
  const needsKey = info.needsKey && !hasKey;
  const providerInfo = [p.label !== info.label && info.label, p.baseUrl].filter(Boolean).join(" · ");
  const elsewhere = p.keyOnDevices.filter((d) => d !== me).length;
  const mod = useAiModule();
  useEffect(() => setModels(p.models), [p.models]);

  const saveKey = async () => {
    await keys.set(p.profileId, key, remember && keys.canRemember);
    setKey("");
    const on = new Set(p.keyOnDevices);
    if (remember && keys.canRemember) on.add(me);
    else on.delete(me);
    if (on.size !== p.keyOnDevices.length) onChange({ ...p, keyOnDevices: [...on] });
  };
  const removeKey = async () => {
    await keys.remove(p.profileId);
    if (p.keyOnDevices.includes(me)) onChange({ ...p, keyOnDevices: p.keyOnDevices.filter((d) => d !== me) });
  };

  return (
    <li className="ak-settings__card">
      <details open={needsKey}>
        <summary className="ak-settings__summary">
          <span className="ak-provider__text">
            <span className="ak-settings__card-title">{p.label}</span>
            {providerInfo && <span className="ak-settings__hint">{providerInfo}</span>}
            {/* The default provider's destination is already shown alongside its selector. */}
            {!isDefault && mod && <span className="ak-provider__egress">{mod.egressText(p, "default")}</span>}
          </span>
          <IconChevronDown />
        </summary>
        {info.needsKey && (
          <>
            <Row
              label="API key"
              htmlFor={`key-${p.profileId}`}
              hint={
                hasKey
                  ? keys.isRemembered(p.profileId)
                    ? "Stored in this browser, encrypted with a key that cannot be exported."
                    : "Held in memory for this session only."
                  : elsewhere > 0
                    ? `Key not set on this device. It is on ${elsewhere} other device${elsewhere === 1 ? "" : "s"}.`
                    : "Key not set on this device."
              }
            >
              <input
                id={`key-${p.profileId}`}
                className="ak-input ak-input--mono"
                type="password"
                autoComplete="off"
                placeholder={hasKey ? "••••••••" : "Paste your key"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </Row>
            <div className="ak-settings__actions">
              {keys.canRemember && (
                <label className="ak-check">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  Remember on this browser
                </label>
              )}
              <Button size="sm" disabled={!key.trim()} onClick={() => void saveKey()}>
                Save key
              </Button>
              {hasKey && (
                <Button size="sm" variant="ghost" onClick={() => void removeKey()}>
                  Remove key
                </Button>
              )}
            </div>
          </>
        )}
        {p.kind !== "akatsuki" && (
          <div className="ak-settings__models">
            {(["default", "fast", "transcription"] as const)
              .filter((tier) => tier !== "transcription" || supportsDictation(p.kind))
              .map((tier) => (
                <Row
                  key={tier}
                  label={tier === "default" ? "Model" : tier === "fast" ? "Fast model" : "Dictation model"}
                  htmlFor={`m-${tier}-${p.profileId}`}
                  hint={
                    tier === "fast"
                      ? "Triage and search."
                      : tier === "transcription"
                        ? "OpenAI or a Whisper server."
                        : undefined
                  }
                >
                  <input
                    id={`m-${tier}-${p.profileId}`}
                    className="ak-input ak-input--mono"
                    value={models[tier] ?? ""}
                    placeholder={
                      mod?.tableModel(tier, p.kind) ?? (tier === "transcription" ? "whisper-1" : "required")
                    }
                    onChange={(e) => setModels({ ...models, [tier]: e.target.value || undefined })}
                    onBlur={() => {
                      const clean = Object.fromEntries(
                        Object.entries(models)
                          .filter(([, v]) => typeof v === "string" && v.trim())
                          .map(([k, v]) => [k, (v as string).trim()]),
                      );
                      if (JSON.stringify(clean) !== JSON.stringify(p.models))
                        onChange({ ...p, models: clean });
                    }}
                  />
                </Row>
              ))}
          </div>
        )}
        <div className="ak-settings__actions">
          <Button
            size="sm"
            loading={testing}
            onClick={async () => {
              setTesting(true);
              setTest(await testConnection(p, keys.get(p.profileId), backend.api));
              setTesting(false);
            }}
          >
            Test connection
          </Button>
          {test && (
            <span className={test.ok ? "ak-settings__ok" : "ak-compose__error"} role="status">
              {test.detail}
            </span>
          )}
          <span className="ak-compose__spacer" />
          <Button size="sm" variant="ghost" onClick={onRemove}>
            Remove provider
          </Button>
        </div>
      </details>
    </li>
  );
}

function RoutesTable({ onSave }: { onSave: (routes: Route[]) => void }) {
  const ai = useAi();
  const s = ai.settings;
  const routeFor = (f: string) => s.routes.find((r) => r.feature === f);
  const set = (feature: Route["feature"], profileId: string, model?: string) => {
    const rest = s.routes.filter((r) => r.feature !== feature);
    if (!profileId) return onSave(rest);
    onSave([...rest, { feature, profileId, enabled: true, ...(model?.trim() && { model: model.trim() }) }]);
  };
  const row = (id: Route["feature"], label: string) => {
    const route = routeFor(id);
    const provider = s.profiles.find((p) => p.profileId === route?.profileId);
    const isDefault = id === "default";
    const egress = ai.egress(id);
    return (
      <tr key={id}>
        <th scope="row">
          {isDefault ? "Default provider" : label} {egress && <span className="ak-egress">{egress}</span>}
        </th>
        <td>
          <div className="ak-routes__controls">
            <select
              className="ak-input ak-input--select"
              aria-label={`${label} provider`}
              value={route?.profileId ?? ""}
              onChange={(e) => set(id, e.target.value, route?.model)}
            >
              <option value="">{isDefault ? "Off" : "Use default"}</option>
              {s.profiles
                .filter((p) => id !== "dictation" || supportsDictation(p.kind))
                .map((p) => (
                  <option key={p.profileId} value={p.profileId}>
                    {p.label}
                  </option>
                ))}
            </select>
            {route && provider && provider.kind !== "akatsuki" && (
              <input
                key={route.profileId}
                className="ak-input ak-input--mono"
                aria-label={`${label} model`}
                defaultValue={route.model ?? ""}
                placeholder="Override model"
                onBlur={(e) =>
                  e.target.value.trim() !== (route.model ?? "") && set(id, route.profileId, e.target.value)
                }
              />
            )}
          </div>
        </td>
      </tr>
    );
  };

  const overrides = FEATURES.filter((feature) => routeFor(feature.id)?.enabled).length;
  return (
    <div className="ak-routes">
      <table aria-label="Default AI provider">
        <tbody>{row("default", "Default")}</tbody>
      </table>
      <details className="ak-settings__option">
        <summary className="ak-settings__summary">
          Customize by feature{overrides > 0 && ` (${overrides})`}
          <IconChevronDown />
        </summary>
        <table aria-label="AI providers by feature">
          <tbody>{FEATURES.map(({ id, label }) => row(id, label))}</tbody>
        </table>
      </details>
    </div>
  );
}
