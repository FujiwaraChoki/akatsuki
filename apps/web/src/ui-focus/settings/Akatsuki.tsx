// Whether Akatsuki writes, when it reads, and who does the work. Before the consent this part is the consent itself.
import { errorMessage } from "@akatsuki/ui";
import { useState } from "react";
import { keyStore } from "../../ai/keyStore.ts";
import { useAiModule } from "../../ai/module.ts";
import type { AiSettingsPatch } from "../../backend/types.ts";
import { CONSENT_VERSION, managedProfile, turnOn, withDefault } from "../data/consent.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { ConsentText } from "../enter/Setup.tsx";
import { Button, TextAction } from "../kit/controls.tsx";
import { Dialog, Menu } from "../kit/Layer.tsx";
import { type Kind, type Profile, ProviderForm, providerKinds, providerLine } from "./Provider.tsx";
import { Ask, Choice, Form, Part, Thing, useTell } from "./parts.tsx";

type Writes = "ahead" | "asked" | "never";

/** Saves a part of the AI settings, after the same check the server makes. Throws what is wrong. */
export function useSaveAi() {
  const { ai, m } = useMailbox();
  const mod = useAiModule();
  return async (patch: AiSettingsPatch) => {
    const next: Record<string, unknown> = { ...ai.settings, ...patch };
    if (next.voiceProfile == null) delete next.voiceProfile;
    const checked = mod?.zAiSettings.safeParse(next);
    if (checked && !checked.success)
      throw new Error(checked.error.issues[0]?.message ?? "These settings do not fit together.");
    await m.saveAiSettings(patch);
  };
}

export function Akatsuki() {
  const mb = useMailbox();
  const { ai } = mb;
  const tell = useTell();
  const save = useSaveAi();
  const mod = useAiModule();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<null | "tasks" | { kind: Kind } | { profile: Profile }>(null);
  const close = () => setOpen(null);
  if (ai.view === undefined) return null;
  const s = ai.settings;
  const { consent, profiles } = s;

  if (consent.grantedAt === undefined)
    return (
      <Part
        id="akatsuki"
        title="Akatsuki is off"
        lead="You write every answer yourself, and nothing is read."
      >
        <div className="fo-prose">
          <ConsentText managed={ai.managedAi} />
        </div>
        <p className="fo-part__go">
          <Button
            held={busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              await turnOn(mb, { autoTriage: true });
              setBusy(false);
            }}
          >
            Let Akatsuki write first drafts
          </Button>
        </p>
      </Part>
    );

  const writes: Writes =
    (consent.version ?? 0) >= CONSENT_VERSION && consent.proactive !== false ? "ahead" : "asked";
  const setWrites = (to: Writes) => {
    if (to === "never")
      return tell(
        save({ consent: { autoTriage: false, syncVoiceProfile: consent.syncVoiceProfile } }),
        "Akatsuki is off",
      );
    return tell(save({ consent: { ...consent, version: CONSENT_VERSION, proactive: to === "ahead" } }));
  };
  const writer = s.routes.find((r) => r.feature === "default" && r.enabled)?.profileId ?? null;
  const managed = profiles.some((p) => p.kind === "akatsuki");
  const writers = [
    ...profiles.map((p) => ({ id: p.profileId, label: p.label })),
    ...(ai.managedAi && !managed ? [{ id: "managed", label: "Akatsuki AI" }] : []),
  ];
  const kinds = providerKinds.filter((k) => k.kind !== "akatsuki");
  const others = s.routes.filter((r) => r.feature !== "default" && r.enabled).length;
  const pickWriter = (id: string) => {
    if (id !== "managed") return tell(save({ routes: withDefault(s, id) }));
    const p = managedProfile();
    return tell(save({ profiles: [...profiles, p], routes: withDefault(s, p.profileId) }));
  };
  const put = async (p: Profile) => {
    const known = profiles.some((x) => x.profileId === p.profileId);
    await save({
      profiles: known ? profiles.map((x) => (x.profileId === p.profileId ? p : x)) : [...profiles, p],
      routes: writer ? s.routes : withDefault(s, p.profileId),
    });
  };
  const remove = async (p: Profile) => {
    const rest = profiles.filter((x) => x.profileId !== p.profileId);
    const routes = s.routes.filter((r) => r.profileId !== p.profileId);
    const next = rest[0];
    await save({
      profiles: rest,
      routes: p.profileId === writer && next ? withDefault({ ...s, routes }, next.profileId) : routes,
    });
    await keyStore().remove(p.profileId);
  };

  return (
    <Part id="akatsuki" title="Akatsuki">
      {writer && (
        <>
          <Ask
            q="When does Akatsuki write a first draft?"
            note={
              writes === "ahead"
                ? "It reads the conversations that need an answer, and the ones you open. Newsletters and other automatic mail are left out."
                : "It reads a conversation when you press Write it for me."
            }
          >
            <Choice<Writes>
              label="First drafts"
              value={writes}
              options={[
                { id: "ahead", label: "Ahead of time" },
                { id: "asked", label: "When I ask" },
                { id: "never", label: "Never, turn Akatsuki off" },
              ]}
              onPick={setWrites}
            />
          </Ask>
          <Ask
            q="Does it find out who waits for an answer?"
            note="For this it sees the sender, the subject and the preview of new mail."
          >
            <Choice
              label="Sorting new mail"
              value={consent.autoTriage ? "yes" : "no"}
              options={[
                { id: "yes", label: "Yes" },
                { id: "no", label: "No" },
              ]}
              onPick={(v) => tell(save({ consent: { ...consent, autoTriage: v === "yes" } }))}
            />
          </Ask>
        </>
      )}
      <Ask
        q="Who does the writing?"
        note={
          writer
            ? ai.egress("default")?.concat(".")
            : "Until somebody does, nothing is read and nothing is written."
        }
      >
        {writers.length > 0 ? (
          <Choice label="Who writes" value={writer} none="Nobody yet" options={writers} onPick={pickWriter} />
        ) : (
          <span className="fo-soft">Nobody yet</span>
        )}
      </Ask>
      {profiles.some((p) => p.kind !== "akatsuki") && (
        <ul className="fo-things">
          {profiles.map((p) => (
            <Thing
              key={p.profileId}
              title={p.label}
              line={providerLine(p, mod)}
              onOpen={() => setOpen({ profile: p })}
            />
          ))}
        </ul>
      )}
      <p className="fo-part__acts">
        {profiles.length < 10 && (
          <Menu
            label="Use another provider"
            entries={kinds.map((k) => ({
              label: k.label,
              hint: k.kind === "ollama" ? "Stays here" : undefined,
              onSelect: () => setOpen({ kind: k.kind }),
            }))}
            trigger={(p) => (
              <button type="button" className="fo-text" {...p}>
                <span className="fo-text__label">Use your own key or a local model</span>
              </button>
            )}
          />
        )}
        {profiles.length > 1 && (
          <TextAction aria-haspopup="dialog" onClick={() => setOpen("tasks")}>
            {others > 0
              ? `${others} ${others === 1 ? "task goes" : "tasks go"} elsewhere`
              : "Share out the tasks"}
          </TextAction>
        )}
      </p>

      <Dialog
        open={open !== null && open !== "tasks"}
        onClose={close}
        title={
          open === null || open === "tasks"
            ? ""
            : "kind" in open
              ? `Use ${providerKinds.find((k) => k.kind === open.kind)!.label}`
              : open.profile.label
        }
      >
        {open && open !== "tasks" && (
          <ProviderForm
            kind={"kind" in open ? open.kind : open.profile.kind}
            profile={"profile" in open ? open.profile : undefined}
            onClose={close}
            onSave={put}
            onRemove={remove}
          />
        )}
      </Dialog>
      <Dialog open={open === "tasks"} onClose={close} title="Who does what">
        <Tasks onClose={close} />
      </Dialog>
    </Part>
  );
}

const TASKS = [
  { id: "thread_brief", label: "Reading conversations" },
  { id: "write", label: "Writing" },
  { id: "rewrite", label: "Changing a text" },
  { id: "triage", label: "Finding out who waits" },
  { id: "brief", label: "The morning overview" },
  { id: "nl_search", label: "Search" },
  { id: "learn", label: "Learning from sent mail" },
  { id: "dictation", label: "Dictation" },
] as const;
const HEARS = ["akatsuki", "openai", "openai_compatible"];
const SAME = "same";

function Tasks({ onClose }: { onClose: () => void }) {
  const { ai } = useMailbox();
  const save = useSaveAi();
  const { profiles } = ai.settings;
  const [routes, setRoutes] = useState(ai.settings.routes);
  const route = (id: string) => routes.find((r) => r.feature === id && r.enabled);
  const set = (feature: (typeof TASKS)[number]["id"], profileId: string, model?: string) => {
    const rest = routes.filter((r) => r.feature !== feature);
    setRoutes(
      profileId === SAME ? rest : [...rest, { feature, profileId, enabled: true, ...(model && { model }) }],
    );
  };
  return (
    <Form
      onClose={onClose}
      onSave={async () => {
        try {
          await save({
            routes: routes.map(({ model, ...r }) => ({
              ...r,
              ...(model?.trim() && { model: model.trim() }),
            })),
          });
        } catch (e) {
          return errorMessage(e);
        }
      }}
    >
      <div className="fo-rows fo-tasks">
        {TASKS.map((t) => {
          const r = route(t.id);
          const p = profiles.find((x) => x.profileId === r?.profileId);
          return (
            <div key={t.id} className="fo-row">
              <span className="fo-row__label">{t.label}</span>
              {r && p && p.kind !== "akatsuki" && (
                <input
                  className="fo-field"
                  aria-label={`Model for ${t.label.toLowerCase()}`}
                  placeholder="Its usual model"
                  autoComplete="off"
                  spellCheck={false}
                  value={r.model ?? ""}
                  onChange={(e) => set(t.id, r.profileId, e.target.value)}
                />
              )}
              <Choice
                label={t.label}
                value={r?.profileId ?? SAME}
                options={[
                  { id: SAME, label: "Same as the rest" },
                  ...profiles
                    .filter((x) => t.id !== "dictation" || HEARS.includes(x.kind))
                    .map((x) => ({ id: x.profileId, label: x.label })),
                ]}
                onPick={(id) => set(t.id, id)}
              />
            </div>
          );
        })}
      </div>
    </Form>
  );
}
