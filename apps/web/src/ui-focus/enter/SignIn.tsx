// The way in: an address, then a code (or a link). One question on the paper at a time, as in a new message.
import { errorMessage } from "@akatsuki/ui";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import type { SocialProvider } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { Button, TextAction } from "../kit/controls.tsx";

type Step = { kind: "email" } | { kind: "code"; email: string } | { kind: "link"; email: string };
type Busy = null | "code" | "link" | "verify" | SocialProvider;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROVIDER: Record<SocialProvider, string> = { google: "Google", microsoft: "Microsoft" };

/** One question on the paper, with what is wrong under the answer and the way on at the bottom right. */
export function Question({
  first,
  title,
  text,
  problem,
  own,
  go,
  onSubmit,
  children,
}: {
  /** The question is what the page is called. */
  first?: boolean;
  title: string;
  text?: ReactNode;
  problem?: string | null;
  own?: ReactNode;
  go?: ReactNode;
  onSubmit?: () => void;
  children?: ReactNode;
}) {
  return (
    <form
      className="fo-sheet fo-ask-sheet"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      {first ? <h1 className="fo-title">{title}</h1> : <h2 className="fo-title">{title}</h2>}
      {text && <div className="fo-ask-sheet__text fo-soft">{text}</div>}
      {children}
      <p className="fo-ask-sheet__problem" role={problem ? "alert" : undefined}>
        {problem}
      </p>
      {(own || go) && (
        <footer className="fo-sheet__foot">
          <div className="fo-ask-sheet__own">{own}</div>
          <div className="fo-sheet__go">{go}</div>
        </footer>
      )}
    </form>
  );
}

export function SignIn({ returnToBilling = false }: { returnToBilling?: boolean }) {
  const { auth, loginProviders } = useBackend();
  const [step, setStep] = useState<Step>({ kind: "email" });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const callback = `${window.location.origin}/${returnToBilling ? "billing" : ""}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: each question starts in its field
  useEffect(() => field.current?.focus(), [step.kind]);

  const run = async (what: Busy, fn: () => Promise<unknown>, invalid?: string) => {
    setBusy(what);
    setProblem(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setProblem(invalid && codeOf(e) === "invalid_argument" ? invalid : errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const address = (): string | null => {
    const at = email.trim();
    if (EMAIL.test(at)) return at;
    setProblem(at ? "That address is not complete." : "Write your address first.");
    field.current?.focus();
    return null;
  };
  const sendCode = async () => {
    const at = address();
    if (!at || !(await run("code", () => auth.sendOtp(at)))) return;
    setCode("");
    setAgain(step.kind === "code");
    setStep({ kind: "code", email: at });
  };
  const sendLink = async () => {
    const at = address();
    if (at && (await run("link", () => auth.sendMagicLink(at, callback))))
      setStep({ kind: "link", email: at });
  };
  const verify = async (digits: string) => {
    if (step.kind !== "code" || busy) return;
    if (digits.length < 6) {
      setProblem("The code has six digits.");
      return;
    }
    if (
      await run(
        "verify",
        () => auth.verifyOtp(step.email, digits),
        "That code is not right, or it is too old.",
      )
    )
      return;
    setCode("");
    requestAnimationFrame(() => field.current?.focus());
  };
  const back = () => {
    setProblem(null);
    setStep({ kind: "email" });
  };

  return (
    <article className="fo-stage fo-enter">
      <h1 className="fo-display">Your mail, already answered.</h1>
      {step.kind === "email" && (
        <Question
          title="What is your email address?"
          problem={problem}
          onSubmit={() => void sendCode()}
          own={
            <TextAction disabled={busy === "link"} onClick={() => void sendLink()}>
              {busy === "link" ? "Sending a link" : "Send me a link instead"}
            </TextAction>
          }
          go={
            <Button submit held={busy === "code"}>
              {busy === "code" ? "Sending" : "Send code"}
            </Button>
          }
        >
          <input
            ref={field}
            className="fo-field fo-ask-sheet__field"
            type="email"
            inputMode="email"
            autoComplete="email"
            aria-label="Your email address"
            aria-invalid={problem ? true : undefined}
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setProblem(null);
            }}
          />
        </Question>
      )}
      {step.kind === "code" && (
        <Question
          title="What is the code?"
          text={`${again ? "A new one is on its way" : "It is on its way"} to ${step.email}.`}
          problem={problem}
          onSubmit={() => void verify(code)}
          own={
            <>
              <TextAction onClick={back}>Use another address</TextAction>
              <TextAction disabled={busy === "code"} onClick={() => void sendCode()}>
                {busy === "code" ? "Sending" : "Send a new code"}
              </TextAction>
            </>
          }
          go={
            <Button submit held={busy === "verify" || code.length < 6}>
              {busy === "verify" ? "Checking" : "Sign in"}
            </Button>
          }
        >
          <input
            ref={field}
            className="fo-field fo-ask-sheet__field fo-ask-sheet__code"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="Six digits from the email"
            aria-invalid={problem ? true : undefined}
            placeholder="000000"
            value={code}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
              setCode(digits);
              setProblem(null);
              // The last digit is the answer; nobody has to press anything after it.
              if (digits.length === 6 && digits !== code) void verify(digits);
            }}
          />
        </Question>
      )}
      {step.kind === "link" && (
        <Question
          title="Open the link in your mail."
          text={`It is on its way to ${step.email}. Open it in this browser and you are in.`}
          problem={problem}
          own={<TextAction onClick={back}>Use another address</TextAction>}
        />
      )}
      <p className="fo-sheet__under fo-enter__under">
        {step.kind === "email" && loginProviders.length > 0 && (
          <>
            <span>Or continue with</span>
            {loginProviders.map((p) => (
              <TextAction
                key={p}
                small
                ink
                underline
                disabled={busy === p}
                onClick={() => void run(p, () => auth.signInSocial(p, callback))}
              >
                {PROVIDER[p]}
              </TextAction>
            ))}
          </>
        )}
        <span className="fo-sheet__saved">Open source, free for personal use.</span>
      </p>
    </article>
  );
}
