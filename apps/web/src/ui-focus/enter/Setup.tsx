// From signed in to the first conversation: a plan where the server asks for one, a mailbox, and the choice whether
// Akatsuki writes. The server knows how far you are (`profile.onboarding`); nothing here can be skipped by address.
import { senderName } from "@akatsuki/ai/sender";
import { errorCopy, errorMessage, useToast } from "@akatsuki/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAi } from "../../ai/useAi.ts";
import { navigate } from "../../app/router.tsx";
import type { Route } from "../../app/routes.ts";
import { useBackend } from "../../backend/context.tsx";
import type { MailAccountView, MeView } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { Bare } from "../app/Bare.tsx";
import { turnOn } from "../data/consent.ts";
import { Button, TextAction } from "../kit/controls.tsx";
import { useKeys } from "../kit/keys.tsx";
import { PRICE, returnedFromCheckout, TRIAL, usePlanActions } from "../settings/plan.ts";
import { ImapForm } from "./ImapForm.tsx";
import { Question } from "./SignIn.tsx";

/** Whether this address belongs to the setup, given how far the account is. */
export function inSetup(route: Route, state: MeView["profile"]["onboarding"]): boolean {
  return state !== "done" || route.name === "onboarding";
}

export function Setup({ me, route }: { me: MeView; route: Route }) {
  const state = me.profile.onboarding;
  const { auth } = useBackend();
  const step = route.name === "onboarding" ? route.step : undefined;
  const first = state !== "done";
  // Stripe and the providers come back to addresses of their own; during setup all of them are this page.
  useEffect(() => {
    if (route.name === "onboarding") return;
    const paid = window.location.pathname === "/billing/done";
    navigate(paid ? "/onboarding?checkout=done" : "/onboarding", { replace: true });
  }, [route.name]);
  const aside = first ? (
    <TextAction onClick={() => void auth.signOut()}>Sign out</TextAction>
  ) : step === "ready" ? null : (
    <TextAction onClick={() => navigate("/settings/accounts")}>Back to Settings</TextAction>
  );
  return (
    <Bare aside={aside}>
      {step === "ready" ? (
        <Ready me={me} />
      ) : state === "checkout" ? (
        <Plan me={me} />
      ) : step === "imap" ? (
        <ImapForm onConnected={() => connected(first)} />
      ) : (
        <Connect first={first} onConnected={() => connected(first)} />
      )}
    </Bare>
  );
}

const connected = (first: boolean) =>
  navigate(first ? "/onboarding/ready" : "/settings/accounts", { replace: true });

// ───────────── the plan ─────────────

function Plan({ me }: { me: MeView }) {
  const { go, busy, configured } = usePlanActions();
  const [waiting] = useState(returnedFromCheckout);
  const used = me.billing.trialUsedAt !== undefined;
  if (waiting)
    return (
      <article className="fo-stage fo-enter">
        <h1 className="fo-display">Almost there.</h1>
        <p className="fo-lead fo-soft" role="status">
          The payment is being confirmed. This page moves on by itself.
        </p>
        <p className="fo-enter__go">
          <TextAction disabled={!configured || busy} onClick={() => void go("portal")}>
            Open the payment page again
          </TextAction>
        </p>
      </article>
    );
  return (
    <article className="fo-stage fo-enter">
      <h1 className="fo-display">{used ? `Akatsuki is ${PRICE}.` : `${TRIAL}, then ${PRICE}.`}</h1>
      <p className="fo-lead fo-soft">
        {used
          ? "You have had your free days, so it is paid from today. Stop whenever you like."
          : "Your card is asked for now and charged after the 14 days. Stop before that and it costs nothing."}{" "}
        Written replies are included.
      </p>
      <p className="fo-enter__go">
        <Button held={!configured || busy} onClick={() => configured && void go("checkout")}>
          {busy ? "Opening" : used ? "Subscribe" : "Start the free days"}
        </Button>
        {!configured && <span className="fo-soft">Payment is not set up in this build.</span>}
      </p>
    </article>
  );
}

// ───────────── a mailbox ─────────────

type Result = { status: "pending"; grant: string } | { status: "error"; code: string };

/** What the provider sent back in the address. It leaves the address at once. */
function useResult(): Result | null {
  const [result] = useState((): Result | null => {
    const q = new URLSearchParams(window.location.search);
    const status = q.get("status");
    const grant = q.get("grant");
    if (status === "pending" && grant) return { status, grant };
    return status === "error" ? { status, code: q.get("code") ?? "internal" } : null;
  });
  useEffect(() => {
    if (result) window.history.replaceState(null, "", window.location.pathname);
  }, [result]);
  return result;
}

/** Why it was not added, in words that also make sense to someone who was sent a stranger's link. */
function refused(code: string): string {
  if (code === "invalid_argument")
    return "This was started from another Akatsuki account, so nothing was added. Start again from here.";
  if (code === "not_found") return "This took too long and expired. Start again.";
  return errorCopy(code).title;
}

function Connect({ first, onConnected }: { first: boolean; onConnected: () => void }) {
  const { worker, useMutations } = useBackend();
  const m = useMutations();
  const { toast } = useToast();
  const result = useResult();
  const [busy, setBusy] = useState<null | "google" | "microsoft" | "finishing">(
    result?.status === "pending" ? "finishing" : null,
  );
  const [problem, setProblem] = useState<string | null>(
    result?.status === "error" ? errorCopy(result.code).title : null,
  );
  const handled = useRef(false);
  useEffect(() => {
    if (result?.status !== "pending" || handled.current) return;
    handled.current = true;
    worker
      .connectComplete(result.grant)
      .then(async (r) => {
        await m.updateProfile({ onboarding: "done" }).catch(() => undefined);
        if (!first) toast({ title: r.reconnected ? "The mailbox works again" : "The mailbox is added" });
        onConnected();
      })
      .catch((e) => {
        setProblem(refused(codeOf(e)));
        setBusy(null);
      });
  }, [result, worker, m, first, toast, onConnected]);

  const start = async (provider: "google" | "microsoft") => {
    if (busy) return;
    setBusy(provider);
    setProblem(null);
    try {
      window.location.assign(
        await worker.connectStart(provider, { returnTo: `${window.location.origin}/onboarding` }),
      );
    } catch (e) {
      setProblem(refused(codeOf(e)));
      setBusy(null);
    }
  };
  const imap = () => navigate("/onboarding/imap");
  useKeys({
    "key:1": () => void start("google"),
    "key:2": () => void start("microsoft"),
    "key:3": imap,
  });
  if (busy === "finishing")
    return (
      <article className="fo-stage fo-enter">
        <h1 className="fo-display">Adding your mailbox.</h1>
        <p className="fo-lead fo-soft" role="status">
          This takes a few seconds.
        </p>
      </article>
    );
  return (
    <article className="fo-stage fo-enter">
      <h1 className="fo-display">{first ? "Where is your mail?" : "Which mailbox do you want to add?"}</h1>
      <p className="fo-lead fo-soft">
        It stays there. Akatsuki keeps subjects and short previews; the messages themselves are read from your
        provider when you open them.
      </p>
      <ul className="fo-rest">
        <Provider
          name="Gmail"
          line={
            busy === "google" ? "Opening Google" : "gmail.com and Google Workspace. You sign in with Google."
          }
          onClick={() => void start("google")}
        />
        <Provider
          name="Outlook"
          line={
            busy === "microsoft"
              ? "Opening Microsoft"
              : "Outlook.com, Hotmail and Microsoft 365. You sign in with Microsoft."
          }
          onClick={() => void start("microsoft")}
        />
        <Provider
          name="Another provider"
          line="iCloud, Fastmail, Yahoo, Proton Bridge or your own server, with a password."
          onClick={imap}
        />
      </ul>
      <p className="fo-enter__line" role={problem ? "alert" : undefined}>
        {problem}
      </p>
    </article>
  );
}

function Provider({ name, line, onClick }: { name: string; line: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="fo-entry" onClick={onClick}>
        <span className="fo-entry__title">{name}</span>
        <span className="fo-entry__line">{line}</span>
      </button>
    </li>
  );
}

// ───────────── the choice, and ready ─────────────

export const ACCOUNT_STATE: Record<MailAccountView["status"], string> = {
  connecting: "Connecting",
  initial_sync: "Fetching your newest mail",
  live: "Up to date",
  degraded: "Up to date, with some delays",
  reauth_required: "Needs you to sign in again",
  paused: "Paused",
  removing: "Being removed",
};

function Ready({ me }: { me: MeView }) {
  const backend = useBackend();
  const m = backend.useMutations();
  const accounts = backend.useAccounts();
  const ai = useAi();
  const { toast } = useToast();
  const [named, setNamed] = useState(() => senderName(me.name) !== "");
  const [chosen, setChosen] = useState<null | "on" | "off">(null);
  // Without a mailbox this page has nothing to say.
  useEffect(() => {
    if (accounts?.length === 0) navigate("/onboarding", { replace: true });
  }, [accounts]);
  if (!accounts?.length || ai.view === undefined) return null;
  if (!named) return <Name me={me} onDone={() => setNamed(true)} />;
  const on = ai.settings.consent.grantedAt !== undefined;
  if (!chosen && !on)
    return (
      <Consent
        managed={ai.managedAi}
        onYes={async () => (await turnOn({ ai, m, toast }, { autoTriage: true })) && setChosen("on")}
        onNo={() => setChosen("off")}
      />
    );
  const writes = on && ai.settings.profiles.length > 0;
  return (
    <article className="fo-stage fo-enter">
      <h1 className="fo-display">Your mail is on its way.</h1>
      <p className="fo-lead fo-soft">
        The newest comes first, the rest follows while you work.{" "}
        {writes
          ? "Whoever waits for an answer is shown one at a time, with a reply to change or send."
          : "Whoever waits for an answer is shown one at a time."}
      </p>
      <ul className="fo-rest">
        {accounts.map((a) => (
          <li key={a._id} className="fo-entry fo-entry--still">
            <span className="fo-entry__title">{a.email}</span>
            <span className="fo-entry__line" role="status">
              {ACCOUNT_STATE[a.status]}
            </span>
          </li>
        ))}
      </ul>
      <p className="fo-enter__go">
        <Button
          onClick={() => {
            void m.updateProfile({ onboarding: "done" }).catch(() => undefined);
            navigate("/", { replace: true });
          }}
        >
          Open your mail
        </Button>
        {on && !writes ? (
          <TextAction onClick={() => navigate("/settings/akatsuki")}>Choose who writes for you</TextAction>
        ) : (
          <TextAction onClick={() => navigate("/onboarding")}>Add another mailbox</TextAction>
        )}
      </p>
    </article>
  );
}

function Name({ me, onDone }: { me: MeView; onDone: () => void }) {
  const m = useBackend().useMutations();
  const [name, setName] = useState(senderName(me.name));
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    if (!senderName(name)) return setProblem("Write the name people know you by.");
    try {
      await m.updateProfile({ name: senderName(name) });
      onDone();
    } catch (e) {
      setProblem(errorMessage(e));
    }
  };
  return (
    <article className="fo-stage fo-enter">
      <Question
        first
        title="What name do you sign with?"
        text="It stands under your messages and beside your address."
        problem={problem}
        onSubmit={() => void save()}
        go={<Button submit>Continue</Button>}
      >
        <input
          // biome-ignore lint/a11y/noAutofocus: the only field of this page
          autoFocus
          className="fo-field fo-ask-sheet__field"
          autoComplete="name"
          aria-label="Your name"
          maxLength={200}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setProblem(null);
          }}
        />
      </Question>
    </article>
  );
}

/** What is read, where it goes and what is kept: the whole of it, before the first message is sent anywhere. */
export function ConsentText({ managed }: { managed: boolean }): ReactNode {
  return (
    <>
      <p>
        To know who waits for you, Akatsuki looks at the sender, the subject and the preview of new mail. To
        have an answer ready, it reads the conversations that need one before you open them, and the ones you
        open.
      </p>
      <p>
        {managed
          ? "They are sent to Akatsuki to be read and are not stored or used for training. What you dictate goes to OpenAI, which may keep the sound for up to 30 days."
          : "They are sent to the provider you choose, with your own key, or stay on this computer with a local model."}
      </p>
      <p>
        From the mail you send it learns how you write and who you write to. That is encrypted on your
        devices, so our servers cannot read it, and you can read, change and erase it in Settings.
      </p>
    </>
  );
}

function Consent({
  managed,
  onYes,
  onNo,
}: {
  managed: boolean;
  onYes: () => Promise<unknown>;
  onNo: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <article className="fo-stage fo-enter">
      <h1 className="fo-display">Shall Akatsuki write your first drafts?</h1>
      <p className="fo-lead fo-soft">Nothing is ever sent without you.</p>
      <div className="fo-prose">
        <ConsentText managed={managed} />
      </div>
      <p className="fo-enter__go">
        <Button
          held={busy}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            await onYes();
            setBusy(false);
          }}
        >
          Yes, write for me
        </Button>
        <Button quiet onClick={onNo}>
          No, I write myself
        </Button>
        <span className="fo-soft">You can change this at any time.</span>
      </p>
    </article>
  );
}
