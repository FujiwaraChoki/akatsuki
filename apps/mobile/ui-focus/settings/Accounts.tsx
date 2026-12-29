// The mailboxes, the addresses you send from with their signatures, and whose photos may be looked up.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { snippetHtmlToText, snippetTextToHtml } from "@akatsuki/mail-model/snippets";
import { useMutation } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { type IdentityView, useMail } from "../../src/state/mail";
import { isEmail } from "../../src/vm/compose";
import { MAIL_STAYS, OtherMailbox, Providers } from "../enter/Connect";
import { TextAction } from "../kit/Button";
import { ask } from "../kit/confirm";
import {
  Area,
  type Choice,
  ChoiceSheet,
  Field,
  FieldChoice,
  FormPage,
  Group,
  Page,
  Question,
  Thing,
} from "../kit/Page";
import { Txt } from "../kit/Txt";
import { accountState, type History, historyOf, horizonAt, oauthOf, providerName } from "../logic/account";
import { complain, say } from "../state/actions";
import { useConnect } from "../state/connect";
import { tell, usePrefs } from "../state/prefs";
import { SPACE } from "../theme";

const to = (page: string, params: Record<string, string> = {}) =>
  router.push({ pathname: "/settings/[page]", params: { page, ...params } });
const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

function signature(i: IdentityView): string {
  const lines = i.signatureHtml
    ? snippetHtmlToText(i.signatureHtml)
        .split("\n")
        .filter((l) => l.trim())
    : [];
  return lines.length > 0 ? `Signed: ${lines.join(", ")}` : "No signature";
}

export function AccountsScreen() {
  const mail = useMail();
  return (
    <Page
      testID="accounts"
      title="Mailboxes"
      lead="Your mail stays with your provider. Akatsuki keeps subjects and short previews."
    >
      <Group>
        {mail.accounts.map((a) => (
          <Thing
            key={a._id}
            title={a.email}
            side={a.displayName}
            {...accountState(a.status)}
            onPress={a.status === "removing" ? undefined : () => to("account", { id: a._id })}
          />
        ))}
        {mail.entitled ? (
          <Question testID="add-mailbox" q="Add a mailbox" leads onPress={() => to("add")} />
        ) : (
          <Question q="Adding a mailbox needs an active plan" />
        )}
      </Group>
      <Group title="Addresses you send from">
        {mail.identities.map((i) => (
          <Thing
            key={i._id}
            title={i.email}
            side={
              // Only where a mailbox has more than one address there is something to know.
              i.isDefault && mail.identities.filter((x) => x.accountId === i.accountId).length > 1
                ? "Default"
                : undefined
            }
            line={signature(i)}
            onPress={() => to("address", { id: i._id })}
          />
        ))}
      </Group>
    </Page>
  );
}

export function AddScreen() {
  return (
    <Page title="Which mailbox do you want to add?" lead={MAIL_STAYS}>
      <Providers
        onConnected={(again) => {
          say(again ? "The mailbox works again" : "The mailbox is added");
          back();
        }}
        onOther={() => to("other")}
      />
    </Page>
  );
}

export function OtherScreen() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  return (
    <OtherMailbox
      email={email}
      onConnected={(address) => {
        say(email ? `${address} works again` : `${address} is added`);
        router.dismissTo({ pathname: "/settings/[page]", params: { page: "accounts" } });
      }}
    />
  );
}

const HISTORY: readonly Choice<History>[] = [
  { id: "90d", label: "90 days" },
  { id: "1y", label: "A year" },
  { id: "all", label: "To the beginning", text: "This can take a day or two for a large mailbox." },
];

export function AccountScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const mail = useMail();
  const a = mail.accountById.get(id ?? "");
  const update = useMutation(api.accounts.update);
  const horizon = useMutation(api.accounts.setBackfillHorizon);
  const remove = useMutation(api.accounts.remove);
  const { connect, busy } = useConnect();
  const [name, setName] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (!a) return <Page title="This mailbox is gone" />;
  const accountId = a._id as Id<"mailAccounts">;
  const provider = oauthOf(a.provider);
  const again = async () => {
    if (!provider) return to("other", { email: a.email });
    const r = await connect(provider, { accountId, loginHint: a.email });
    if (r.result === "connected") say("The mailbox works again");
    else if (r.result === "failed") complain("connect", r.text);
  };
  const drop = () =>
    ask(
      {
        title: `Remove ${a.email}?`,
        text: `Akatsuki stops reading it and deletes its subjects, previews, labels and rules. The mail itself stays with ${providerName(a.provider)}.`,
        go: "Remove it",
      },
      () => void tell(remove({ accountId }), `Removing ${a.email}`).then((ok) => ok && back()),
    );
  const state = accountState(a.status);
  const saveName = () => {
    if (name === null || name.trim() === (a.displayName ?? "")) return;
    void tell(update({ accountId, displayName: name.trim() }));
  };
  return (
    <Page title={a.displayName || a.email.split("@")[1]!} lead={a.email}>
      <Group>
        <Question
          q={busy ? "Signing in" : `${state.line}.`}
          tone={state.alert ? "alert" : "ink"}
          note={
            state.alert
              ? `${a.provider === "imap" ? "The server" : providerName(a.provider)} no longer lets Akatsuki in.`
              : undefined
          }
        />
        <Question
          testID="sign-in-again"
          q="Sign in again"
          leads
          onPress={busy ? undefined : () => void again()}
        />
      </Group>
      <Group note="Search also finds older mail; it asks your provider for it.">
        <Field
          label="Called"
          value={name ?? a.displayName ?? ""}
          onChangeText={setName}
          onBlur={saveName}
          onSubmitEditing={saveName}
          returnKeyType="done"
          placeholder={a.email.split("@")[1]}
          maxLength={60}
        />
        <FieldChoice
          label="Goes back"
          value={HISTORY.find((h) => h.id === historyOf(a))!.label}
          onPress={() => setOpen(true)}
          last
        />
      </Group>
      <Group>
        <Question testID="remove-mailbox" q="Remove this mailbox" tone="alert" onPress={drop} />
      </Group>
      <ChoiceSheet
        open={open}
        onClose={() => setOpen(false)}
        title="How far back does it go?"
        value={historyOf(a)}
        options={HISTORY}
        onPick={(h) => void tell(horizon({ accountId, horizonAt: horizonAt(h, a) }))}
      />
    </Page>
  );
}

const SIGNATURE_MAX = 10 * 1024;

export function AddressScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const i = useMail().identities.find((x) => x._id === id);
  return i ? <AddressForm key={i._id} identity={i} /> : <Page title="This address is gone" />;
}

function AddressForm({ identity: i }: { identity: IdentityView }) {
  const update = useMutation(api.identities.update);
  const was = {
    name: i.name ?? "",
    replyTo: i.replyTo ?? "",
    text: snippetHtmlToText(i.signatureHtml ?? ""),
  };
  const [name, setName] = useState(was.name);
  const [replyTo, setReplyTo] = useState(was.replyTo);
  const [text, setText] = useState(was.text);
  const [first, setFirst] = useState(i.isDefault);
  return (
    <FormPage
      title="Your address"
      lead={i.email}
      dirty={name !== was.name || replyTo !== was.replyTo || text !== was.text || first !== i.isDefault}
      onSave={async () => {
        if (replyTo.trim() && !isEmail(replyTo.trim()))
          return "The address for answers is not a complete address.";
        // An untouched signature keeps what it had, formatting included.
        const html = text === was.text ? undefined : snippetTextToHtml(text);
        if (html && html.length > SIGNATURE_MAX) return "This signature is too long.";
        await update({
          identityId: i._id,
          name: name.trim(),
          replyTo: replyTo.trim(),
          ...(html !== undefined && { signatureHtml: html }),
          ...(first && !i.isDefault && { isDefault: true }),
        });
        return null;
      }}
    >
      <Field label="Name" value={name} onChangeText={setName} autoComplete="name" autoCapitalize="words" />
      <Field
        label="Answers to"
        value={replyTo}
        onChangeText={setReplyTo}
        placeholder="This address"
        keyboardType="email-address"
        autoCapitalize="none"
        last
      />
      {i.isDefault ? null : (
        <Question
          q="Use it first for new messages?"
          answer={first ? "Yes" : "No"}
          onPress={() => setFirst(!first)}
        />
      )}
      <Area label="Signature" testID="signature" rows={5} autoCorrect value={text} onChangeText={setText} />
    </FormPage>
  );
}

// ───────────── photos ─────────────

export function PhotosScreen() {
  const mail = useMail();
  const { prefs, set } = usePrefs();
  const { connect, busy } = useConnect();
  const [open, setOpen] = useState(false);
  if (!prefs) return <Page title="Photos" />;
  const on = prefs.contactPhotos === true;
  const allow = async (a: (typeof mail.accounts)[number]) => {
    const provider = oauthOf(a.provider);
    if (!provider || busy) return;
    const r = await connect(provider, { accountId: a._id, loginHint: a.email, photos: true });
    if (r.result === "connected") say("Photos from your contacts are shown");
    else if (r.result === "failed") complain("connect", r.text);
  };
  return (
    <Page
      title="Photos of people"
      lead={
        on
          ? "Only from the address books you allow. Photos are kept for up to six hours and never stored on our servers."
          : "Everyone has their initials, and companies their logo."
      }
    >
      <Group>
        <Question
          testID="photos"
          q="Whose photos do you see?"
          answer={on ? "My contacts" : "Nobody"}
          onPress={() => setOpen(true)}
        />
      </Group>
      {on ? (
        <Group title="Address books">
          {mail.accounts
            .filter((a) => a.status !== "removing")
            .map((a) => {
              const granted = (a.grantedScopes?.length ?? 0) > 0;
              return (
                <Thing
                  key={a._id}
                  title={a.email}
                  line={
                    a.provider === "imap"
                      ? "This mailbox has no address book."
                      : granted
                        ? "Allowed."
                        : a.provider === "gmail"
                          ? "Google would show Akatsuki the addresses and photos in Contacts and Other contacts, to read only."
                          : "Microsoft would show Akatsuki the addresses and photos of your contacts, and of colleagues at work or school, to read only."
                  }
                  trailing={
                    a.provider !== "imap" && !granted ? (
                      <TextAction
                        label="Allow"
                        tone="ink"
                        underline
                        spoken={`Allow the address book of ${a.email}`}
                        disabled={!!busy}
                        onPress={() => void allow(a)}
                      />
                    ) : undefined
                  }
                />
              );
            })}
          <Txt tone="soft" style={{ paddingHorizontal: SPACE.edge, marginTop: 12 }}>
            To take a permission back, remove Akatsuki's access to contacts in your Google or Microsoft
            account.
          </Txt>
        </Group>
      ) : null}
      <ChoiceSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Whose photos do you see?"
        value={on ? "contacts" : "none"}
        options={[
          { id: "none", label: "Nobody" },
          {
            id: "contacts",
            label: "People in my address book",
            text: "You allow each address book yourself.",
          },
        ]}
        onPick={(v) => void set({ contactPhotos: v === "contacts" })}
      />
    </Page>
  );
}
