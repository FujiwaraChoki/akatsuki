// The mailboxes, and for each one its name, its addresses with their signatures, how far back it is read, the
// permission for faces, and the way out.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { snippetHtmlToText, snippetTextToHtml } from "@akatsuki/mail-model/snippets";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { type AccountView, type IdentityView, useMail } from "../../src/state/mail";
import { isEmail } from "../../src/vm/compose";
import { accountName } from "../logic/accounts";
import { dayAndMonth, nameOf } from "../logic/pilot";
import { type AtProvider, useConnect } from "../logic/useConnect";
import { AskLeaf } from "../parts/AskLeaf";
import { Button } from "../parts/Button";
import { goBack } from "../parts/Chapter";
import { Field } from "../parts/Field";
import { useLeaf } from "../parts/Leaf";
import { Type, Word } from "../parts/Type";
import { Aside, Change, fail, goTo, Head, Line, Para, Section, say, usePick } from "./parts";

const PROVIDER = { gmail: "Google", graph: "Outlook", imap: "IMAP" } as const;
const at = (a: AccountView): AtProvider | null =>
  a.provider === "gmail" ? "google" : a.provider === "graph" ? "microsoft" : null;

function stateOf(a: AccountView): string {
  switch (a.status) {
    case "live":
      return `${PROVIDER[a.provider]}, up to date`;
    case "reauth_required":
      return "Akatsuki was signed out here";
    case "removing":
      return "Being disconnected";
    case "paused":
      return "Paused, because the plan ended";
    case "degraded":
      return `${PROVIDER[a.provider]} is slow to answer at the moment`;
    default: {
      const { threadsDone: done, threadsEstimated: all } = a.progress;
      return all && done > 0
        ? `Coming in, ${Math.min(99, Math.round((done / all) * 100))} % so far`
        : "Coming in";
    }
  }
}

export function Mailboxes() {
  const mail = useMail();
  return (
    <Section title="Mailboxes" lead="Tap one for its addresses and signatures.">
      {mail.accounts.map((a) => (
        <Line
          key={a._id}
          title={accountName(a, mail.accounts)}
          note={accountName(a, mail.accounts) === a.email ? stateOf(a) : `${a.email}\n${stateOf(a)}`}
          onPress={() => goTo("mailbox", a._id)}
        />
      ))}
      {mail.entitled ? (
        <Word style={{ alignSelf: "flex-start", marginTop: 22 }} onPress={() => router.push("/connect")}>
          Connect another mailbox
        </Word>
      ) : (
        <Aside>Connecting a mailbox needs a plan. Yours has none at the moment.</Aside>
      )}
    </Section>
  );
}

/** What each provider is asked for, in words. */
const FACES = {
  gmail:
    "Google then shows Akatsuki the addresses and photos in your contacts, also of people you only wrote to. It can read them and nothing else.",
  graph:
    "Microsoft then shows Akatsuki the addresses and photos in your contacts, and in your organisation. It can read them and nothing else.",
  imap: "",
} as const;

export function Mailbox({ id }: { id: string }) {
  const mail = useMail();
  const leaf = useLeaf();
  const pick = usePick();
  const { start, busy } = useConnect();
  const update = useMutation(api.accounts.update);
  const remove = useMutation(api.accounts.remove);
  const horizon = useMutation(api.accounts.setBackfillHorizon);
  const a = mail.accountById.get(id);
  if (!a)
    return (
      <Section title="Mailbox" lead="It is no longer connected.">
        {null}
      </Section>
    );
  const own = mail.identities.filter((i) => i.accountId === a._id);
  const provider = at(a);
  const photos = mail.prefs?.contactPhotos === true;
  const allowed = (a.grantedScopes?.length ?? 0) > 0;
  const name = accountName(a, mail.accounts);
  const again = async () => {
    if (provider && (await start(provider, { accountId: a._id, loginHint: a.email })) === true)
      say("Signed in again. New mail is coming in.");
  };
  const faces = () =>
    leaf.open(
      <AskLeaf
        title={`Faces from ${PROVIDER[a.provider]}`}
        text={FACES[a.provider]}
        yes={`Ask ${PROVIDER[a.provider]}`}
        onYes={() => {
          if (!provider) return;
          void start(provider, {
            accountId: a._id,
            loginHint: a.email,
            extraScopes: ["contact_photos"],
          }).then((ok) => {
            if (ok) say("Allowed. People you know have a face now.");
            else if (ok === false) fail(`${PROVIDER[a.provider]} did not allow it.`);
          });
        }}
      />,
      { label: "Contact photos" },
    );
  const oldest = a.oldestSyncedAt ?? a.windowStartAt;
  const everything = a.backfillHorizonAt === 0;
  return (
    <Section title={name} lead={name === a.email ? stateOf(a) : `${a.email}. ${stateOf(a)}.`}>
      {a.status === "reauth_required" ? (
        <View style={{ gap: 14, paddingBottom: 14 }}>
          <Type ink="soft">
            {provider
              ? "New mail does not come in until you sign in again. Nothing was lost."
              : "The server does not take the password any more. Disconnect it and connect it with the new one."}
          </Type>
          {provider ? (
            <Button
              title={busy ? "Signing in" : `Sign in to ${PROVIDER[a.provider]} again`}
              disabled={busy !== null}
              onPress={() => void again()}
            />
          ) : null}
        </View>
      ) : null}
      <Para first>
        {"It is called "}
        <Change onPress={() => leaf.open(<NameLeaf account={a} onSave={update} />, { label: "Its name" })}>
          {name}
        </Change>
        {". Akatsuki reads it "}
        <Change
          onPress={() =>
            pick(
              "How far back?",
              [
                {
                  value: false,
                  title: `To ${dayAndMonth(a.windowStartAt, Date.now(), mail.timeZone)}`,
                  note: "Search still finds older mail at your provider.",
                },
                {
                  value: true,
                  title: "To the first message",
                  note: "It comes in slowly, in the background.",
                },
              ],
              everything,
              (all) =>
                void horizon({ accountId: a._id, horizonAt: all ? 0 : a.windowStartAt })
                  .then(() => say(all ? "Older mail is coming in." : "It stops there."))
                  .catch(fail),
            )
          }
        >
          {everything
            ? "to the first message"
            : `back to ${dayAndMonth(Math.min(oldest, a.windowStartAt), Date.now(), mail.timeZone)}`}
        </Change>
        .
        {provider && photos ? (
          <>
            {" Faces from its contacts "}
            {allowed ? "are shown." : <Change onPress={faces}>need your permission</Change>}
            {allowed ? "" : "."}
          </>
        ) : null}
      </Para>
      <Head>{own.length === 1 ? "Address" : "Addresses"}</Head>
      {own.map((i) => (
        <Line
          key={i._id}
          title={i.email}
          note={[
            `As ${i.name || i.email}`,
            i.signatureHtml && snippetHtmlToText(i.signatureHtml)
              ? "with a signature"
              : "without a signature",
          ].join(", ")}
          detail={i.isDefault && own.length > 1 ? "used first" : null}
          onPress={() => goTo("address", i._id)}
        />
      ))}
      <Word
        ink="faint"
        style={{ alignSelf: "flex-start", marginTop: 34 }}
        onPress={() =>
          leaf.open(
            <AskLeaf
              title={`Disconnect ${a.email}?`}
              text="Akatsuki stops reading it and deletes what it kept of it. The mail itself stays with your provider."
              yes="Disconnect it"
              no="Keep it"
              onYes={() =>
                void remove({ accountId: a._id })
                  .then(() => {
                    say(`${a.email} is being disconnected.`);
                    goBack();
                  })
                  .catch(fail)
              }
            />,
            { label: "Disconnect" },
          )
        }
      >
        Disconnect this mailbox
      </Word>
    </Section>
  );
}

function NameLeaf({
  account,
  onSave,
}: {
  account: AccountView;
  onSave: (a: { accountId: Id<"mailAccounts">; displayName: string }) => Promise<unknown>;
}) {
  const leaf = useLeaf();
  const [name, setName] = useState(account.displayName ?? "");
  return (
    <AskLeaf
      title="What should it be called?"
      text="Work, Home, the shop. Only you see it."
      yes="Save the name"
      disabled={!name.trim()}
      onYes={() => void onSave({ accountId: account._id, displayName: name.trim() }).catch(fail)}
    >
      <Field
        label="Name"
        bare
        autoFocus
        autoCapitalize="sentences"
        value={name}
        maxLength={120}
        onChangeText={setName}
        returnKeyType="done"
        onSubmitEditing={() => {
          if (!name.trim()) return;
          leaf.close();
          void onSave({ accountId: account._id, displayName: name.trim() }).catch(fail);
        }}
      />
    </AskLeaf>
  );
}

const SIGNATURE_MAX = 10 * 1024;

export function Address({ id }: { id: string }) {
  const mail = useMail();
  const identity = mail.identities.find((i) => i._id === id);
  if (!identity)
    return (
      <Section title="Address">
        <Type ink="faint">This address is no longer there.</Type>
      </Section>
    );
  return (
    <AddressForm
      key={id}
      identity={identity}
      alone={mail.identities.filter((i) => i.accountId === identity.accountId).length === 1}
    />
  );
}

function AddressForm({ identity: i, alone }: { identity: IdentityView; alone: boolean }) {
  const update = useMutation(api.identities.update);
  // Read again when it was saved elsewhere, but not over what is being written.
  useQuery(api.identities.list, {});
  const was = {
    name: i.name ?? "",
    replyTo: i.replyTo ?? "",
    signature: snippetHtmlToText(i.signatureHtml ?? ""),
  };
  const [name, setName] = useState(was.name);
  const [replyTo, setReplyTo] = useState(was.replyTo);
  const [signature, setSignature] = useState(was.signature);
  const [busy, setBusy] = useState(false);
  const html = snippetTextToHtml(signature);
  const wrongReply = replyTo.trim() !== "" && !isEmail(replyTo.trim());
  const long = html.length > SIGNATURE_MAX;
  const changed = name !== was.name || replyTo.trim() !== was.replyTo || signature !== was.signature;
  const save = () => {
    setBusy(true);
    void update({
      identityId: i._id,
      name: name.trim(),
      replyTo: replyTo.trim(),
      // Untouched, a signature made elsewhere keeps its links and its type.
      ...(signature !== was.signature ? { signatureHtml: html } : {}),
    })
      .then(() => {
        say("Saved. The next letter has it.");
        goBack();
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <Section
      title={nameOf({ email: i.email, ...(was.name ? { name: was.name } : {}) })}
      lead={i.email}
      right={
        changed ? (
          <Word disabled={busy || wrongReply || long} onPress={save}>
            Save
          </Word>
        ) : null
      }
    >
      <View style={{ gap: 22 }}>
        <Field
          label="Name people see"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          textContentType="name"
          maxLength={120}
        />
        <Field
          label="Signature"
          lines={4}
          value={signature}
          onChangeText={setSignature}
          autoCapitalize="sentences"
          autoCorrect
          problem={long ? "A signature can be 10 KB long." : null}
          note="Stands under every letter from this address."
        />
        <Field
          label="Answers go to"
          value={replyTo}
          onChangeText={setReplyTo}
          keyboardType="email-address"
          placeholder={i.email}
          problem={wrongReply ? "Write a whole address, or nothing." : null}
        />
        {alone ? null : i.isDefault ? (
          <Type as="note" ink="faint">
            New letters from this mailbox leave from here.
          </Type>
        ) : (
          <Word
            ink="soft"
            style={{ alignSelf: "flex-start" }}
            onPress={() =>
              void update({ identityId: i._id, isDefault: true })
                .then(() => say(`New letters leave from ${i.email}.`))
                .catch(fail)
            }
          >
            Use it for new letters
          </Word>
        )}
      </View>
    </Section>
  );
}
