// Any other mailbox: an address and a password. The servers are looked up; they are only shown when they had to be
// guessed, when something is wrong, or when asked for.
import { errorCopy, useToast } from "@akatsuki/ui";
import { useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import { useBackend } from "../../backend/context.tsx";
import type { ImapDiscovery, ImapEndpoint } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { Button, TextAction } from "../kit/controls.tsx";
import { RowChoice, RowField } from "../kit/Rows.tsx";
import { Question } from "./SignIn.tsx";

const FOUND: Record<ImapDiscovery["source"], string> = {
  well_known: "The servers of this provider are known.",
  autoconfig: "The servers were found at your domain.",
  ispdb: "The servers were found in Thunderbird’s list.",
  guess: "The servers are a guess. Check them with your provider.",
};
const TLS = [
  { id: "implicit", label: "TLS" },
  { id: "starttls", label: "STARTTLS" },
] as const;

function Server({
  name,
  value,
  onChange,
}: {
  name: string;
  value: ImapEndpoint;
  onChange: (v: ImapEndpoint) => void;
}) {
  return (
    <>
      <RowField
        label={`${name} server`}
        value={value.host}
        spellCheck={false}
        placeholder={name === "Incoming" ? "imap.example.com" : "smtp.example.com"}
        onText={(host) => onChange({ ...value, host: host.trim() })}
        after={
          <input
            className="fo-field fo-port"
            inputMode="numeric"
            aria-label={`${name} port`}
            value={value.port || ""}
            onChange={(e) => onChange({ ...value, port: Number(e.target.value.replace(/\D/g, "")) || 0 })}
          />
        }
      />
      <RowChoice
        label="Encryption"
        options={TLS}
        value={value.tls}
        onPick={(tls) => onChange({ ...value, tls })}
      />
    </>
  );
}

export function ImapForm({ onConnected }: { onConnected: () => void }) {
  const { worker, useMutations } = useBackend();
  const m = useMutations();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [imap, setImap] = useState<ImapEndpoint>({ host: "", port: 993, tls: "implicit" });
  const [smtp, setSmtp] = useState<ImapEndpoint>({ host: "", port: 587, tls: "starttls" });
  const [found, setFound] = useState<ImapDiscovery | null>(null);
  const [servers, setServers] = useState(false);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const looked = useRef("");

  const look = async (): Promise<ImapDiscovery | null> => {
    const at = email.trim();
    if (!at.includes("@") || at === looked.current) return found;
    looked.current = at;
    setLooking(true);
    const d = await worker.discoverImap(at).catch(() => null);
    setLooking(false);
    if (looked.current !== at) return null;
    setFound(d);
    if (d) {
      setImap(d.imap);
      setSmtp(d.smtp);
      setUsername((u) => u || d.username || at);
    }
    if (!d || d.source === "guess") setServers(true);
    return d;
  };
  const submit = async () => {
    if (busy) return;
    if (!email.includes("@")) return setProblem("Write the address of the mailbox.");
    if (!password) return setProblem("Write the password of the mailbox.");
    setBusy(true);
    setProblem(null);
    const d = imap.host ? null : await look();
    const to = { imap: d?.imap ?? imap, smtp: d?.smtp ?? smtp };
    if (!to.imap.host || !to.smtp.host || !to.imap.port || !to.smtp.port) {
      setBusy(false);
      setServers(true);
      return setProblem("Write both servers. Your provider lists them under IMAP and SMTP.");
    }
    try {
      await worker.connectImap({
        email: email.trim(),
        username: username.trim() || email.trim(),
        password,
        ...to,
      });
      setPassword("");
      await m.updateProfile({ onboarding: "done" }).catch(() => undefined);
      toast({ title: `${email.trim()} is added` });
      onConnected();
    } catch (e) {
      setProblem(errorCopy(codeOf(e)).title);
      setBusy(false);
    }
  };
  const note = looking
    ? "Looking up the servers."
    : found
      ? `${FOUND[found.source]}${found.appPasswordRequired ? " It wants an app password, not your normal one." : ""}`
      : null;
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setProblem(null);
    };
  return (
    <article className="fo-stage fo-enter">
      <Question
        first
        title="Which mailbox is it?"
        text="The password is sent once, tested, and kept encrypted."
        problem={problem ?? note}
        onSubmit={() => void submit()}
        own={
          <>
            <TextAction onClick={() => navigate("/onboarding")}>Back</TextAction>
            <TextAction aria-expanded={servers} onClick={() => setServers(!servers)}>
              {servers ? "Hide the servers" : "Set the servers"}
            </TextAction>
          </>
        }
        go={
          <Button submit held={busy}>
            {busy ? "Trying it" : "Connect"}
          </Button>
        }
      >
        <div className="fo-rows">
          <RowField
            autoFocus
            label="Address"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onText={edit(setEmail)}
            onBlur={() => void look()}
          />
          <RowField
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onText={edit(setPassword)}
          />
          {servers && (
            <>
              <RowField
                label="User name"
                autoComplete="username"
                placeholder={email || "Usually the address"}
                value={username}
                onText={edit(setUsername)}
              />
              <Server name="Incoming" value={imap} onChange={edit(setImap)} />
              <Server name="Outgoing" value={smtp} onChange={edit(setSmtp)} />
            </>
          )}
        </div>
      </Question>
    </article>
  );
}
