// Where you are signed in, what you pay, and the way out: take everything with you, sign out, or delete the account.
import { errorMessage } from "@akatsuki/ui";
import { useCallback, useEffect, useState } from "react";
import type { SessionInfo } from "../../backend/types.ts";
import { deviceId } from "../../lib/ids.ts";
import { buildExport } from "../../settings/sections/Devices.tsx";
import { useMailbox } from "../data/mailbox.tsx";
import { sentWhen } from "../data/when.ts";
import { TextAction } from "../kit/controls.tsx";
import { Dialog } from "../kit/Layer.tsx";
import { RowField } from "../kit/Rows.tsx";
import { Ask, Form, Part, useTell } from "./parts.tsx";
import { planWords, usePlanActions } from "./plan.ts";

const KIND: Record<string, string> = { web: "Browser", desktop: "Computer", mobile: "Phone" };

/** "Firefox on Linux", or what the browser says of itself. */
export function browserOf(ua: string): string {
  const browser = [
    ["Firefox", /Firefox\//],
    ["Edge", /Edg\//],
    ["Chrome", /Chrome\//],
    ["Safari", /Safari\//],
  ].find(([, re]) => (re as RegExp).test(ua))?.[0];
  const os = [
    ["iPhone", /iPhone/],
    ["iPad", /iPad/],
    ["Android", /Android/],
    ["macOS", /Mac OS X/],
    ["Windows", /Windows/],
    ["Linux", /Linux/],
  ].find(([, re]) => (re as RegExp).test(ua))?.[0];
  return browser && os ? `${browser} on ${os}` : ua.slice(0, 60);
}

export function Devices() {
  const { backend, m, tz } = useMailbox();
  const tell = useTell();
  const devices = backend.useDevices();
  const [sessions, setSessions] = useState<readonly SessionInfo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    backend.auth
      .listSessions()
      .then(setSessions)
      .catch((e) => setProblem(errorMessage(e)));
  }, [backend.auth]);
  useEffect(load, [load]);
  const mine = deviceId();
  const when = (at: number) => sentWhen(at, Date.now(), tz);
  return (
    <Part id="devices" title="Devices" lead="Every browser and app you use with Akatsuki.">
      <ul className="fo-known-list">
        {[...(devices ?? [])]
          .sort(
            (a, b) =>
              Number(b.deviceId === mine) - Number(a.deviceId === mine) || b.lastSeenAt - a.lastSeenAt,
          )
          .map((d) => (
            <li key={d._id} className="fo-known">
              <p>
                <span className="fo-known__who">{d.name}</span>
                {d.deviceId === mine
                  ? "In use now"
                  : `${KIND[d.kind] ?? d.kind}, last used ${lower(when(d.lastSeenAt))}`}
              </p>
              {d.deviceId !== mine && (
                <TextAction
                  aria-label={`Remove ${d.name}`}
                  onClick={() =>
                    void tell(
                      m.removeDevice({ deviceId: d.deviceId }),
                      `Removed ${d.name}. End its session too if it is not yours any more`,
                    )
                  }
                >
                  Remove
                </TextAction>
              )}
            </li>
          ))}
      </ul>
      <h3 className="fo-part__sub">Where you are signed in</h3>
      {problem && <p role="alert">{problem}</p>}
      <ul className="fo-known-list">
        {(sessions ?? []).map((s) => (
          <li key={s.id} className="fo-known">
            <p>
              <span className="fo-known__who">
                {s.userAgent ? browserOf(s.userAgent) : "Unknown browser"}
              </span>
              {s.current ? "In use now" : `Since ${lower(when(s.createdAt))}`}
            </p>
            {!s.current && (
              <TextAction
                aria-label={`Sign out ${s.userAgent ? browserOf(s.userAgent) : "the unknown browser"}`}
                onClick={() =>
                  void tell(
                    backend.auth.revokeSession(s.token).then(load),
                    "Signed out. It can take 15 minutes to arrive there",
                  )
                }
              >
                Sign out
              </TextAction>
            )}
          </li>
        ))}
      </ul>
    </Part>
  );
}

const lower = (s: string) => (s.startsWith("Yesterday") ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

export function Plan() {
  const { backend, tz } = useMailbox();
  const info = backend.useBilling();
  const { go, busy, configured } = usePlanActions();
  if (!info) return null;
  const { title, text } = planWords(info, tz);
  const { state, managedAi } = info.entitlement;
  const pays = ["active", "trialing", "grace"].includes(state);
  const { usedMicros, limitMicros } = info.aiUsage;
  return (
    <Part id="plan" title="Plan" lead={`${title}. ${text}`}>
      {managedAi && limitMicros > 0 && (
        <Ask
          q="What has the writing cost this month?"
          note={
            usedMicros >= limitMicros ? "It writes again next month, or now with your own key." : undefined
          }
        >
          <span className="fo-soft">
            {dollars(usedMicros)} of {dollars(limitMicros)} included
          </span>
        </Ask>
      )}
      {state !== "selfhost" &&
        (configured ? (
          <p className="fo-part__acts">
            <TextAction ink underline disabled={busy} onClick={() => void go(pays ? "portal" : "checkout")}>
              {pays
                ? "Card, invoices and cancelling"
                : info.billing.trialUsedAt
                  ? "Subscribe"
                  : "Start the free days"}
            </TextAction>
          </p>
        ) : (
          <p className="fo-part__acts fo-soft">Payment is not set up in this build.</p>
        ))}
    </Part>
  );
}

export function Leaving() {
  const mb = useMailbox();
  const { backend, me, toast } = mb;
  const rules = backend.useRules();
  const splits = backend.useSplits();
  const snippets = backend.useSnippets();
  const devices = backend.useDevices();
  const billing = backend.useBilling();
  const [open, setOpen] = useState(false);

  const download = () => {
    const json = buildExport({
      profile: { email: me.email, name: me.name, timezone: me.profile.timezone, prefs: me.profile.prefs },
      accounts: mb.accounts.map(({ _id, provider, email, displayName, status, createdAt }) => ({
        _id,
        provider,
        email,
        displayName,
        status,
        createdAt,
      })),
      identities: mb.identities,
      labels: mb.labels.map(({ _id, accountId, name, kind, role }) => ({ _id, accountId, name, kind, role })),
      splits,
      rules,
      snippets,
      devices,
      aiSettings: mb.ai.view,
      billing: billing?.billing,
    });
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `akatsuki-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ title: "Downloaded your settings" });
  };

  return (
    <Part id="leaving" title="Leaving">
      <Ask
        q="Take your settings with you"
        note="Accounts, labels, rules and templates in one file. Your mail is with your provider."
      >
        <TextAction ink underline onClick={download}>
          Download
        </TextAction>
      </Ask>
      <Ask q={`Signed in as ${me.email}`}>
        <TextAction ink underline onClick={() => void backend.auth.signOut()}>
          Sign out
        </TextAction>
      </Ask>
      <Ask
        q="Delete your account"
        note="Everything Akatsuki keeps about you is deleted. Your mail stays with your provider."
      >
        <TextAction ink underline aria-haspopup="dialog" onClick={() => setOpen(true)}>
          Delete
        </TextAction>
      </Ask>
      <Dialog open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <Delete onClose={() => setOpen(false)} />
      </Dialog>
    </Part>
  );
}

function Delete({ onClose }: { onClose: () => void }) {
  const { backend, m, me } = useMailbox();
  const [word, setWord] = useState("");
  return (
    <Form
      save="Delete my account"
      onClose={onClose}
      onSave={async () => {
        if (word.trim() !== "DELETE") return "Type DELETE in capitals.";
        // The subscription ends first: an account that is gone cannot stop it any more.
        if (me.entitlement.state !== "selfhost") {
          try {
            if (!backend.api.configured) throw new Error("no billing");
            await backend.api.cancel({ immediately: true });
          } catch {
            return "Your plan could not be ended, so nothing was deleted. Try again in a moment.";
          }
        }
        await m.deleteAccount({ confirm: "DELETE" });
        await backend.auth.signOut();
      }}
    >
      <p className="fo-dialog__text">
        Akatsuki stops reading your mail, deletes its subjects and previews, your settings and what it knows
        about you, ends your plan at once and signs you out. This cannot be undone. The mail itself stays with
        your provider.
      </p>
      <div className="fo-rows">
        <RowField
          data-autofocus
          label="Type DELETE"
          placeholder="DELETE"
          spellCheck={false}
          value={word}
          onText={setWord}
        />
      </div>
    </Form>
  );
}
