// Turning Akatsuki on: the consent, and the managed provider when the person has none yet.
import { errorMessage } from "@akatsuki/ui";
import type { UseAi } from "../../ai/useAi.ts";
import type { Mutations } from "../../backend/types.ts";
import { notify } from "../kit/notices.tsx";

/** Must match packages/ai `PROACTIVE_CONSENT_VERSION`: from here on conversations may be read ahead. */
export const CONSENT_VERSION = 2;

export async function turnOn(ai: UseAi, m: Mutations): Promise<boolean> {
  const s = ai.settings;
  let { profiles, routes } = s;
  if (profiles.length === 0 && ai.managedAi)
    profiles = [
      {
        profileId: crypto.randomUUID(),
        label: "Akatsuki AI",
        kind: "akatsuki",
        models: {},
        keyOnDevices: [],
      },
    ];
  const first = profiles[0];
  if (first && !routes.some((r) => r.feature === "default" && r.enabled))
    routes = [
      ...routes.filter((r) => r.feature !== "default"),
      { feature: "default", profileId: first.profileId, enabled: true },
    ];
  try {
    await m.saveAiSettings({
      profiles,
      routes,
      consent: { ...s.consent, grantedAt: Date.now(), version: CONSENT_VERSION, proactive: true },
    });
    return true;
  } catch (e) {
    notify({ title: errorMessage(e), tone: "error" });
    return false;
  }
}
