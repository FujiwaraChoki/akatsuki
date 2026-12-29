// Setting up, written like everything else: one open sentence at a time, and what is settled stays above it in grey.
// The server decides about the trial (`checkout`) and the first mailbox (`connect`); the name and the question about
// AI are remembered on this device. For someone who is set up already the same page adds another mailbox.
import { senderName } from "@akatsuki/ai/sender";
import { errorCopy, errorMessage } from "@akatsuki/ui";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useAi } from "../../ai/useAi.ts";
import { navigate } from "../../app/router.tsx";
import { useBackend } from "../../backend/context.tsx";
import type { ImapDiscovery, ImapEndpoint, MailAccountView, MeView } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { Choice, Field } from "../kit/Inline.tsx";
import { notify } from "../kit/notices.tsx";
import { Button, Word } from "../kit/Word.tsx";
import { returnedFromStripe, useStripe } from "../state/billing.ts";
import { turnOn } from "../state/consent.ts";
import { ConsentWords } from "./Offer.tsx";

/** Steps this device remembers, in the store the other interfaces use. */
function useSteps(userId: string) {
  const key = `ak:onboarding:${userId}`;
  const [value, setValue] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
    } catch {
      return {};
    }
  });
  const mark = (patch: Record<string, boolean>) => {
    const next = { ...value, ...patch };
    setValue(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Private mode: it is asked again next time.
    }
  };
  return { ...value, mark } as { profile?: boolean; ai?: boolean; mark: typeof mark };
}

export function Setup({ me, step }: { me: MeView; step?: "imap" | "ready" }) {
  const backend = useBackend();
  const accounts = backend.useAccounts();
  const steps = useSteps(me.userId);
  const ai = useAi();
  const state = me.profile.onboarding;
  // Back from Google or Microsoft: the grant is redeemed first, whatever this device remembers.
  const [returning] = useState(() => new URLSearchParams(window.location.search).has("status"));
  const set = state === "done" || (accounts?.length ?? 0) > 0;
  useEffect(() => {
    if (step === "ready" && accounts && !set) navigate("/onboarding", { replace: true });
  }, [step, accounts, set]);

  if (state === "done" && step !== "ready")
    return (
      <Paper title="Another mailbox" rest="It joins the page with the next letter">
        <Mailbox imap={step === "imap"} first={false} />
        <p className="pa-alone__foot">
          <Word onClick={() => navigate("/settings/accounts")}>Back to Settings</Word>
        </p>
      </Paper>
    );

  const settled: string[] = [];
  let now: ReactNode;
  let at: string;
  if (state === "checkout") {
    at = "trial";
    now = <Trial me={me} />;
  } else if (!steps.profile && !returning && step !== "ready") {
    at = "name";
    now = <Name me={me} onDone={() => steps.mark({ welcomed: true, profile: true, keys: true })} />;
  } else {
    if (me.name) settled.push(`Your letters are signed ${me.name}.`);
    if (step !== "ready") {
      at = step === "imap" ? "imap" : "mailbox";
      now = <Mailbox imap={step === "imap"} first />;
    } else {
      for (const a of accounts ?? []) settled.push(`Your mail comes from ${a.email}.`);
      const decided = steps.ai || !!ai.settings.consent.grantedAt;
      at = decided ? "ready" : "ai";
      if (decided)
        settled.push(
          ai.settings.consent.grantedAt ? "Akatsuki reads ahead and writes." : "Akatsuki does not write.",
        );
      now = decided ? (
        <Ready accounts={accounts ?? []} />
      ) : (
        <Consent onDone={() => steps.mark({ ai: true })} />
      );
    }
  }
  return (
    <Paper title="Welcome" rest="A few sentences, then your page is written">
      {settled.length > 0 && <p className="pa-p pa-ink--faint pa-alone__settled">{settled.join(" ")}</p>}
      <Turn key={at}>{now}</Turn>
      <p className="pa-alone__foot">
        {me.entitlement.state !== "selfhost" && (
          <Word onClick={() => navigate(returnedFromStripe() ? "/billing?checkout=done" : "/billing")}>
            Billing
          </Word>
        )}
        <Word onClick={() => void backend.auth.signOut()}>Sign out</Word>
      </p>
    </Paper>
  );
}

function Paper({ title, rest, children }: { title: string; rest: string; children: ReactNode }) {
  return (
    <main className="pa-page pa-alone">
      <header className="pa-date">
        <h1>
          <span className="pa-date__day">{title}</span> <span className="pa-date__rest">{rest}</span>
        </h1>
      </header>
      {children}
    </main>
  );
}

/** The next sentence takes the focus, so it is read out and the keyboard is where it belongs. */
function Turn({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    (el?.querySelector<HTMLElement>("[data-autofocus]") ?? el)?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={ref} className="pa-alone__step" tabIndex={-1}>
      {children}
    </div>
  );
}

const Problem = ({ children }: { children: ReactNode }) => (
  <p className="pa-alone__error" role="alert">
    {children}
  </p>
);

function Trial({ me }: { me: MeView }) {
  const { go, busy, error, configured } = useStripe();
  const waiting = returnedFromStripe();
  const used = me.billing.trialUsedAt !== undefined;
  if (waiting)
    return (
      <>
        <p className="pa-p" role="status">
          Stripe is confirming your payment. This goes on by itself in a few seconds.
        </p>
        <Problem>{error}</Problem>
        <div className="pa-acts">
          <Word full onClick={() => void go("portal")}>
            Manage billing
          </Word>
        </div>
      </>
    );
  return (
    <>
      <p className="pa-p">
        {used
          ? "Akatsuki Pro is $20 a month. Your free trial is used, so payment starts today."
          : "The first 14 days are free, then Akatsuki Pro is $20 a month."}
      </p>
      <p className="pa-alone__text">
        Gmail, Outlook and any other mailbox on one page, with answers already written.
        {used
          ? " You can cancel at any time."
          : " Your card is needed now. Cancel before the 14 days are over and you pay nothing."}
      </p>
      <Problem>{error ?? (configured ? null : "Billing is not set up in this build.")}</Problem>
      <div className="pa-acts">
        <Button data-autofocus held={busy || !configured} onClick={() => configured && void go("checkout")}>
          {busy ? "Opening" : used ? "Subscribe for $20 a month" : "Start the 14 days"}
        </Button>
      </div>
    </>
  );
}

function Name({ me, onDone }: { me: MeView; onDone: () => void }) {
  const m = useBackend().useMutations();
  const [name, setName] = useState(() => senderName(me.name));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = senderName(name);
    if (!next) return setError("Letters need a name under them.");
    setBusy(true);
    try {
      if (next !== me.name) await m.updateProfile({ name: next });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      <p className="pa-p">
        Your letters are signed{" "}
        <Field
          label="The name under your letters"
          data-autofocus
          autoComplete="name"
          autoCapitalize="words"
          maxLength={200}
          placeholder="your name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
        .
      </p>
      <Problem>{error}</Problem>
      <div className="pa-acts">
        <Button type="submit" held={busy}>
          Continue
        </Button>
      </div>
    </form>
  );
}

// ───────────── the mailbox ─────────────

type Result = { status: "pending"; grant: string } | { status: "error"; code: string };
/** What the provider sent back. The grant leaves the address at once. */
function useResult(): Result | null {
  const [result] = useState((): Result | null => {
    const p = new URLSearchParams(window.location.search);
    const grant = p.get("grant");
    if (p.get("status") === "pending" && grant) return { status: "pending", grant };
    if (p.get("status") === "error") return { status: "error", code: p.get("code") ?? "internal" };
    return null;
  });
  useEffect(() => {
    if (result) window.history.replaceState(null, "", window.location.pathname);
  }, [result]);
  return result;
}

/** Words that also make sense to someone who was sent a stranger's link. */
const grantProblem = (code: string): string =>
  code === "invalid_argument"
    ? "This was started from another Akatsuki account, so nothing was added. Start again from your own."
    : code === "not_found"
      ? "That took too long. Start again."
      : errorCopy(code).title;

const WAYS = [
  ["google", "Gmail", "gmail.com and Google Workspace"],
  ["microsoft", "Outlook", "outlook.com, hotmail.com and Microsoft 365"],
  ["imap", "Another mailbox", "iCloud, Fastmail, Yahoo, Proton Bridge, your own server"],
] as const;

function Mailbox({ imap, first }: { imap: boolean; first: boolean }) {
  const backend = useBackend();
  const m = backend.useMutations();
  const result = useResult();
  const [busy, setBusy] = useState<string | null>(result?.status === "pending" ? "finishing" : null);
  const [error, setError] = useState<string | null>(
    result?.status === "error" ? errorCopy(result.code).title : null,
  );
  const connected = useRef(async (said: string) => {
    await m.updateProfile({ onboarding: "done" }).catch(() => undefined);
    if (!first) notify({ title: said });
    navigate(first ? "/onboarding/ready" : "/home", { replace: true });
  });
  const redeemed = useRef(false);
  useEffect(() => {
    if (result?.status !== "pending" || redeemed.current) return;
    redeemed.current = true;
    backend.worker.connectComplete(result.grant).then(
      (r) => connected.current(r.reconnected ? "The mailbox is connected again." : "The mailbox was added."),
      (e) => {
        setError(grantProblem(codeOf(e)));
        setBusy(null);
      },
    );
  }, [result, backend.worker]);

  if (imap) return <Imap onConnected={() => connected.current("The mailbox was added.")} />;
  const start = async (way: (typeof WAYS)[number][0]) => {
    if (busy) return;
    if (way === "imap") return navigate("/onboarding/imap");
    setBusy(way);
    setError(null);
    try {
      window.location.assign(
        await backend.worker.connectStart(way, { returnTo: `${window.location.origin}/onboarding` }),
      );
    } catch (e) {
      setError(errorCopy(codeOf(e)).title);
      setBusy(null);
    }
  };
  if (busy === "finishing")
    return (
      <p className="pa-p" role="status">
        Adding your mailbox.
      </p>
    );
  return (
    <>
      <p className="pa-p" id="pa-which">
        Which mailbox should Akatsuki read?
      </p>
      <Problem>{error}</Problem>
      <ul className="pa-ways" aria-labelledby="pa-which">
        {WAYS.map(([way, name, what], i) => (
          <li key={way}>
            <button
              type="button"
              data-autofocus={i === 0 || undefined}
              aria-busy={busy === way || undefined}
              onClick={() => void start(way)}
            >
              <span className="pa-ways__name">{name}</span>
              <span className="pa-ways__what">{busy === way ? "Opening their sign-in" : what}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="pa-alone__text">
        You sign in with Google or Microsoft themselves, and Akatsuki never sees that password. The text of
        your letters stays with them and on this device. You can disconnect at any time.
      </p>
    </>
  );
}

const FOUND: Record<ImapDiscovery["source"], string> = {
  well_known: "The servers of this provider are known.",
  autoconfig: "Your domain says which servers to use.",
  ispdb: "The servers were found in Thunderbird's list of providers.",
  guess: "These servers are a guess. Check them with your provider.",
};

function Server({
  value,
  onChange,
  what,
  example,
}: {
  value: ImapEndpoint;
  onChange: (v: ImapEndpoint) => void;
  what: string;
  example: string;
}) {
  return (
    <>
      <Field
        label={`${what} server`}
        placeholder={example}
        autoComplete="off"
        value={value.host}
        onChange={(e) => onChange({ ...value, host: e.target.value.trim() })}
      />
      , port{" "}
      <Field
        label={`${what} port`}
        inputMode="numeric"
        value={value.port ? String(value.port) : ""}
        onChange={(e) => onChange({ ...value, port: Number(e.target.value.replace(/\D/g, "")) || 0 })}
      />
      , with{" "}
      <Choice
        label={`${what} security`}
        value={value.tls}
        options={[
          { value: "implicit", label: "SSL/TLS" },
          { value: "starttls", label: "STARTTLS" },
        ]}
        onChange={(tls) => onChange({ ...value, tls })}
      />
    </>
  );
}

function Imap({ onConnected }: { onConnected: () => void }) {
  const { worker } = useBackend();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [imap, setImap] = useState<ImapEndpoint>({ host: "", port: 993, tls: "implicit" });
  const [smtp, setSmtp] = useState<ImapEndpoint>({ host: "", port: 587, tls: "starttls" });
  const [found, setFound] = useState<ImapDiscovery | null>(null);
  const [looking, setLooking] = useState(false);
  const [servers, setServers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const looked = useRef("");

  const look = async () => {
    const a = email.trim();
    if (!/@.+\../.test(a) || looked.current === a) return;
    looked.current = a;
    setLooking(true);
    const d = await worker.discoverImap(a).catch(() => null);
    if (looked.current !== a) return;
    setLooking(false);
    setFound(d);
    if (d) {
      setImap(d.imap);
      setSmtp(d.smtp);
      if (d.username && d.username !== a) setUsername(d.username);
    }
    if (!d || d.source === "guess") setServers(true);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!email.includes("@") || !password) return setError("The address and the password are both needed.");
    if (!imap.host || !smtp.host || !imap.port || !smtp.port) {
      setServers(true);
      return setError("Both servers and their ports are needed.");
    }
    setBusy(true);
    setError(null);
    try {
      await worker.connectImap({
        email: email.trim(),
        username: username.trim() || email.trim(),
        password,
        imap,
        smtp,
      });
      setPassword("");
      onConnected();
    } catch (err) {
      setError(errorCopy(codeOf(err)).title);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      <p className="pa-p">
        The address is{" "}
        <Field
          label="Email address"
          data-autofocus
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => void look()}
        />{" "}
        and the password is{" "}
        <Field
          label="Password"
          className="pa-field--secret"
          type="password"
          autoComplete="current-password"
          placeholder="password"
          value={password}
          onFocus={() => void look()}
          onChange={(e) => setPassword(e.target.value)}
        />
        .
      </p>
      <p className="pa-alone__text" role="status">
        {looking
          ? "Looking for the servers."
          : found
            ? `${FOUND[found.source]}${found.appPasswordRequired ? " This provider wants an app password, not your normal one." : ""}`
            : "Akatsuki finds the servers from the address."}{" "}
        {!servers && (
          <Word inline onClick={() => setServers(true)}>
            Show the servers
          </Word>
        )}
      </p>
      {servers && (
        <p className="pa-alone__servers">
          Mail comes in through{" "}
          <Server what="Incoming" value={imap} onChange={setImap} example="imap.example.com" /> and goes out
          through <Server what="Outgoing" value={smtp} onChange={setSmtp} example="smtp.example.com" />. The
          user name is{" "}
          <Field
            label="User name"
            autoComplete="username"
            placeholder={email.trim() || "the address"}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          .
        </p>
      )}
      <Problem>{error}</Problem>
      <div className="pa-acts">
        <Button type="submit" held={busy}>
          {busy ? "Trying the servers" : "Connect"}
        </Button>
        <Word onClick={() => navigate("/onboarding")}>Choose another way</Word>
      </div>
      <p className="pa-quiet pa-alone__text">
        The password is sent once, tried, and then kept encrypted by the service that fetches your mail.
      </p>
    </form>
  );
}

// ───────────── Akatsuki, and the end ─────────────

function Consent({ onDone }: { onDone: () => void }) {
  const ai = useAi();
  const m = useBackend().useMutations();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <p className="pa-p">Should Akatsuki read ahead and write your answers?</p>
      <ConsentWords provider={null} />
      <div className="pa-acts">
        <Button
          data-autofocus
          held={busy}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            if (await turnOn(ai, m)) onDone();
            else setBusy(false);
          }}
        >
          Yes, turn it on
        </Button>
        <Word onClick={onDone}>Use Akatsuki without AI</Word>
      </div>
      <p className="pa-quiet pa-alone__text">
        Without AI the page lists who wrote and what about, and you write every answer yourself. You can
        change your mind in Settings.
      </p>
    </>
  );
}

const ARRIVING: Partial<Record<MailAccountView["status"], string>> = {
  connecting: "is being connected",
  initial_sync: "is bringing in your newest mail",
  reauth_required: "wants you to sign in again",
  degraded: "is arriving late",
};

function Ready({ accounts }: { accounts: readonly MailAccountView[] }) {
  const m = useBackend().useMutations();
  const slow = accounts.filter((a) => ARRIVING[a.status]);
  return (
    <>
      <p className="pa-p">Your page is ready.</p>
      <p className="pa-alone__text" role="status">
        {slow.length > 0
          ? `${slow.map((a) => `${a.email} ${ARRIVING[a.status]}`).join(", ")}. Older mail follows by itself.`
          : "Today’s mail is here. Older mail follows by itself."}
      </p>
      <div className="pa-acts">
        <Button
          data-autofocus
          onClick={async () => {
            await m.updateProfile({ onboarding: "done" }).catch(() => undefined);
            navigate("/home", { replace: true });
          }}
        >
          Open today
        </Button>
      </div>
    </>
  );
}
