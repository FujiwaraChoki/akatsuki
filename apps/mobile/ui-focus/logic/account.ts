// A mailbox in words: how it is doing, who provides it, how far back its mail is kept here.
import type { AccountView } from "../../src/state/mail";
import { type BillingLike, type EntitlementLike, planStatus } from "../../src/vm/plan";
import { dayOf } from "./mail";

export function accountState(status: AccountView["status"]): { line: string; alert?: boolean } {
  switch (status) {
    case "connecting":
      return { line: "Connecting" };
    case "initial_sync":
      return { line: "Fetching your newest mail" };
    case "live":
      return { line: "Up to date" };
    case "degraded":
      return { line: "Up to date, with some delays" };
    case "reauth_required":
      return { line: "Needs you to sign in again", alert: true };
    case "paused":
      return { line: "Paused" };
    case "removing":
      return { line: "Being removed" };
  }
}

export const providerName = (p: AccountView["provider"]): string =>
  p === "gmail" ? "Gmail" : p === "graph" ? "Outlook" : "your provider";
export const oauthOf = (p: AccountView["provider"]): "google" | "microsoft" | null =>
  p === "gmail" ? "google" : p === "graph" ? "microsoft" : null;

const DAY = 86_400_000;
export type History = "90d" | "1y" | "all";
type Kept = Pick<AccountView, "backfillHorizonAt" | "createdAt">;

export const historyOf = (a: Kept): History =>
  a.backfillHorizonAt === 0 ? "all" : a.createdAt - a.backfillHorizonAt >= 300 * DAY ? "1y" : "90d";
export const horizonAt = (h: History, a: Kept): number =>
  h === "all" ? 0 : a.createdAt - (h === "1y" ? 365 : 90) * DAY;

/** The plan as it stands. The app sells nothing, so there is never a price or a way to buy one here. */
export function planWords(
  ent: EntitlementLike | undefined,
  billing: BillingLike | undefined,
  now: number,
  timeZone: string,
): { title: string; detail?: string } {
  const { title, detail } = planStatus(ent, billing, now, timeZone);
  const on = (at: number | undefined) => (at ? dayOf(at, now, timeZone).title : null);
  if (ent?.state === "trialing") {
    const end = on(billing?.trialEnd ?? ent.until);
    return { title, ...(end && { detail: `The trial ends: ${end}.` }) };
  }
  if (ent?.state === "active") {
    const end = on(billing?.currentPeriodEnd);
    if (billing?.cancelAtPeriodEnd) return { title, detail: end ? `It ends: ${end}.` : "It will not renew." };
    return { title, ...(end && { detail: `Next renewal: ${end}.` }) };
  }
  return { title, ...(detail && { detail }) };
}
