// Leaving for Stripe and coming back.
import { errorMessage } from "@akatsuki/ui";
import { useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import { codeOf } from "../../components/ErrorState.tsx";
import { tillyVisitorId } from "../../settings/sections/Billing.tsx";

/** Stripe sent the person back; its confirmation may still be on the way. */
export const returnedFromStripe = (): boolean => {
  const p = new URLSearchParams(window.location.search);
  return p.has("session_id") || p.get("checkout") === "done";
};

export function useStripe() {
  const { api } = useBackend();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (to: "checkout" | "portal") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const visitorId = to === "checkout" ? tillyVisitorId() : undefined;
      const { url } =
        to === "checkout" ? await api.checkout(visitorId ? { visitorId } : {}) : await api.portal();
      window.location.assign(url);
    } catch (e) {
      setError(
        codeOf(e) === "already_subscribed"
          ? "You already have a subscription. Manage it instead."
          : `Billing could not be opened. ${errorMessage(e)}`,
      );
      setBusy(false);
    }
  };
  return { go, busy, error, configured: api.configured };
}
