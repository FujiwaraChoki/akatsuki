// Whether Akatsuki writes here, why not, and how to turn it on. With AI off the page is a complete mail client; this
// is the one line that offers it.
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { useCallback } from "react";
import { type AiStatus, aiStatusText, useAiEnv } from "../../src/lib/ai";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { newUuidV4 } from "../../src/lib/ids";
import { useMail } from "../../src/state/mail";
import { showToast } from "../../src/state/toasts";
import {
  consentAfterToggle,
  defaultProfile,
  newDraft,
  profileFromDraft,
  upsertProfile,
} from "../../src/vm/aiSettings";
import { termsFor } from "./consentTerms";

export interface AiChoice {
  status: AiStatus;
  /** The offer, as one word or two; null when it cannot be turned on from here. */
  offer: string | null;
  /** Why nothing is written, for a person. */
  why: string | null;
  /** What turning it on means: what leaves the phone, and where to. */
  terms: string;
  /** Nothing can write here until a provider is chosen in Settings. */
  needsProvider: boolean;
  /** Resolves to true once it is on. */
  turnOn(): Promise<boolean>;
}

export function useAiChoice(): AiChoice {
  const ai = useAiEnv();
  const save = useMutation(api.ai.saveSettings);
  const status = ai.quickStatus("brief");
  const { managedAi } = useMail().me?.entitlement ?? { managedAi: false };
  const { settings } = ai;
  const { consent } = settings;
  const own = defaultProfile(settings);
  const profile = own ?? { kind: "akatsuki" as const };
  const needsProvider = ai.loaded && !own && !managedAi;
  const turnOn = useCallback(async () => {
    try {
      // A new account has no provider yet: with Pro it is Akatsuki's own.
      const first =
        !own && managedAi
          ? upsertProfile(settings, profileFromDraft(newDraft(newUuidV4(), "akatsuki")), true)
          : {};
      await save({ ...first, consent: consentAfterToggle(consent, true, Date.now()) });
      haptics.success();
      return true;
    } catch (e) {
      showToast({ id: "ai", text: errorText(e), tone: "error" });
      return false;
    }
  }, [save, consent, own, managedAi, settings]);
  return {
    status,
    offer:
      !needsProvider && (status === "consent" || (status === "off" && consent.grantedAt === undefined))
        ? "Turn it on"
        : null,
    why:
      status === "ready" || status === "loading"
        ? null
        : status === "consent" || consent.grantedAt === undefined
          ? "Akatsuki does not read your mail yet."
          : status === "off"
            ? "Akatsuki is off for this page."
            : aiStatusText(status),
    terms: termsFor(profile),
    needsProvider,
    turnOn,
  };
}
