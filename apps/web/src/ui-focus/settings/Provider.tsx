// A provider with your own key, or a model on this computer: address, key, models and a test. Keys never leave this
// browser; the settings that sync only say on which devices there is one.
import { useState } from "react";
import { type KeyStore, keyStore } from "../../ai/keyStore.ts";
import { type AiModule, useAiModule } from "../../ai/module.ts";
import type { AiSettingsView } from "../../backend/types.ts";
import { deviceId } from "../../lib/ids.ts";
import { type TestResult, testConnection } from "../../settings/aiTest.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { RowChoice, RowField } from "../kit/Rows.tsx";
import { Form } from "./parts.tsx";

export type Profile = AiSettingsView["profiles"][number];
export type Kind = Profile["kind"];

interface KindInfo {
  kind: Kind;
  label: string;
  text: string;
  key?: boolean;
  model?: boolean;
  hears?: boolean;
}

export const providerKinds: readonly KindInfo[] = [
  {
    kind: "akatsuki",
    label: "Akatsuki AI",
    text: "Part of your plan. What it reads is not stored and not used for training.",
  },
  {
    kind: "ollama",
    label: "Ollama",
    text: "Runs on this computer. Your mail does not leave it.",
    model: true,
  },
  {
    kind: "openai_compatible",
    label: "Your own server",
    text: "LM Studio, llama.cpp, vLLM, a Whisper server or anything else that speaks OpenAI’s language.",
    model: true,
    hears: true,
  },
  {
    kind: "anthropic",
    label: "Anthropic",
    text: "With your own API key. Anthropic’s terms apply to what is sent.",
    key: true,
  },
  {
    kind: "openai",
    label: "OpenAI",
    text: "With your own API key, also for dictation. OpenAI’s terms apply to what is sent.",
    key: true,
    model: true,
    hears: true,
  },
  {
    kind: "google",
    label: "Google",
    text: "With your key from Google AI Studio. Google’s terms apply to what is sent.",
    key: true,
    model: true,
  },
  {
    kind: "openrouter",
    label: "OpenRouter",
    text: "With your own API key. Akatsuki asks for providers that store nothing.",
    key: true,
  },
  {
    kind: "gateway",
    label: "Vercel AI Gateway",
    text: "With your own API key. The gateway passes it on to the model you choose.",
    key: true,
  },
];
const infoOf = (k: Kind) => providerKinds.find((x) => x.kind === k)!;

export function providerLine(p: Profile, mod: AiModule | null): string {
  if (infoOf(p.kind).key && !keyStore().has(p.profileId)) {
    const elsewhere = p.keyOnDevices.some((d) => d !== deviceId());
    return elsewhere ? "Its key is on another device, not on this one" : "Its key is missing";
  }
  return mod?.egressText(p, "default") ?? "";
}

/** Plain http to another machine is refused by the browser when the app itself is on https. */
export function unreachable(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" && !/^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(u.hostname);
  } catch {
    return false;
  }
}

async function keepKey(keys: KeyStore, p: Profile, key: string, keep: boolean): Promise<Profile> {
  if (!key.trim()) return p;
  await keys.set(p.profileId, key, keep);
  const on = new Set(p.keyOnDevices);
  if (keep) on.add(deviceId());
  else on.delete(deviceId());
  return { ...p, keyOnDevices: [...on] };
}

const TIERS = [
  { id: "default", label: "Model" },
  { id: "fast", label: "Quick tasks" },
  { id: "transcription", label: "Dictation" },
] as const;

export function ProviderForm({
  kind,
  profile,
  onSave,
  onRemove,
  onClose,
}: {
  kind: Kind;
  /** Missing while it is being added. */
  profile?: Profile;
  onSave: (p: Profile) => Promise<void>;
  onRemove: (p: Profile) => Promise<void>;
  onClose: () => void;
}) {
  const { backend } = useMailbox();
  const mod = useAiModule();
  const keys = keyStore();
  const info = infoOf(kind);
  const [id] = useState(() => profile?.profileId ?? crypto.randomUUID());
  const [label, setLabel] = useState(profile?.label ?? info.label);
  const [url, setUrl] = useState(
    profile?.baseUrl ?? (kind === "openai_compatible" ? "http://localhost:1234/v1" : ""),
  );
  const [models, setModels] = useState<Profile["models"]>(profile?.models ?? {});
  const [key, setKey] = useState("");
  const has = keys.has(id);
  const [keep, setKeep] = useState(keys.canRemember && (!has || keys.isRemembered(id)));
  const [test, setTest] = useState<TestResult | "running" | null>(null);

  const problem = (): string | null => {
    if (kind === "openai_compatible" && !url.trim()) return "Write the address of the server.";
    const wrong = url.trim() && mod?.baseUrlProblem(url.trim());
    if (wrong) return `The address ${wrong}.`;
    if (info.model && !models.default?.trim() && !mod?.tableModel("default", kind)) return "Name a model.";
    return null;
  };
  const made = (): Profile => ({
    profileId: id,
    label: label.trim() || info.label,
    kind,
    ...(url.trim() && kind !== "akatsuki" && { baseUrl: url.trim().replace(/\/+$/, "") }),
    models: Object.fromEntries(
      Object.entries(models)
        .map(([k, v]) => [k, v?.trim()])
        .filter(([, v]) => v),
    ),
    keyOnDevices: profile?.keyOnDevices ?? [],
  });

  return (
    <Form
      onClose={onClose}
      save={profile ? "Save" : "Add"}
      onSave={async () => {
        const wrong = problem();
        if (wrong) return wrong;
        if (info.key && !key.trim() && !has) return "Paste your key.";
        await onSave(await keepKey(keys, made(), key, keep));
      }}
      aside={
        profile && (
          <TextAction
            onClick={() =>
              void onRemove(profile)
                .then(onClose)
                .catch(() => undefined)
            }
          >
            Remove
          </TextAction>
        )
      }
    >
      <p className="fo-dialog__text">{info.text}</p>
      {kind !== "akatsuki" && (
        <div className="fo-rows">
          {info.key && (
            <RowField
              data-autofocus
              label="Key"
              type="password"
              value={key}
              onText={setKey}
              placeholder={has ? "Saved. Paste another to replace it" : "Paste your key"}
            />
          )}
          {info.key && keys.canRemember && (key.trim() !== "" || !has) && (
            <RowChoice
              label="Keep it"
              value={keep ? "yes" : "no"}
              options={[
                { id: "yes", label: "In this browser" },
                { id: "no", label: "Until I close it" },
              ]}
              onPick={(v) => setKeep(v === "yes")}
            />
          )}
          <RowField
            label="Address"
            type="url"
            spellCheck={false}
            value={url}
            onText={setUrl}
            placeholder={
              kind === "ollama" ? "http://127.0.0.1:11434" : info.key ? "The usual one" : "https://"
            }
          />
          {TIERS.filter((t) => t.id !== "transcription" || info.hears).map((t) => (
            <RowField
              key={t.id}
              label={t.label}
              spellCheck={false}
              value={models[t.id] ?? ""}
              onText={(v) => setModels({ ...models, [t.id]: v })}
              placeholder={
                mod?.tableModel(t.id, kind) ??
                (t.id === "fast"
                  ? "The same"
                  : t.id === "transcription"
                    ? "whisper-1"
                    : kind === "ollama"
                      ? "llama3.2"
                      : "Its exact name")
              }
            />
          ))}
          <RowField label="Name here" value={label} onText={setLabel} maxLength={60} />
        </div>
      )}
      {unreachable(url) && (
        <p className="fo-form__note fo-soft">
          Browsers refuse plain http to another machine. Use https there, or run it on this computer.
        </p>
      )}
      <p className="fo-form__note fo-form__test">
        <TextAction
          underline
          ink
          disabled={test === "running"}
          onClick={async () => {
            const wrong = problem();
            if (wrong) return setTest({ ok: false, detail: wrong });
            setTest("running");
            setTest(await testConnection(made(), key.trim() || keys.get(id), backend.api));
          }}
        >
          {test === "running" ? "Asking" : "Try it"}
        </TextAction>
        <span role="status" className="fo-soft">
          {test && test !== "running" ? test.detail : ""}
        </span>
      </p>
    </Form>
  );
}
