// The mailboxes, the addresses you send from with their signatures, and whose faces may be looked up. A signature is
// written as plain text; the server cleans it and the worker adds it to what is sent.
import { errorCopy } from "@akatsuki/ui";
import { useEffect, useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import { useAvatarCache } from "../../avatars/useAvatars.ts";
import type { IdentityView, MailAccountView } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { htmlToText, isEmail, textToHtml } from "../../compose/text.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { ACCOUNT_STATE } from "../enter/Setup.tsx";
import { TextAction } from "../kit/controls.tsx";
import { Dialog } from "../kit/Layer.tsx";
import { RowChoice, RowField } from "../kit/Rows.tsx";
import { Sure } from "./Memory.tsx";
import { Ask, Choice, Form, Part, RowText, Thing, useTell } from "./parts.tsx";

const DAY = 86_400_000;
const PROVIDER: Record<MailAccountView["provider"], string> = {
  gmail: "Gmail",
  graph: "Outlook",
  imap: "your provider",
};
const oauth = (a: MailAccountView) =>
  a.provider === "gmail" ? ("google" as const) : a.provider === "graph" ? ("microsoft" as const) : null;

type History = "90d" | "1y" | "all";
const historyOf = (a: MailAccountView): History =>
  a.backfillHorizonAt === 0 ? "all" : a.createdAt - a.backfillHorizonAt >= 300 * DAY ? "1y" : "90d";

export function Accounts() {
  const { accounts, identities, backend, m } = useMailbox();
  const tell = useTell();
  const [open, setOpen] = useState<MailAccountView | null>(null);
  const [removing, setRemoving] = useState<MailAccountView | null>(null);
  const [address, setAddress] = useState<IdentityView | null>(null);
  const reconnect = (a: MailAccountView) => {
    const provider = oauth(a);
    if (!provider) return navigate("/onboarding/imap");
    void tell(
      backend.worker
        .connectStart(provider, {
          returnTo: `${window.location.origin}/onboarding`,
          loginHint: a.email,
          accountId: a._id,
        })
        .then((url) => window.location.assign(url)),
    );
  };
  return (
    <Part
      id="accounts"
      title="Accounts"
      lead="Your mail stays with your provider. Akatsuki keeps subjects and short previews."
    >
      <ul className="fo-things">
        {accounts.map((a) => (
          <Thing
            key={a._id}
            title={a.email}
            side={a.displayName}
            line={ACCOUNT_STATE[a.status]}
            onOpen={() => a.status !== "removing" && setOpen(a)}
          />
        ))}
      </ul>
      <p className="fo-part__acts">
        {accounts
          .filter((a) => a.status === "reauth_required")
          .map((a) => (
            <TextAction key={a._id} ink underline onClick={() => reconnect(a)}>
              Sign in to {a.email} again
            </TextAction>
          ))}
        <TextAction onClick={() => navigate("/onboarding")}>Add a mailbox</TextAction>
      </p>

      <h3 className="fo-part__sub">Addresses you send from</h3>
      <ul className="fo-things">
        {identities.map((i) => (
          <Thing
            key={i._id}
            title={i.email}
            side={
              i.isDefault && identities.some((x) => x !== i && x.accountId === i.accountId)
                ? "Used first"
                : undefined
            }
            line={signatureLine(i)}
            onOpen={() => setAddress(i)}
          />
        ))}
      </ul>

      <Faces />

      <Dialog open={open !== null} onClose={() => setOpen(null)} title={open?.email ?? ""}>
        {open && (
          <Account
            account={open}
            onClose={() => setOpen(null)}
            onReconnect={() => reconnect(open)}
            onRemove={() => {
              setRemoving(open);
              setOpen(null);
            }}
          />
        )}
      </Dialog>
      <Sure
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.email ?? ""}?`}
        text={`Akatsuki stops reading it and deletes its subjects, previews, labels and rules. The mail itself stays with ${PROVIDER[removing?.provider ?? "imap"]}.`}
        go="Remove it"
        onGo={() =>
          removing && tell(m.removeAccount({ accountId: removing._id }), `Removing ${removing.email}`)
        }
      />
      <Dialog open={address !== null} onClose={() => setAddress(null)} title={address?.email ?? ""}>
        {address && <Address identity={address} onClose={() => setAddress(null)} />}
      </Dialog>
    </Part>
  );
}

function signatureLine(i: IdentityView): string {
  const lines = htmlToText(i.signatureHtml ?? "")
    .split("\n")
    .filter((l) => l.trim());
  return lines.length > 0 ? `Signed ${lines.join(", ")}` : "No signature";
}

function Account({
  account: a,
  onClose,
  onReconnect,
  onRemove,
}: {
  account: MailAccountView;
  onClose: () => void;
  onReconnect: () => void;
  onRemove: () => void;
}) {
  const { m } = useMailbox();
  const [name, setName] = useState(a.displayName ?? "");
  const [history, setHistory] = useState(historyOf(a));
  return (
    <Form
      onClose={onClose}
      onSave={async () => {
        if (name.trim() !== (a.displayName ?? ""))
          await m.updateAccount({ accountId: a._id, displayName: name.trim() });
        if (history !== historyOf(a))
          await m.setBackfillHorizon({
            accountId: a._id,
            horizonAt: history === "all" ? 0 : a.createdAt - (history === "1y" ? 365 : 90) * DAY,
          });
      }}
      aside={
        <>
          <TextAction onClick={onRemove}>Remove</TextAction>
          <TextAction onClick={onReconnect}>Sign in again</TextAction>
        </>
      }
    >
      <p className="fo-dialog__text">{ACCOUNT_STATE[a.status]}.</p>
      <div className="fo-rows">
        <RowField
          data-autofocus
          label="Called"
          value={name}
          onText={setName}
          maxLength={60}
          placeholder={a.email.split("@")[1]}
        />
        <RowChoice<History>
          label="Go back"
          value={history}
          options={[
            { id: "90d", label: "90 days" },
            { id: "1y", label: "A year" },
            { id: "all", label: "To the beginning" },
          ]}
          onPick={setHistory}
        />
      </div>
      <p className="fo-form__note fo-soft">Search also finds older mail; it asks your provider for it.</p>
    </Form>
  );
}

const SIGNATURE_MAX = 10 * 1024;

function Address({ identity: i, onClose }: { identity: IdentityView; onClose: () => void }) {
  const { m } = useMailbox();
  const [name, setName] = useState(i.name ?? "");
  const [replyTo, setReplyTo] = useState(i.replyTo ?? "");
  const was = i.signatureHtml ? htmlToText(i.signatureHtml) : "";
  const [signature, setSignature] = useState(was);
  const [first, setFirst] = useState(i.isDefault);
  return (
    <Form
      onClose={onClose}
      onSave={async () => {
        if (replyTo.trim() && !isEmail(replyTo.trim()))
          return "The address for answers is not an email address.";
        // An untouched signature keeps what it had, formatting included.
        const html = signature === was ? undefined : signature.trim() ? textToHtml(signature) : "";
        if (html && html.length > SIGNATURE_MAX) return "This signature is too long.";
        await m.updateIdentity({
          identityId: i._id,
          name: name.trim(),
          replyTo: replyTo.trim(),
          ...(html !== undefined && { signatureHtml: html }),
          ...(first && !i.isDefault && { isDefault: true }),
        });
      }}
    >
      <div className="fo-rows">
        <RowField data-autofocus label="Name" autoComplete="name" value={name} onText={setName} />
        <RowField
          label="Answers go to"
          type="email"
          value={replyTo}
          onText={setReplyTo}
          placeholder="This address"
        />
        {!i.isDefault && (
          <RowChoice
            label="Used first"
            value={first ? "yes" : "no"}
            options={[
              { id: "yes", label: "Yes" },
              { id: "no", label: "No" },
            ]}
            onPick={(v) => setFirst(v === "yes")}
          />
        )}
      </div>
      <RowText label="Signature" rows={4} value={signature} onText={setSignature} />
    </Form>
  );
}

// ───────────── faces ─────────────

const granted = (a: MailAccountView) => (a.grantedScopes?.length ?? 0) > 0;

function Faces() {
  const { prefs, accounts, backend, m, toast } = useMailbox();
  const tell = useTell();
  const cache = useAvatarCache();
  const on = prefs.contactPhotos === true;
  // Google and Microsoft come back to /settings/accounts with what was decided there.
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const q = new URLSearchParams(window.location.search);
    const status = q.get("status");
    const grant = q.get("grant");
    if (status !== "pending" && status !== "error") return;
    window.history.replaceState(null, "", window.location.pathname);
    if (status === "error" || !grant)
      return void toast({ title: errorCopy(q.get("code") ?? "internal").title, tone: "error" });
    backend.worker
      .connectComplete(grant)
      .then(() => {
        void cache.clear();
        toast({ title: "Faces from your contacts are shown" });
      })
      .catch((e) => toast({ title: errorCopy(codeOf(e)).title, tone: "error" }));
  }, [backend.worker, cache, toast]);

  const allow = (a: MailAccountView) => {
    const provider = oauth(a);
    if (provider)
      void tell(
        backend.worker
          .connectStart(provider, {
            returnTo: `${window.location.origin}/settings/accounts`,
            loginHint: a.email,
            accountId: a._id,
            extraScopes: ["contact_photos"],
          })
          .then((url) => window.location.assign(url)),
      );
  };
  return (
    <div className="fo-faces">
      <Ask
        q="Whose photos do you see beside their mail?"
        note={
          on
            ? "Only from the address books you allow. Photos are kept for up to six hours and never stored on our servers."
            : "Everyone else has their initials, and companies their logo."
        }
      >
        <Choice
          label="Photos"
          value={on ? "contacts" : "none"}
          options={[
            { id: "none", label: "Nobody’s" },
            { id: "contacts", label: "My contacts’" },
          ]}
          onPick={(v) =>
            tell(
              m
                .updatePrefs({ patch: { contactPhotos: v === "contacts" } })
                .then(() => (v === "contacts" ? undefined : cache.forgetPhotos())),
            )
          }
        />
      </Ask>
      {on &&
        accounts
          .filter((a) => a.status !== "removing")
          .map((a) => (
            <Ask
              key={a._id}
              q={a.email}
              note={
                a.provider === "gmail"
                  ? "Google shows Akatsuki the addresses and photos in Contacts and Other contacts, to read only (contacts.readonly, contacts.other.readonly)."
                  : a.provider === "graph"
                    ? "Microsoft shows Akatsuki the addresses and photos of your contacts, to read only (Contacts.Read). Work and school accounts also show colleagues’ names and photos (User.ReadBasic.All)."
                    : undefined
              }
            >
              {a.provider === "imap" ? (
                <span className="fo-soft">Has no address book</span>
              ) : granted(a) ? (
                <span className="fo-soft">Allowed</span>
              ) : (
                <TextAction ink underline onClick={() => allow(a)}>
                  Allow
                </TextAction>
              )}
            </Ask>
          ))}
    </div>
  );
}
