// The mailboxes, each in a few sentences: how it is doing, how far back it goes, and how letters from it are signed.
import { errorCopy } from "@akatsuki/ui";
import { useEffect, useRef, useState } from "react";
import { navigate } from "../../../app/router.tsx";
import { useAvatarCache } from "../../../avatars/useAvatars.ts";
import { useBackend } from "../../../backend/context.tsx";
import type { IdentityView, MailAccountView } from "../../../backend/types.ts";
import { codeOf } from "../../../components/ErrorState.tsx";
import { htmlToText, isEmail, textToHtml } from "../../../compose/text.ts";
import { Choice, Saved } from "../../kit/Inline.tsx";
import { notify } from "../../kit/notices.tsx";
import { stamp } from "../../kit/text.ts";
import { Button, Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { attempt, Line, Note, P, Part, Sure, Text } from "./parts.tsx";

const DAY = 86_400_000;
const SIGNATURE_MAX = 10 * 1024;
const PROVIDER: Record<MailAccountView["provider"], string> = {
  gmail: "Google",
  graph: "Microsoft",
  imap: "your provider",
};
const STATUS: Record<MailAccountView["status"], string> = {
  connecting: "is being connected",
  initial_sync: "is being read for the first time",
  live: "is up to date",
  degraded: "is running late",
  reauth_required: "has to be connected again",
  paused: "is paused",
  removing: "is being removed",
};
const way = (a: MailAccountView) =>
  a.provider === "gmail" ? "google" : a.provider === "graph" ? "microsoft" : null;

export function Mailboxes() {
  const { accounts, identities, m } = useMail();
  usePhotosReturn();
  if (accounts.length === 0)
    return (
      <>
        <P>No mailbox is connected.</P>
        <div className="pa-acts pa-set__foot">
          <Button onClick={() => navigate("/onboarding")}>Add a mailbox</Button>
        </div>
      </>
    );
  const main = identities.find((i) => i.isDefault);
  return (
    <>
      <P>
        New letters leave from{" "}
        <Choice
          label="New letters leave from"
          value={main?._id}
          options={identities.map((i) => ({ value: i._id, label: i.email }))}
          onChange={(identityId) => void attempt(() => m.updateIdentity({ identityId, isDefault: true }))}
        />
        . Answers leave from the address that was written to.
      </P>
      {accounts.map((a) => (
        <Mailbox key={a._id} a={a} addresses={identities.filter((i) => i.accountId === a._id)} />
      ))}
      <div className="pa-acts pa-set__foot pa-set__foot--far">
        <Word full onClick={() => navigate("/onboarding")}>
          Add a mailbox
        </Word>
      </div>
      <Photos />
    </>
  );
}

function Mailbox({ a, addresses }: { a: MailAccountView; addresses: IdentityView[] }) {
  const backend = useBackend();
  const { m, now, tz } = useMail();
  const [leaving, setLeaving] = useState(false);
  const span =
    a.backfillHorizonAt === 0 ? "all" : a.createdAt - a.backfillHorizonAt >= 300 * DAY ? "1y" : "90d";
  const reconnect = async () => {
    const provider = way(a);
    if (!provider) return navigate("/onboarding/imap");
    await attempt(async () =>
      window.location.assign(
        await backend.worker.connectStart(provider, {
          returnTo: `${window.location.origin}/onboarding`,
          loginHint: a.email,
          accountId: a._id,
        }),
      ),
    );
  };
  return (
    <Part title={a.email}>
      <p className="pa-set__text">
        It {STATUS[a.status]}
        {a.status === "live" && a.lastSyncAt ? `, last ${lastRead(a.lastSyncAt, now, tz)}` : ""}. You call it{" "}
        <Saved
          label={`Name of ${a.email}`}
          value={a.displayName ?? ""}
          placeholder="nothing in particular"
          autoCapitalize="words"
          maxLength={60}
          save={async (displayName) => {
            if (!(await attempt(() => m.updateAccount({ accountId: a._id, displayName })))) throw new Error();
          }}
        />
        , and it keeps{" "}
        <Choice
          label="How far back it goes"
          value={span}
          options={[
            { value: "90d", label: "the last 90 days" },
            { value: "1y", label: "the last year" },
            { value: "all", label: "everything" },
          ]}
          onChange={(v) =>
            void attempt(() =>
              m.setBackfillHorizon({
                accountId: a._id,
                horizonAt: v === "all" ? 0 : a.createdAt - (v === "1y" ? 365 : 90) * DAY,
              }),
            )
          }
        />{" "}
        at hand. Older mail is still found by searching.
      </p>
      <ul className="pa-set__list pa-set__signs">
        {addresses.map((i) => (
          <Address key={i._id} i={i} alone={addresses.length === 1 && i.email === a.email} />
        ))}
      </ul>
      <div className="pa-acts pa-set__foot">
        {a.status === "reauth_required" && <Button onClick={() => void reconnect()}>Connect it again</Button>}
        {a.status !== "removing" && <Word onClick={() => setLeaving(true)}>Remove this mailbox</Word>}
      </div>
      {leaving && (
        <Sure
          title={`Remove ${a.email}?`}
          button="Remove it"
          onClose={() => setLeaving(false)}
          onYes={async () => {
            if (await attempt(() => m.removeAccount({ accountId: a._id }), `${a.email} is being removed.`))
              setLeaving(false);
          }}
        >
          <p>
            Akatsuki forgets what it knows of this mailbox: who wrote, the subjects, your drafts and what is
            still waiting to be sent. The mail itself stays with {PROVIDER[a.provider]}.
          </p>
        </Sure>
      )}
    </Part>
  );
}

const lastRead = (at: number, now: number, tz: string) => {
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 1) return "read just now";
  if (min < 60) return `read ${min} ${min === 1 ? "minute" : "minutes"} ago`;
  return `read ${stamp(at, now, tz)}`;
};

/** The name, the address answers go to and the signature. Each saves when it is left. */
function Address({ i, alone }: { i: IdentityView; alone: boolean }) {
  const { m } = useMail();
  const set = async (patch: { name?: string; replyTo?: string; signatureHtml?: string }) => {
    if (!(await attempt(() => m.updateIdentity({ identityId: i._id, ...patch })))) throw new Error("refused");
  };
  return (
    <Line>
      <p>
        Letters {!alone && `from ${i.email} `}say they are from{" "}
        <Saved
          label={`Name for ${i.email}`}
          value={i.name ?? ""}
          placeholder="the address alone"
          autoCapitalize="words"
          maxLength={200}
          save={(name) => set({ name })}
        />
        , answers go to{" "}
        <Saved
          label={`Answers to ${i.email} go to`}
          type="text"
          inputMode="email"
          value={i.replyTo ?? ""}
          placeholder="the same address"
          save={async (replyTo) => {
            if (replyTo && !isEmail(replyTo)) {
              notify({ title: `${replyTo} is not an address.`, tone: "error" });
              throw new Error("refused");
            }
            await set({ replyTo });
          }}
        />
        , and below them stands
      </p>
      <Text
        label={`Signature of ${i.email}`}
        value={i.signatureHtml ? htmlToText(i.signatureHtml).trimEnd() : ""}
        placeholder="no signature"
        save={async (text) => {
          const signatureHtml = text.trim() ? textToHtml(text) : "";
          if (signatureHtml.length > SIGNATURE_MAX) {
            notify({ title: "A signature can have at most 10 KB.", tone: "error" });
            throw new Error("refused");
          }
          await set({ signatureHtml });
        }}
      />
    </Line>
  );
}

// ───────────── contact photos ─────────────

/** Google and Microsoft come back here after they were asked for the contacts. */
function usePhotosReturn() {
  const { worker } = useBackend();
  const cache = useAvatarCache();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const p = new URLSearchParams(window.location.search);
    const status = p.get("status");
    const grant = p.get("grant");
    if (status !== "pending" && status !== "error") return;
    window.history.replaceState(null, "", window.location.pathname);
    const fail = (code: string) => notify({ title: errorCopy(code).title, tone: "error" });
    if (status === "error") return void fail(p.get("code") ?? "internal");
    if (!grant) return;
    worker.connectComplete(grant).then(
      () => {
        void cache.clear();
        notify({ title: "The photos of your contacts can be used now." });
      },
      (e) => fail(codeOf(e)),
    );
  }, [worker, cache]);
}

const ASKS: Record<MailAccountView["provider"], string> = {
  gmail:
    "Google is asked to let Akatsuki read the addresses and photos in your contacts, also of people you only wrote to (contacts.readonly and contacts.other.readonly).",
  graph:
    "Microsoft is asked to let Akatsuki read the addresses and photos in your contacts (Contacts.Read). At work or school it also reads the names and photos of your colleagues (User.ReadBasic.All).",
  imap: "This mailbox has no contacts to read.",
};

function Photos() {
  const { me, m, accounts } = useMail();
  const { worker } = useBackend();
  const cache = useAvatarCache();
  const [busy, setBusy] = useState(false);
  const on = me.profile.prefs.contactPhotos === true;
  return (
    <Part title="Photos of your contacts">
      <p className="pa-set__text">
        Akatsuki{" "}
        <Choice
          label="Photos of your contacts"
          value={on}
          options={[
            { value: false, label: "does not look for photos" },
            { value: true, label: "looks for photos in your contacts" },
          ]}
          onChange={(contactPhotos) =>
            void attempt(async () => {
              await m.updatePrefs({ patch: { contactPhotos } });
              if (!contactPhotos) await cache.forgetPhotos();
            })
          }
        />
        . They are kept for six hours at most and never stored. This page is set in names alone; the photos
        show where Akatsuki draws faces.
      </p>
      {on && (
        <ul className="pa-set__list">
          {accounts
            .filter((a) => a.status !== "removing")
            .map((a) => {
              const provider = way(a);
              const allowed = (a.grantedScopes?.length ?? 0) > 0;
              return (
                <Line
                  key={a._id}
                  acts={
                    provider &&
                    !allowed && (
                      <Word
                        full
                        disabled={busy}
                        aria-label={`Allow photos for ${a.email}`}
                        onClick={async () => {
                          setBusy(true);
                          await attempt(async () =>
                            window.location.assign(
                              await worker.connectStart(provider, {
                                returnTo: `${window.location.origin}/settings/accounts`,
                                loginHint: a.email,
                                accountId: a._id,
                                extraScopes: ["contact_photos"],
                              }),
                            ),
                          );
                          setBusy(false);
                        }}
                      >
                        Allow
                      </Word>
                    )
                  }
                >
                  {a.email}
                  <Note>
                    {provider && allowed
                      ? `Allowed. You can take it back at ${PROVIDER[a.provider]}.`
                      : ASKS[a.provider]}
                  </Note>
                </Line>
              );
            })}
        </ul>
      )}
    </Part>
  );
}
