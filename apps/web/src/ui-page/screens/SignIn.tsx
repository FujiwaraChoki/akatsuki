// Signing in is one sentence: "Sign in as you@example.com." Then six digits, or a link.
import { errorMessage } from "@akatsuki/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import type { SocialProvider } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { Field } from "../kit/Inline.tsx";
import { Button, Word } from "../kit/Word.tsx";

/** False in production builds, which then leave out what is said about the demo. */
declare const __AKATSUKI_MOCK__: boolean;

type Step = { kind: "email" } | { kind: "code"; email: string } | { kind: "link"; email: string };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAMES: Record<SocialProvider, string> = { google: "Google", microsoft: "Microsoft" };

export function SignIn({ billing = false }: { billing?: boolean }) {
  const { auth, loginProviders, kind } = useBackend();
  const [step, setStep] = useState<Step>({ kind: "email" });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const callback = `${window.location.origin}/${billing ? "billing" : ""}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: each step starts at its field
  useEffect(() => field.current?.focus({ preventScroll: true }), [step.kind]);

  const run = async (what: string, work: () => Promise<unknown>, refused?: string) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(refused && codeOf(e) === "invalid_argument" ? refused : errorMessage(e));
      field.current?.focus();
      field.current?.select();
    } finally {
      setBusy(null);
    }
  };
  const address = (): string | null => {
    const a = email.trim();
    if (EMAIL.test(a)) return a;
    setError("That is not a whole email address yet.");
    field.current?.focus();
    return null;
  };
  const sendCode = (a = address()) =>
    a &&
    void run("code", async () => {
      await auth.sendOtp(a);
      setCode("");
      setAgain(step.kind === "code");
      setStep({ kind: "code", email: a });
    });
  const sendLink = () => {
    const a = address();
    if (a)
      void run("link", async () => {
        await auth.sendMagicLink(a, callback);
        setStep({ kind: "link", email: a });
      });
  };
  const verify = (digits: string) => {
    if (step.kind !== "code") return;
    if (digits.length < 6) return setError("There are six digits.");
    void run(
      "verify",
      () => auth.verifyOtp(step.email, digits),
      "Those digits are not right, or they have expired.",
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step.kind === "email") sendCode();
    if (step.kind === "code") verify(code);
  };
  const back = () => {
    setError(null);
    setStep({ kind: "email" });
  };
  const problem = (
    <p className="pa-alone__error" id="pa-problem" role="alert">
      {error}
    </p>
  );
  const described = error ? { "aria-invalid": true, "aria-describedby": "pa-problem" } : {};

  return (
    <main className="pa-page pa-alone">
      <header className="pa-date">
        <h1>
          <span className="pa-date__day">Akatsuki</span>{" "}
          <span className="pa-date__rest">Your mail, read and answered on one page</span>
        </h1>
      </header>
      <form key={step.kind} className="pa-alone__step" onSubmit={submit} noValidate>
        {step.kind === "email" && (
          <>
            <p className="pa-p">
              Sign in as{" "}
              <Field
                ref={field}
                label="Your email address"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
                {...described}
              />
              .
            </p>
            {problem}
            <div className="pa-acts">
              <Button type="submit" held={busy !== null}>
                {busy === "code" ? "Sending" : "Email me a code"}
              </Button>
              <Word onClick={sendLink} disabled={busy !== null}>
                {busy === "link" ? "Sending" : "Email me a link"}
              </Word>
              {loginProviders.map((p) => (
                <Word
                  key={p}
                  disabled={busy !== null}
                  onClick={() => void run(p, () => auth.signInSocial(p, callback))}
                >
                  Use {NAMES[p]}
                </Word>
              ))}
            </div>
          </>
        )}
        {step.kind === "code" && (
          <>
            <p className="pa-p">
              Six digits are on their way to <span className="pa-alone__address">{step.email}</span>. They are{" "}
              <Field
                ref={field}
                className="pa-field--code"
                label="The six digits"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                value={code}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(digits);
                  setError(null);
                  if (digits.length === 6 && digits !== code) verify(digits);
                }}
                {...described}
              />
              .
            </p>
            {problem}
            <div className="pa-acts">
              <Button type="submit" held={busy !== null || code.length < 6}>
                {busy === "verify" ? "Checking" : "Sign in"}
              </Button>
              <Word disabled={busy !== null} onClick={() => sendCode(step.email)}>
                {busy === "code" ? "Sending" : "Send new digits"}
              </Word>
              <Word onClick={back}>Use another address</Word>
            </div>
            {again && !error && (
              <p className="pa-quiet" role="status">
                New digits were sent. The old ones no longer work.
              </p>
            )}
          </>
        )}
        {step.kind === "link" && (
          <>
            <p className="pa-p" role="status">
              A link is on its way to <span className="pa-alone__address">{step.email}</span>. Open it in this
              browser and you are in.
            </p>
            {problem}
            <div className="pa-acts">
              <Word full onClick={back}>
                Use another address
              </Word>
            </div>
          </>
        )}
      </form>
      <p className="pa-alone__foot">
        {__AKATSUKI_MOCK__ && kind === "mock"
          ? "This is a demo. Any address works, and the digits are 123456."
          : "Open source, free for personal use."}
      </p>
    </main>
  );
}
