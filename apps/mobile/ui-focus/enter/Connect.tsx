// Adding a mailbox: with Google or Microsoft in their own window, or any other with its address and password.
// The way in and Settings both use it.
import { discoverImapSettings } from "@akatsuki/wire";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import { worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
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
import { TextAction } from "../kit/Button";
import { Field, FieldChoice, FormPage, Thing } from "../kit/Page";
import { Txt } from "../kit/Txt";
import { type OAuthProvider, useConnect } from "../state/connect";
import { useShow, useShown } from "../state/show";
import { SPACE } from "../theme";

export const MAIL_STAYS =
  "It stays there. Akatsuki keeps subjects and short previews, and reads a message from your provider when you open it.";

export function Providers({
  onConnected,
  onOther,
  edge = SPACE.edge,
}: {
  onConnected: (again: boolean) => void;
  onOther: () => void;
  edge?: number;
}) {
  const { connect, busy } = useConnect();
  const [problem, setProblem] = useState<string | null>(null);
  const start = async (provider: OAuthProvider) => {
    if (busy) return;
    setProblem(null);
    const r = await connect(provider);
    if (r.result === "connected") {
      haptics.success();
      onConnected(r.reconnected);
    } else if (r.result === "failed") {
      haptics.warning();
      setProblem(r.text);
      AccessibilityInfo.announceForAccessibility(r.text);
    }
  };
  const show = useShow();
  useShown(show === "ready" ? "ready" : "ai", true, () => void start("google"));
  const line = (provider: OAuthProvider, name: string, text: string) =>
    busy === provider ? `Opening ${name}` : text;
  return (
    <View>
      <Thing
        leads
        edge={edge}
        testID="connect-google"
        title="Gmail"
        line={line("google", "Google", "Google Workspace too")}
        onPress={() => void start("google")}
      />
      <Thing
        leads
        edge={edge}
        testID="connect-microsoft"
        title="Outlook"
        line={line("microsoft", "Microsoft", "Hotmail and Microsoft 365 too")}
        onPress={() => void start("microsoft")}
      />
      <Thing
        leads
        edge={edge}
        testID="connect-other"
        title="Another provider"
        line="iCloud, Fastmail, Yahoo or your own server"
        onPress={() => !busy && onOther()}
      />
      {problem || busy === "finishing" ? (
        <View style={{ paddingHorizontal: edge, paddingVertical: 12 }}>
          <Txt
            testID="problem"
            tone={problem ? "alert" : "soft"}
            accessibilityRole={problem ? "alert" : undefined}
            accessibilityLiveRegion="polite"
          >
            {problem ?? "Adding your mailbox. This takes a few seconds."}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

const FOUND: Record<NonNullable<ImapForm["source"]>, string> = {
  well_known: "The servers of this provider are known.",
  autoconfig: "The servers were found at your domain.",
  ispdb: "The servers were found in Thunderbird's list.",
  guess: "The servers are a guess. Compare them with what your provider says.",
};

/** The servers stay out of sight unless they had to be guessed, something is wrong, or they are asked for. */
export function OtherMailbox({
  email = "",
  onBack,
  onConnected,
}: {
  /** Known already: signing in again to a mailbox that is there. */
  email?: string;
  onBack?: () => void;
  onConnected: (email: string) => void;
}) {
  const show = useShow();
  const [f, setF] = useState<ImapForm>(() => ({ ...EMPTY_IMAP_FORM, email }));
  const [servers, setServers] = useState(show === "servers");
  const [looking, setLooking] = useState(false);
  const done = useRef("");
  const edit = (k: Parameters<typeof editImapField>[1]) => (v: string) => setF((x) => editImapField(x, k, v));

  const { email: typed, detectedFor } = f;
  useEffect(() => {
    const domain = domainToDetect({ email: typed, detectedFor });
    if (!domain) return setLooking(false);
    let live = true;
    const id = setTimeout(() => {
      setLooking(true);
      discoverImapSettings(typed, worker ? () => worker!.discoverImap(typed.trim()) : null)
        .then((d) => {
          if (!live || !d) return;
          setF((x) => (x.email === typed ? applyDiscovery(x, d, domain) : x));
          if (d.source === "guess") setServers(true);
        })
        .finally(() => live && setLooking(false));
    }, 600);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [typed, detectedFor]);

  const save = async () => {
    const wrong = imapProblems(f)[0];
    if (wrong) {
      if (/server|port/i.test(wrong)) setServers(true);
      return wrong;
    }
    if (!worker) return "This build has no server to connect with.";
    try {
      await worker.connectImap(imapConnectBody(f));
    } catch (e) {
      return errorText(e);
    }
    done.current = f.email.trim();
    return null;
  };
  const note = looking
    ? "Looking up the servers."
    : f.source
      ? `${FOUND[f.source]}${f.appPasswordRequired ? " It wants an app password, not your normal one." : ""}`
      : "The password is sent once, tested, and kept encrypted.";
  const address = { autoCapitalize: "none", autoCorrect: false } as const;
  return (
    <FormPage
      title="Which mailbox is it?"
      save="Connect"
      saving="Trying it"
      dirty={!!f.email.trim() && !!f.password}
      onSave={save}
      onBack={onBack}
      onDone={() => onConnected(done.current)}
      aside={
        <TextAction
          testID="servers"
          label={servers ? "Hide the servers" : "Set the servers"}
          onPress={() => setServers(!servers)}
        />
      }
    >
      <Field
        label="Address"
        testID="imap-email"
        autoFocus={!email && show !== "servers"}
        value={f.email}
        onChangeText={edit("email")}
        placeholder="you@example.com"
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
        {...address}
      />
      <Field
        label="Password"
        testID="imap-password"
        autoFocus={!!email}
        value={f.password}
        onChangeText={edit("password")}
        secureTextEntry
        textContentType="password"
        autoComplete="current-password"
        last={!servers}
        {...address}
      />
      <Txt
        tone="soft"
        accessibilityLiveRegion="polite"
        style={{ paddingHorizontal: SPACE.edge, paddingTop: 12, minHeight: 52 }}
      >
        {note}
      </Txt>
      {servers ? (
        <View style={{ paddingTop: 8 }}>
          <Field
            label="User name"
            value={f.username}
            onChangeText={edit("username")}
            placeholder="Usually the address"
            {...address}
          />
          <Field
            label="Incoming"
            testID="imap-host"
            accessibilityLabel="Incoming server, IMAP"
            value={f.imapHost}
            onChangeText={edit("imapHost")}
            placeholder="imap.example.com"
            keyboardType="url"
            {...address}
          />
          <Field
            label="Port"
            accessibilityLabel="Port of the incoming server"
            value={f.imapPort}
            onChangeText={edit("imapPort")}
            keyboardType="number-pad"
          />
          <FieldChoice
            label="Encryption"
            value={tlsLabel(f.imapTls)}
            onPress={() => setF((x) => toggleTls(x, "imap"))}
          />
          <View style={{ height: 24 }} />
          <Field
            label="Outgoing"
            accessibilityLabel="Outgoing server, SMTP"
            value={f.smtpHost}
            onChangeText={edit("smtpHost")}
            placeholder="smtp.example.com"
            keyboardType="url"
            {...address}
          />
          <Field
            label="Port"
            accessibilityLabel="Port of the outgoing server"
            value={f.smtpPort}
            onChangeText={edit("smtpPort")}
            keyboardType="number-pad"
          />
          <FieldChoice
            label="Encryption"
            value={tlsLabel(f.smtpTls)}
            onPress={() => setF((x) => toggleTls(x, "smtp"))}
            last
          />
        </View>
      ) : null}
    </FormPage>
  );
}
