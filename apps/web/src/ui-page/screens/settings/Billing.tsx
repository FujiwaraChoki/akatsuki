// What Akatsuki costs, in a sentence, and the one thing to do about it. The payment pages are Stripe's.
import { useBackend } from "../../../backend/context.tsx";
import type { BillingInfo } from "../../../backend/types.ts";
import { fullDay } from "../../kit/text.ts";
import { Button, Word } from "../../kit/Word.tsx";
import { returnedFromStripe, useStripe } from "../../state/billing.ts";
import { useMail } from "../../state/mail.tsx";
import { Note, P } from "./parts.tsx";

const OPEN = new Set(["none", "canceled", "incomplete_expired"]);

/** Where the subscription stands. Amounts and terms are the ones of `describePlan`. */
export function planWords({ entitlement: e, billing: b }: BillingInfo, tz: string): string {
  const day = (ms: number) => fullDay(ms, tz);
  switch (e.state) {
    case "selfhost":
      return "This server is your own. Everything is included and nothing is billed.";
    case "trialing":
      return b.trialEnd
        ? b.cancelAtPeriodEnd
          ? `Your free trial ends on ${day(b.trialEnd)} and does not go on after that.`
          : `Akatsuki is free until ${day(b.trialEnd)}, then $20 a month.`
        : "Your free trial is running.";
    case "active":
      return b.currentPeriodEnd
        ? b.cancelAtPeriodEnd
          ? `You have Akatsuki until ${day(b.currentPeriodEnd)}. After that it ends.`
          : `You pay $20 a month. The next payment is on ${day(b.currentPeriodEnd)}.`
        : "You pay $20 a month.";
    case "grace":
      return "The last payment did not go through. Akatsuki keeps working for 7 days while you change your card.";
    case "lapsed":
      return "Your subscription has ended and no new mail is fetched. Your mail is safe with your provider; what Akatsuki knows of it is deleted 30 days after the end.";
    default:
      return b.trialUsedAt !== undefined
        ? "Akatsuki Pro is $20 a month."
        : "The first 14 days are free, then Akatsuki Pro is $20 a month.";
  }
}

const money = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

export function Billing() {
  const { tz } = useMail();
  const info = useBackend().useBilling();
  const { go, busy, error, configured } = useStripe();
  if (!info) return null;
  const selfhost = info.entitlement.state === "selfhost";
  const subscribed = !OPEN.has(info.billing.status);
  const confirming = !selfhost && !subscribed && returnedFromStripe();
  const used = info.billing.trialUsedAt !== undefined;
  const { usedMicros, limitMicros } = info.aiUsage;
  return (
    <>
      {confirming ? (
        <P>
          <span role="status">
            Stripe is confirming your payment. This goes on by itself in a few seconds.
          </span>
        </P>
      ) : (
        <P>{planWords(info, tz)}</P>
      )}
      {info.entitlement.managedAi && limitMicros > 0 && (
        <P>
          {info.entitlement.state === "trialing" ? "The trial" : "Every month"} includes {money(limitMicros)}{" "}
          of writing by Akatsuki AI.{" "}
          {usedMicros > 0 ? `${money(usedMicros)} of it is used.` : "None of it is used yet."}
        </P>
      )}
      {!selfhost && (
        <>
          {(error ?? !configured) && (
            <p className="pa-set__error" role="alert">
              {error ?? "Billing is not set up in this build."}
            </p>
          )}
          <div className="pa-acts pa-set__foot">
            {subscribed || confirming ? (
              info.entitlement.state === "grace" ? (
                <Button held={busy || !configured} onClick={() => configured && void go("portal")}>
                  Change your card
                </Button>
              ) : (
                <Word full disabled={busy || !configured} onClick={() => void go("portal")}>
                  {busy ? "Opening" : "Card, invoices and cancelling"}
                </Word>
              )
            ) : (
              <Button held={busy || !configured} onClick={() => configured && void go("checkout")}>
                {busy ? "Opening" : used ? "Subscribe for $20 a month" : "Start the 14 days"}
              </Button>
            )}
          </div>
          <Note>
            {subscribed
              ? "Opens a page of Stripe, who handles the payments. You can cancel there at any time."
              : "Your card is needed on a page of Stripe, who handles the payments. You can cancel at any time."}
          </Note>
        </>
      )}
    </>
  );
}
