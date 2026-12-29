// Turning Akatsuki on: the consent, and the managed provider when the person has chosen none yet.
import { errorMessage } from "@akatsuki/ui";
import type { UseAi } from "../../ai/useAi.ts";
import type { Mutations } from "../../backend/types.ts";
import type { Mailbox } from "./mailbox.tsx";

/** Must match packages/ai `PROACTIVE_CONSENT_VERSION`: from here on conversations may be read ahead. */
export const CONSENT_VERSION = 2;

type Settings = UseAi["settings"];

/** The settings with `profileId` as the provider for everything that has none of its own. */
export function withDefault(s: Settings, profileId: string): Settings["routes"] {
  return [
    ...s.routes.filter((r) => r.feature !== "default"),
    { feature: "default" as const, profileId, enabled: true },
  ];
}

export const managedProfile = (): Settings["profiles"][number] => ({
  profileId: crypto.randomUUID(),
  label: "Akatsuki AI",
  kind: "akatsuki",
  models: {},
  keyOnDevices: [],
});

export async function turnOn(
  { ai, m, toast }: { ai: UseAi; m: Mutations; toast: Mailbox["toast"] },
  extra: Partial<Settings["consent"]> = {},
): Promise<boolean> {
  const s = ai.settings;
  const profiles = s.profiles.length === 0 && ai.managedAi ? [managedProfile()] : s.profiles;
  const first = profiles[0];
  const routed = s.routes.some((r) => r.feature === "default" && r.enabled);
  try {
    await m.saveAiSettings({
      profiles,
      routes: first && !routed ? withDefault(s, first.profileId) : s.routes,
      consent: {
        ...s.consent,
        ...extra,
        grantedAt: Date.now(),
        version: CONSENT_VERSION,
        proactive: true,
      },
    });
    return true;
  } catch (e) {
    toast({ title: `Akatsuki stays off. ${errorMessage(e)}`, tone: "error" });
    return false;
  }
}
