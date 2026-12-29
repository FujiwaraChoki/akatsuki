// Who the person is to Akatsuki, a copy of what it keeps, and the way out.
import { useState } from "react";
import { useBackend } from "../../../backend/context.tsx";
import { buildExport } from "../../../settings/sections/Devices.tsx";
import { Field, Saved } from "../../kit/Inline.tsx";
import { notify } from "../../kit/notices.tsx";
import { Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { SignOut } from "./Devices.tsx";
import { attempt, P, Part, Sure } from "./parts.tsx";

export function Account() {
  const { me, m } = useMail();
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const download = useDownload();
  return (
    <>
      <P>
        You are{" "}
        <Saved
          label="Your name"
          value={me.name ?? ""}
          empty={false}
          autoComplete="name"
          autoCapitalize="words"
          maxLength={200}
          save={async (name) => {
            if (!(await attempt(() => m.updateProfile({ name })))) throw new Error("refused");
          }}
        />{" "}
        and sign in with {me.email}.
      </P>
      <div className="pa-acts pa-set__foot">
        <Word full onClick={() => setLeaving(true)}>
          Sign out
        </Word>
      </div>
      <Part title="A copy for you">
        <p className="pa-set__text">
          Your settings, mailboxes, labels, rules, snippets and devices in one file. Your mail is not in it:
          that stays with your provider.
        </p>
        <div className="pa-acts pa-set__foot">
          <Word full onClick={download}>
            Download it
          </Word>
        </div>
      </Part>
      <Part title="Leaving for good">
        <p className="pa-set__text">
          Everything Akatsuki keeps about you is deleted and your subscription ends at once. Your mail stays
          with your provider.
        </p>
        <div className="pa-acts pa-set__foot">
          <Word onClick={() => setDeleting(true)}>Delete my account</Word>
        </div>
      </Part>
      {leaving && <SignOut onClose={() => setLeaving(false)} />}
      {deleting && <Delete onClose={() => setDeleting(false)} />}
    </>
  );
}

function Delete({ onClose }: { onClose: () => void }) {
  const { api, auth } = useBackend();
  const { me, m } = useMail();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const yes = text.trim() === "DELETE";
  const remove = async () => {
    setError(null);
    // Billing first, also when the last word from Stripe was that there is no subscription: nobody may go on paying
    // for an account that is gone.
    if (me.entitlement.state !== "selfhost")
      try {
        if (!api.configured) throw new Error("no billing");
        await api.cancel({ immediately: true });
      } catch {
        return setError(
          "Your subscription could not be ended, so nothing was deleted. Your account is as it was. Try again in a moment.",
        );
      }
    try {
      await m.deleteAccount({ confirm: "DELETE" });
    } catch {
      return setError(
        "Your account could not be deleted. Your subscription has ended. Try again in a moment.",
      );
    }
    await attempt(() => auth.signOut());
  };
  return (
    <Sure
      title="Delete your account?"
      button="Delete my account"
      held={!yes}
      onClose={onClose}
      onYes={remove}
    >
      <p>
        Mailboxes, labels, rules, snippets, drafts, your memory and your sign-in are deleted, and your
        subscription ends at once. This cannot be taken back.
      </p>
      <p>
        Type{" "}
        <Field
          label="Type DELETE"
          placeholder="DELETE"
          autoComplete="off"
          autoCapitalize="characters"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />{" "}
        if you are sure.
      </p>
      {error && (
        <p className="pa-set__error" role="alert">
          {error}
        </p>
      )}
    </Sure>
  );
}

function useDownload() {
  const b = useBackend();
  const { me, accounts, identities, labels } = useMail();
  const splits = b.useSplits();
  const rules = b.useRules();
  const snippets = b.useSnippets();
  const devices = b.useDevices();
  const aiSettings = b.useAiSettings();
  const billing = b.useBilling();
  return () => {
    const json = buildExport({
      profile: { email: me.email, name: me.name, timezone: me.profile.timezone, prefs: me.profile.prefs },
      accounts: accounts.map(({ _id, provider, email, displayName, status, createdAt }) => ({
        _id,
        provider,
        email,
        displayName,
        status,
        createdAt,
      })),
      identities,
      labels: labels.map(({ _id, accountId, name, kind, role }) => ({ _id, accountId, name, kind, role })),
      splits,
      rules,
      snippets,
      devices,
      aiSettings,
      billing: billing?.billing,
    });
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `akatsuki-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify({ title: "The file is in your downloads." });
  };
}
