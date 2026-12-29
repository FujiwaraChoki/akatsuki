// Which mail Akatsuki reads: Google and Outlook on their own pages, every other provider with its address and
// password. The servers of another provider are looked up; they are a sentence until somebody has to change them.
import { discoverImapSettings } from "@akatsuki/wire";
import { router } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { View } from "react-native";
import { worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import {
  applyDiscovery,
  domainToDetect,
  EMPTY_IMAP_FORM,
  editImapField,
  type ImapForm,
  imapConnectBody,
  imapProblems,
  tlsLabel,
  toggleTls,
} from "../../src/vm/imapForm";
import { planStatus } from "../../src/vm/plan";
import { useStaged } from "../logic/demo";
import { useConnect } from "../logic/useConnect";
import { Button } from "../parts/Button";
import { goBack } from "../parts/Chapter";
import { Field } from "../parts/Field";
import { Screen } from "../parts/Screen";
import { Step } from "../parts/Step";
import { Inline, Type, Word } from "../parts/Type";

/** Another mailbox, from Settings. */
export function Connect() {
  return (
    <Screen>
      <ConnectStep top={<Word onPress={goBack}>Back</Word>} onDone={goBack} first={false} />
    </Screen>
  );
}

export function ConnectStep({
  onDone,
  first,
  top,
}: {
  onDone: () => void;
  /** Nothing is connected yet. */
  first: boolean;
  top?: ReactNode;
}) {
  const mail = useMail();
  const { start, busy, problem } = useConnect();
  const [own, setOwn] = useState(useStaged().step === "server");
  if (mail.me && !mail.entitled) return <NoPlan top={top} />;
  if (own) return <OwnServer onDone={onDone} onBack={() => setOwn(false)} />;
  // The address they signed in with is most often the mailbox they want.
  const email = mail.me?.email ?? "";
  const microsoft = /@(outlook|hotmail|live|msn)\./i.test(email);
  const go = (provider: "google" | "microsoft") => async () => {
    if ((await start(provider, first && email ? { loginHint: email } : {})) !== true) return;
    haptics.success();
    onDone();
  };
  const choices = [
    { title: "Connect Google", busy: "Connecting Google", run: go("google"), id: "google" },
    { title: "Connect Outlook", busy: "Connecting Outlook", run: go("microsoft"), id: "microsoft" },
  ];
  if (microsoft) choices.reverse();
  return (
    <Step
      id="connect"
      title={first ? "Where is your mail?" : "Connect another mailbox."}
      text={
        first
          ? "You sign in at your provider, and can take it back there at any time."
          : "It joins the same page. The index can still show one mailbox alone."
      }
      top={top}
      room={200}
      below={
        <>
          {choices.map((c, i) => (
            <Button
              key={c.id}
              quiet={i > 0}
              title={busy === c.id ? c.busy : c.title}
              disabled={busy !== null}
              onPress={() => void c.run()}
              style={i > 0 && { marginTop: 4 }}
            />
          ))}
          <View style={{ alignItems: "center" }}>
            <Word ink="soft" disabled={busy !== null} onPress={() => setOwn(true)}>
              Use another provider
            </Word>
          </View>
        </>
      }
    >
      {problem ? (
        <Type ink="accent" accessibilityLiveRegion="polite">
          {problem}
        </Type>
      ) : (
        <Type ink="faint">
          Your messages stay with your provider. Akatsuki keeps who wrote, the subject and the first words, so
          the page opens at once, and fetches the rest when you read it.
        </Type>
      )}
    </Step>
  );
}

/** Akatsuki sells nothing in this app: it says what is so, and nothing about where to change it. */
function NoPlan({ top }: { top?: ReactNode }) {
  const mail = useMail();
  const plan = planStatus(mail.me?.entitlement, mail.me?.billing, Date.now(), mail.timeZone);
  return (
    <Step
      id="plan"
      title={`${plan.title}.`}
      text={plan.detail ?? "Mail is not available on this account yet."}
      top={top}
      room={120}
      below={<Button quiet title="Open Settings" onPress={() => router.navigate("/settings")} />}
    />
  );
}

/** Which line of the form a sentence of `imapProblems` is about. */
const ABOUT_ADDRESS = /email address/i;
const ABOUT_SERVER = /server|port\b/i;

function OwnServer({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [f, setF] = useState<ImapForm>(EMPTY_IMAP_FORM);
  const [looking, setLooking] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ at: "address" | "password" | "server"; text: string } | null>(
    null,
  );
  const edit = (field: Parameters<typeof editImapField>[1]) => (v: string) => {
    setProblem(null);
    setF((x) => editImapField(x, field, v));
  };

  // 600 ms after the address stands still its servers are looked up.
  const { email: typed, detectedFor } = f;
  useEffect(() => {
    const domain = domainToDetect({ email: typed, detectedFor });
    if (!domain) return setLooking(false);
    let live = true;
    const id = setTimeout(() => {
      setLooking(true);
      const w = worker;
      void discoverImapSettings(typed, w ? () => w.discoverImap(typed.trim()) : null)
        .then((d) => {
          if (live && d) setF((x) => (x.email === typed ? applyDiscovery(x, d, domain) : x));
        })
        .finally(() => live && setLooking(false));
    }, 600);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [typed, detectedFor]);

  const connect = async () => {
    if (busy) return;
    setProblem(null);
    setBusy(true);
    // Faster than the lookup: it is waited for, instead of asking for servers that are about to be there.
    let form = f;
    const domain = domainToDetect(f);
    if (domain) {
      const w = worker;
      const d = await discoverImapSettings(f.email, w ? () => w.discoverImap(f.email.trim()) : null).catch(
        () => null,
      );
      if (d) {
        form = applyDiscovery(f, d, domain);
        setF((x) => (x.email === f.email ? applyDiscovery(x, d, domain) : x));
      }
    }
    const missing = imapProblems(form)[0];
    if (missing || !worker) {
      setBusy(false);
      if (!missing) return;
      const at = ABOUT_ADDRESS.test(missing) ? "address" : ABOUT_SERVER.test(missing) ? "server" : "password";
      if (at === "server") setOpen(true);
      return setProblem({ at, text: missing });
    }
    try {
      await worker.connectImap(imapConnectBody(form));
      haptics.success();
      onDone();
    } catch (e) {
      haptics.warning();
      setProblem({ at: "password", text: errorText(e) });
      setBusy(false);
    }
  };
  const said = (at: "address" | "password" | "server") => (problem?.at === at ? problem.text : null);
  const servers = !open && f.imapHost && f.smtpHost;
  return (
    <Step
      id="imap"
      title="Another provider."
      top={<Word onPress={onBack}>Back</Word>}
      room={110}
      below={
        <Button
          title={busy ? "Connecting" : "Connect this mailbox"}
          disabled={busy}
          onPress={() => void connect()}
        />
      }
    >
      <View style={{ gap: 20 }}>
        <Field
          label="Email address"
          value={f.email}
          onChangeText={edit("email")}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          returnKeyType="next"
          problem={said("address")}
        />
        <Field
          label={f.appPasswordRequired ? "App password" : "Password"}
          value={f.password}
          onChangeText={edit("password")}
          secureTextEntry
          textContentType="password"
          returnKeyType="done"
          onSubmitEditing={() => void connect()}
          problem={said("password")}
          note={
            f.appPasswordRequired
              ? "This provider wants an app password, not the one you sign in with. You make one in its account settings."
              : "It goes to Akatsuki once, is kept encrypted there and never comes back to a device."
          }
        />
        {looking ? (
          <Type ink="faint" accessibilityLiveRegion="polite">
            Looking up the servers of this address
          </Type>
        ) : servers ? (
          <Type ink="soft" accessibilityLiveRegion="polite">
            {f.source === "guess" ? "Probably reads from " : "Reads from "}
            <Inline onPress={() => setOpen(true)}>{f.imapHost}</Inline>
            {" and sends through "}
            <Inline onPress={() => setOpen(true)}>{f.smtpHost}</Inline>.
          </Type>
        ) : open ? (
          <>
            <Field
              label="User name"
              value={f.username}
              onChangeText={edit("username")}
              placeholder="Most often the email address"
            />
            <Server
              label="Server for reading (IMAP)"
              host={f.imapHost}
              port={f.imapPort}
              tls={tlsLabel(f.imapTls)}
              onHost={edit("imapHost")}
              onPort={edit("imapPort")}
              onTls={() => setF((x) => toggleTls(x, "imap"))}
              example="imap.example.com"
            />
            <Server
              label="Server for sending (SMTP)"
              host={f.smtpHost}
              port={f.smtpPort}
              tls={tlsLabel(f.smtpTls)}
              onHost={edit("smtpHost")}
              onPort={edit("smtpPort")}
              onTls={() => setF((x) => toggleTls(x, "smtp"))}
              example="smtp.example.com"
            />
            {said("server") ? (
              <Type as="note" ink="accent" accessibilityLiveRegion="polite">
                {said("server")}
              </Type>
            ) : null}
          </>
        ) : (
          <Word ink="soft" onPress={() => setOpen(true)}>
            Write the servers yourself
          </Word>
        )}
      </View>
    </Step>
  );
}

function Server(o: {
  label: string;
  host: string;
  port: string;
  tls: string;
  onHost: (v: string) => void;
  onPort: (v: string) => void;
  onTls: () => void;
  example: string;
}) {
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
        <Field
          label={o.label}
          value={o.host}
          onChangeText={o.onHost}
          keyboardType="url"
          placeholder={o.example}
          style={{ flex: 1 }}
        />
        <Field
          label="Port"
          value={o.port}
          onChangeText={o.onPort}
          keyboardType="number-pad"
          style={{ width: 84 }}
        />
      </View>
      <Type as="note" ink="faint" style={{ marginTop: 6 }}>
        {"Encrypted with "}
        <Inline accessibilityHint="Switches between SSL/TLS and STARTTLS" onPress={o.onTls}>
          {o.tls}
        </Inline>
        .
      </Type>
    </View>
  );
}
