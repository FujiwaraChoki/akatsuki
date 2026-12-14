import { senderName } from "@akatsuki/ai/sender";
import { Button, errorMessage, Heading } from "@akatsuki/ui";
import { type FormEvent, useState } from "react";
import { useMemory } from "../ai/memory.ts";
import { useAi } from "../ai/useAi.ts";
import { useBackend } from "../backend/context.tsx";

export function Profile({ onNext }: { onNext: () => void }) {
  const backend = useBackend();
  const me = backend.useMe();
  const m = backend.useMutations();
  const ai = useAi();
  const mem = useMemory(ai);
  const [name, setName] = useState(() => senderName(me?.name));
  const [about, setAbout] = useState<string>();
  const [voice, setVoice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = mem.memory ?? ai.ai?.EMPTY_MEMORY;
  const canEdit = current && (mem.status === "none" || mem.status === "ready");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const sender = senderName(name);
    if (!sender) return setError("Enter the name you use to sign emails.");
    setError("");
    setBusy(true);
    try {
      if (about !== undefined || voice !== undefined) {
        if (!canEdit || !ai.ai) throw new Error("Memory is unavailable. Try again in a moment.");
        const next = ai.ai.editMemory(current, {
          about: about ?? current.about,
          voice: voice ?? current.voice,
        });
        if ((next.about !== current.about || next.voice !== current.voice) && !(await mem.save(next)))
          throw new Error("Couldn’t save your writing preferences. Please try again.");
      }
      await m.updateProfile({ name: sender });
      onNext();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Heading level={1} variant="display" className="ak-onboarding__title ak-onboarding__title--step">
        Tell us about yourself.
      </Heading>
      <p className="ak-onboarding__lede">
        Use the name you sign emails with. If you turn on AI, your drafts and suggested replies will use these
        details.
      </p>
      <form onSubmit={submit}>
        <label className="ak-field__label" htmlFor="profile-name">
          Your name
        </label>
        <input
          id="profile-name"
          className="ak-input"
          autoComplete="name"
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
          // biome-ignore lint/a11y/noAutofocus: first field of a dedicated form page
          autoFocus
        />
        {mem.status === "waiting" ? (
          <p className="ak-onboarding__fine">
            Unlock Memory in Settings → AI to edit your background and writing style on this device.
          </p>
        ) : (
          <>
            <label className="ak-field__label" htmlFor="profile-about">
              About you (optional)
            </label>
            <textarea
              id="profile-about"
              className="ak-textarea"
              rows={2}
              maxLength={1200}
              placeholder="I run a design studio in Zurich and work with local businesses."
              value={about ?? current?.about ?? ""}
              onChange={(e) => setAbout(e.target.value)}
              disabled={!canEdit || busy}
            />
            <label className="ak-field__label" htmlFor="profile-voice">
              Writing style (optional)
            </label>
            <textarea
              id="profile-voice"
              className="ak-textarea"
              rows={2}
              maxLength={2000}
              placeholder="Keep it short and friendly. I usually sign off with “Thanks”."
              value={voice ?? current?.voice ?? ""}
              onChange={(e) => setVoice(e.target.value)}
              disabled={!canEdit || busy}
            />
            <p className="ak-onboarding__fine">
              Your name goes on your profile. The optional details sync in encrypted Memory. You can edit both
              in Settings → AI.
            </p>
          </>
        )}
        {error && (
          <p className="ak-onboarding__error" role="alert">
            {error}
          </p>
        )}
        <div className="ak-onboarding__actions">
          <Button type="submit" variant="brand" size="lg" loading={busy}>
            Continue
          </Button>
        </div>
      </form>
    </>
  );
}
