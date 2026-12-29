// Signing in: an address, then the code that was sent to it. A link, Google and Microsoft are the other ways. It
// decides who you are; which mail you read is the next page's question.
import { AUTH_COPY } from "@akatsuki/ui/copy";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, type TextInputInstance, View } from "react-native";
import { ENV } from "../../src/env";
import {
  acceptHandoff,
  authClient,
  sendMagicLink,
  sendOtp,
  signInSocial,
  verifyOtp,
} from "../../src/lib/auth";
import * as haptics from "../../src/lib/haptics";
import { isEmail } from "../../src/vm/compose";
import { STAGED_EMAIL, useStaged } from "../logic/demo";
import { Button } from "../parts/Button";
import { Field } from "../parts/Field";
import { KeyboardInset } from "../parts/keyboard";
import { Step } from "../parts/Step";
import { Inline, Type, Word } from "../parts/Type";
import { MARGIN, usePage } from "../theme";

const AGAIN = 30;
const CODE = 6;
const WITH = { google: "With Google", microsoft: "With Microsoft" } as const;
const LINE_OF_WORDS = {
  flexDirection: "row",
  flexWrap: "wrap",
  justifyContent: "center",
  columnGap: 28,
} as const;
type Result = { ok: true } | { ok: false; error: string };

export function SignIn() {
  return (
    <KeyboardInset>
      <Pages />
    </KeyboardInset>
  );
}

function Pages() {
  const p = usePage();
  const session = authClient!.useSession();
  const { step } = useStaged();
  const [at, setAt] = useState<"email" | "code" | "link">(
    step === "code" || step === "link" ? step : "email",
  );
  const [email, setEmail] = useState(step ? STAGED_EMAIL : "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const running = useRef(false);
  const codeField = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  if (session.data) return <Redirect href="/" />;

  const address = email.trim().toLowerCase();
  // The Return key and the button can both fire before the next render.
  const run = async (what: string, job: () => Promise<Result>, then?: () => void) => {
    if (running.current) return;
    running.current = true;
    setBusy(what);
    setProblem(null);
    try {
      const r = await job();
      if (r.ok) then?.();
      else {
        haptics.warning();
        setProblem(r.error);
      }
      return r.ok;
    } catch {
      setProblem("That did not reach Akatsuki. Check your connection and try again.");
    } finally {
      running.current = false;
      setBusy(null);
    }
    return false;
  };
  const checked = () => {
    if (isEmail(address)) return true;
    setProblem("Write your whole address, such as mara@example.com.");
    return false;
  };
  const sendCode = () => {
    if (!checked()) return;
    void run(
      "code",
      () => sendOtp(address),
      () => {
        setCode("");
        setWait(AGAIN);
        setAt("code");
      },
    );
  };
  const sendLink = () => {
    if (!checked()) return;
    void run(
      "link",
      () => sendMagicLink(address),
      () => {
        setWait(AGAIN);
        setAt("link");
      },
    );
  };
  const verify = async (value = code) => {
    if (!/^\d{4,10}$/.test(value)) return setProblem("The code has six digits.");
    const ok = await run(
      "verify",
      () => verifyOtp(address, value),
      () => router.replace("/"),
    );
    if (ok) return;
    setCode("");
    codeField.current?.focus();
  };
  const other = () => {
    setProblem(null);
    setAt("email");
  };
  const sentTo = (before: string, after: string) => (
    <Type as="past" ink="soft" style={{ marginTop: 14 }}>
      {before}
      <Inline ink="full" accessibilityHint="Changes the address" onPress={other}>
        {address}
      </Inline>
      {after}
    </Type>
  );
  const again = (what: string) => (wait > 0 ? `${what} in ${wait} s` : what);

  if (at === "code")
    return (
      <Step
        id="code"
        title="Enter the code."
        text={sentTo("It is on its way to ", ".")}
        top={<Word onPress={other}>Back</Word>}
        room={150}
        below={
          <>
            <Button
              title={busy === "verify" ? "Signing in" : AUTH_COPY.verify}
              disabled={busy !== null || code.length < 4}
              onPress={() => void verify()}
            />
            <View style={LINE_OF_WORDS}>
              <Word ink="soft" disabled={wait > 0 || busy !== null} onPress={sendCode}>
                {again(AUTH_COPY.resendCode)}
              </Word>
              <Word ink="soft" disabled={busy !== null} onPress={sendLink}>
                Send a link instead
              </Word>
            </View>
          </>
        }
      >
        <Field
          ref={codeField}
          label="Code from the email"
          bare
          big
          autoFocus
          value={code}
          onChangeText={(v) => {
            const digits = v.replace(/\D/g, "");
            setCode(digits);
            setProblem(null);
            if (digits.length === CODE && code.length < CODE) void verify(digits);
          }}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={10}
          onSubmitEditing={() => void verify()}
          submitBehavior="submit"
          problem={problem}
        />
      </Step>
    );

  if (at === "link")
    return (
      <Step
        id="link"
        title="Open the link."
        text={sentTo("It was sent to ", ". It works on this phone, for 15 minutes.")}
        top={<Word onPress={other}>Back</Word>}
        room={150}
        below={
          <>
            <Button
              quiet
              title={again("Send it again")}
              disabled={wait > 0 || busy !== null}
              onPress={sendLink}
            />
            <Center>
              <Word ink="soft" disabled={busy !== null} onPress={sendCode}>
                {AUTH_COPY.useCodeInstead}
              </Word>
            </Center>
          </>
        }
      >
        {problem ? (
          <Type ink="accent" accessibilityLiveRegion="polite">
            {problem}
          </Type>
        ) : null}
      </Step>
    );

  const providers = ENV.env?.loginProviders ?? [];
  return (
    <Step
      id="email"
      title={"Your mail,\nwritten as a page."}
      text="Akatsuki reads it, says what needs you and has the answer ready."
      top={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Type as="word">Akatsuki</Type>
          <View
            style={{ width: 7, height: 7, borderRadius: 4, marginTop: 5, backgroundColor: p.ink.accent }}
          />
        </View>
      }
      room={110 + (providers.length > 0 ? 60 : 0)}
      below={
        <>
          <Button
            title={busy === "code" ? "Sending" : AUTH_COPY.sendCode}
            disabled={busy !== null}
            onPress={sendCode}
          />
          {providers.length > 0 ? (
            <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
              {providers.map((x) => (
                <Button
                  key={x}
                  quiet
                  title={WITH[x]}
                  hint="Signs you in"
                  disabled={busy !== null}
                  onPress={() => void run(x, () => signInSocial(x))}
                  style={{ flex: 1, paddingHorizontal: 8 }}
                />
              ))}
            </View>
          ) : null}
          <View style={LINE_OF_WORDS}>
            {(["Terms", "Privacy"] as const).map((x) => (
              <Word
                key={x}
                as="note"
                ink="faint"
                accessibilityRole="link"
                onPress={() => void Linking.openURL(`https://akatsuki.vc/${x.toLowerCase()}`)}
              >
                {x}
              </Word>
            ))}
          </View>
        </>
      }
    >
      <Field
        label="Your email address"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setProblem(null);
        }}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="send"
        submitBehavior="submit"
        onSubmitEditing={sendCode}
        editable={busy === null}
        problem={problem}
        note="There is no password. A new address starts a new account."
      />
    </Step>
  );
}

function Center({ children }: { children: ReactNode }) {
  return <View style={{ alignItems: "center" }}>{children}</View>;
}

/** Where a sign-in link leads: it is finished, or says why it cannot be. */
export function Callback() {
  const p = usePage();
  const params = useLocalSearchParams<{ code?: string; error?: string }>();
  const [problem, setProblem] = useState<string | null>(null);
  const { code, error } = params;
  useEffect(() => {
    let alive = true;
    void acceptHandoff({ ...(code ? { code } : {}), ...(error ? { error } : {}) })
      .catch((): Result => ({ ok: false, error: "Akatsuki could not be reached. Ask for a new link." }))
      .then((r) => {
        if (!alive) return;
        if (r.ok) router.replace("/");
        else setProblem(r.error);
      });
    return () => {
      alive = false;
    };
  }, [code, error]);
  if (problem === null)
    return (
      <View style={{ flex: 1, justifyContent: "center", padding: MARGIN, backgroundColor: p.paper }}>
        <ActivityIndicator color={p.ink.faint} accessibilityLabel="Signing you in" />
      </View>
    );
  return (
    <KeyboardInset>
      <Step
        id="failed"
        title="That link did not work."
        text={problem}
        below={<Button title="Back to signing in" onPress={() => router.replace("/sign-in")} />}
      />
    </KeyboardInset>
  );
}
