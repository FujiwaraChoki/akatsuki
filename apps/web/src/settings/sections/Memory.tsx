// Settings, AI: Memory (ARCHITECTURE §12.8). What Akatsuki remembers about the user (who they are, how they
// write, their people), built from their own sent mail and synced between their devices end-to-end encrypted.
// Everything here is readable, editable and removable; a new device gets the key from one that holds it (the
// user compares a short code) or from the recovery code.
import type { Memory } from "@akatsuki/ai";
import { Button, errorMessage, useToast } from "@akatsuki/ui";
import { useEffect, useState } from "react";
import { useMemory } from "../../ai/memory.ts";
import type { UseAi } from "../../ai/useAi.ts";
import { Row, Section } from "../ui.tsx";

const EMPTY: Memory = { v: 1, about: "", voice: "", people: [], facts: [], learnedAt: 0, seenUntil: 0 };

export function MemorySection({ ai }: { ai: UseAi }) {
  const mem = useMemory(ai);
  const { toast } = useToast();
  const current = mem.memory ?? EMPTY;
  const [about, setAbout] = useState(current.about);
  const [voice, setVoice] = useState(current.voice);
  const [confirm, setConfirm] = useState<null | "forget" | "reset">(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What another device learned (or this one, in the background) replaces the fields.
  useEffect(() => {
    setAbout(current.about);
    setVoice(current.voice);
  }, [current.about, current.voice]);

  const guard = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await work();
      if (done) toast({ title: done });
    } catch (e) {
      toast({ title: errorMessage(e), tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const save = (next: Memory, done?: string) =>
    guard(async () => {
      if (!(await mem.save(next))) throw new Error("This device cannot save the memory yet.");
    }, done);

  if (mem.status === "loading") return null;
  const description =
    "What Akatsuki remembers about you, learned from mail you sent: who you are, how you write and who you write to. It is used to prepare conversations and drafts. It is encrypted on your devices before it syncs (ML-KEM-768 with X25519, XChaCha20-Poly1305); Akatsuki's servers hold only ciphertext.";

  if (mem.status === "waiting")
    return (
      <Section title="Memory" description={description}>
        <p className="ak-settings__hint">
          Your memory is on your other devices, and this one does not have its key yet. Open Akatsuki on a
          device that has it, go to Settings, AI, and approve this device. Check that it shows this code:
        </p>
        <p className="ak-memory__code" data-testid="vault-code">
          {mem.fingerprint}
        </p>
        <Row label="Recovery code" htmlFor="vault-recovery" hint="Or enter the recovery code you saved.">
          <input
            id="vault-recovery"
            className="ak-input ak-input--mono"
            value={code}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setCode(e.target.value)}
          />
        </Row>
        <div className="ak-settings__actions">
          <Button
            size="sm"
            variant="primary"
            disabled={!code.trim() || busy}
            onClick={() =>
              void guard(() => mem.join(code).then(() => setCode("")), "This device has your memory.")
            }
          >
            Use recovery code
          </Button>
          {confirm === "reset" ? (
            <>
              <span className="ak-settings__hint">
                The memory on your other devices is deleted and cannot be brought back.
              </span>
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void guard(() => mem.startOver().then(() => setConfirm(null)), "Started a new memory.")
                }
              >
                Delete it and start over
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirm("reset")}>
              Start over on this device
            </Button>
          )}
        </div>
      </Section>
    );

  const dirty = about !== current.about || voice !== current.voice;
  return (
    <Section title="Memory" description={description}>
      {mem.waiting.map((d) => (
        <div key={d.deviceId} className="ak-settings__row">
          <div className="ak-settings__row-text">
            <span className="ak-settings__row-label">{d.name} wants your memory</span>
            <p className="ak-settings__hint">
              Approve only if that device shows this code:{" "}
              <span className="ak-memory__code">{d.fingerprint}</span>
            </p>
          </div>
          <div className="ak-settings__actions">
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => void guard(() => mem.approve(d), `${d.name} now has your memory.`)}
            >
              Approve
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void guard(() => mem.dismissDevice(d.deviceId))}>
              Dismiss
            </Button>
          </div>
        </div>
      ))}

      <label className="ak-settings__row-label" htmlFor="memory-about">
        About you
      </label>
      <textarea
        id="memory-about"
        className="ak-textarea"
        rows={3}
        maxLength={1200}
        value={about}
        onChange={(e) => setAbout(e.target.value)}
        placeholder="Nothing yet. Akatsuki fills this in from mail you send, or write it yourself."
      />
      <label className="ak-settings__row-label" htmlFor="memory-voice">
        Writing style
      </label>
      <textarea
        id="memory-voice"
        className="ak-textarea"
        rows={4}
        maxLength={2000}
        value={voice}
        onChange={(e) => setVoice(e.target.value)}
        placeholder="Short, friendly sentences. Signs off with “Best”."
      />

      {current.people.length > 0 && (
        <>
          <h3 className="ak-settings__row-label">People</h3>
          <ul className="ak-memory__list" aria-label="People">
            {current.people.map((p) => (
              <li key={p.email}>
                <span className="ak-memory__item">
                  <span className="ak-memory__who">{p.email}</span> {p.note}
                </span>
                <button
                  type="button"
                  className="ak-textbutton"
                  aria-label={`Forget ${p.email}`}
                  onClick={() =>
                    void save({ ...current, people: current.people.filter((x) => x.email !== p.email) })
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {current.facts.length > 0 && (
        <>
          <h3 className="ak-settings__row-label">Things to remember</h3>
          <ul className="ak-memory__list" aria-label="Things to remember">
            {current.facts.map((f) => (
              <li key={f}>
                <span className="ak-memory__item">{f}</span>
                <button
                  type="button"
                  className="ak-textbutton"
                  aria-label={`Forget: ${f}`}
                  onClick={() => void save({ ...current, facts: current.facts.filter((x) => x !== f) })}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="ak-settings__actions">
        <Button
          variant="primary"
          size="sm"
          disabled={!dirty || busy}
          onClick={() => void save({ ...current, about: about.trim(), voice: voice.trim() }, "Memory saved.")}
        >
          Save
        </Button>
        <Button
          size="sm"
          loading={mem.learning}
          disabled={ai.status("learn") !== "ready" || busy}
          onClick={() =>
            void guard(async () => {
              const r = await mem.learnNow(true);
              toast({
                title:
                  r === "updated"
                    ? "Memory updated from your sent mail."
                    : r === "nothing"
                      ? "No sent mail to learn from yet."
                      : "Memory cannot be updated right now.",
              });
            })
          }
        >
          Update now
        </Button>
        {mem.status === "ready" && (
          <Button size="sm" variant="ghost" onClick={() => setRecovery(recovery ? null : mem.recoveryCode())}>
            {recovery ? "Hide recovery code" : "Show recovery code"}
          </Button>
        )}
        {confirm === "forget" ? (
          <>
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() =>
                void guard(async () => {
                  await mem.forget();
                  setConfirm(null);
                  setRecovery(null);
                }, "Akatsuki forgot everything about you.")
              }
            >
              Forget on every device
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
          </>
        ) : (
          mem.status === "ready" && (
            <Button size="sm" variant="ghost" onClick={() => setConfirm("forget")}>
              Forget everything
            </Button>
          )
        )}
      </div>
      {recovery && (
        <p className="ak-settings__hint">
          Keep this somewhere safe. It opens your memory on a new device when no other device is at hand, and
          it is the only copy outside your devices.
          <span className="ak-memory__code ak-memory__code--block" data-testid="recovery-code">
            {recovery}
          </span>
        </p>
      )}
      <p className="ak-egress">{ai.egress("learn") ?? ""}</p>
    </Section>
  );
}
