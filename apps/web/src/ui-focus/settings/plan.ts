// The plan, said once: used by Settings and by the first step of a hosted account.
import { dayAndMonth } from "@akatsuki/pilot";
import { errorMessage, useToast } from "@akatsuki/ui";
import { useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import type { BillingInfo } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { tillyVisitorId } from "../../settings/sections/Billing.tsx";

export const PRICE = "$20 a month";
export const TRIAL = "14 days free";

export function returnedFromCheckout(): boolean {
  const q = new URLSearchParams(window.location.search);
  return q.has("session_id") || q.get("checkout") === "done";
}

/** Opens Stripe's page (to pay, or to manage the plan) and leaves the app; comes back only when that failed. */
export function usePlanActions() {
  const { api } = useBackend();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const go = async (kind: "checkout" | "portal") => {
    setBusy(true);
    try {
      const visitorId = kind === "checkout" ? tillyVisitorId() : undefined;
      const { url } =
        kind === "checkout" ? await api.checkout(visitorId ? { visitorId } : {}) : await api.portal();
      window.location.assign(url);
    } catch (e) {
      toast({
        title:
          codeOf(e) === "already_subscribed"
            ? "You already have a subscription. Manage it instead"
            : `The payment page did not open. ${errorMessage(e)}`,
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  };
  return { go, busy, configured: api.configured };
}

export function planWords(
  { entitlement: e, billing: b }: BillingInfo,
  tz: string,
): { title: string; text: string } {
  const on = (at: number) => dayAndMonth(at, Date.now(), tz);
  switch (e.state) {
    case "selfhost":
      return { title: "Your own server", text: "It runs without a plan. Everything is included." };
    case "trialing":
      return {
        title: "Pro, on trial",
        text: b.trialEnd
          ? `Free until ${on(b.trialEnd)}. ${b.cancelAtPeriodEnd ? "Then it ends." : `Then ${PRICE}.`}`
          : "The trial is running.",
      };
    case "active":
      return {
        title: "Pro",
        text: !b.currentPeriodEnd
          ? `${PRICE}.`
          : b.cancelAtPeriodEnd
            ? `Ends on ${on(b.currentPeriodEnd)} and does not renew.`
            : `${PRICE}. Renews on ${on(b.currentPeriodEnd)}.`,
      };
    case "grace":
      return {
        title: "The last payment failed",
        text: "Update your card. Akatsuki keeps working for seven days.",
      };
    case "lapsed":
      return {
        title: "Your plan has ended",
        text: "New mail is not fetched. Your mail is still with your provider, and Akatsuki deletes its copy of your subjects and previews 30 days after the end.",
      };
    default:
      return {
        title: "No plan yet",
        text: b.trialUsedAt !== undefined ? `Pro is ${PRICE}.` : `${TRIAL}, then ${PRICE}.`,
      };
  }
}
