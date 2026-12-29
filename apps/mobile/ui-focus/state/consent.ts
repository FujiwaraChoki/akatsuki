// Whether Akatsuki writes: the permission, and with it the provider that does the work.
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { useCallback } from "react";
import { useAiEnv } from "../../src/lib/ai";
import { newClientId } from "../../src/lib/ids";
import { consentAfterToggle, defaultProfile } from "../../src/vm/aiSettings";

export function useWriting() {
  const ai = useAiEnv();
  const save = useMutation(api.ai.saveSettings);
  const { settings, managedAi } = ai;
  const profile = defaultProfile(settings);
  // Nobody does the work: with Akatsuki's own AI in the plan that is the one, else Settings asks.
  const known = settings.profiles.find((p) => p.kind === "akatsuki");
  const managed = !profile && managedAi;

  /** Gives the permission. New mail is sorted from then on, which finds out who waits for an answer. */
  const turnOn = useCallback(async () => {
    const own = {
      profileId: newClientId(),
      label: "Akatsuki AI",
      kind: "akatsuki" as const,
      models: {},
      keyOnDevices: [],
    };
    await save({
      ...(managed && {
        ...(!known && { profiles: [...settings.profiles, own] }),
        routes: [
          ...settings.routes.filter((r) => r.feature !== "default"),
          { feature: "default" as const, profileId: (known ?? own).profileId, enabled: true },
        ],
      }),
      consent: { ...consentAfterToggle(settings.consent, true, Date.now()), autoTriage: true },
    });
  }, [save, settings, managed, known]);

  const turnOff = useCallback(
    () => save({ consent: consentAfterToggle(settings.consent, false, Date.now()) }),
    [save, settings.consent],
  );

  return {
    ai,
    /** The permission was given (perhaps for an older text), and somebody does the work. */
    on: settings.consent.grantedAt !== undefined && !!profile,
    /** Mail is read by Akatsuki's own service, or will be once this is on. */
    managed: profile ? profile.kind === "akatsuki" : managed,
    /** There is a provider, or there will be one with the permission. */
    provided: !!profile || managed,
    turnOn,
    turnOff,
  };
}
