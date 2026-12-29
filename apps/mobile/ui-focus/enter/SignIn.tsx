// The way in: an address, then the code that was sent to it, or a link instead. No password, so nothing to forget.
import * as Linking from "expo-linking";
import { Redirect, router } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, TextInput, View } from "react-native";
import { ENV } from "../../src/env";
import { authClient, sendMagicLink, sendOtp, signInSocial, verifyOtp } from "../../src/lib/auth";
import * as haptics from "../../src/lib/haptics";
import { isEmail } from "../../src/vm/compose";
import { fieldStyle, GoButton, TextAction } from "../kit/Button";
import { Txt } from "../kit/Txt";
import { useShow } from "../state/show";
import { SPACE, TYPE, useFocus } from "../theme";
import { AskPage, Under } from "./Ask";

type Step = "email" | "code" | "link";
type Busy = null | "code" | "link" | "verify" | "google" | "microsoft";
type Result = { ok: true } | { ok: false; error: string };

const AGAIN_SECONDS = 30;
const PROVIDER = { google: "Google", microsoft: "Microsoft" } as const;

export function SignInScreen() {
  const { c } = useFocus();
  const show = useShow();
  const session = authClient!.useSession();
  const [step, setStep] = useState<Step>(show === "code" ? "code" : show === "link" ? "link" : "email");
  const [email, setEmail] = useState(show ? "you@example.com" : "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(0);
  const [wait, setWait] = useState(0);
  const working = useRef(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  if (session.data) return <Redirect href="/" />;

  const address = email.trim().toLowerCase();
  const fail = (text: string) => {
    haptics.warning();
    setProblem(text);
    AccessibilityInfo.announceForAccessibility(text);
  };
  /** One request at a time: Return and the button can both fire before a render. */
  const run = async (what: Busy, request: () => Promise<Result>, then?: () => void): Promise<boolean> => {
    if (working.current) return false;
    working.current = true;
    setBusy(what);
    setProblem(null);
    try {
      const r = await request();
      if (r.ok) then?.();
      else fail(r.error);
      return r.ok;
    } catch {
      fail("Signing in did not work. Check your connection and try again.");
      return false;
    } finally {
      working.current = false;
      setBusy(null);
    }
  };
  const complete = (): boolean => {
    if (isEmail(address)) return true;
    fail(address ? "That address is not complete." : "Write your address first.");
    field.current?.focus();
    return false;
  };
  const sendCode = () => {
    if (!complete()) return;
    void run(
      "code",
      () => sendOtp(address),
      () => {
        setCode("");
        setSent((n) => n + 1);
        setWait(AGAIN_SECONDS);
        setStep("code");
      },
    );
  };
  const sendLink = () => {
    if (!complete()) return;
    void run(
      "link",
      () => sendMagicLink(address),
      () => {
        setWait(AGAIN_SECONDS);
        setStep("link");
      },
    );
  };
  const verify = async (digits: string) => {
    if (digits.length < 6) return fail("The code has six digits.");
    const ok = await run(
      "verify",
      () => verifyOtp(address, digits),
      () => {
        haptics.success();
        router.replace("/");
      },
    );
    if (!ok) {
      setCode("");
      field.current?.focus();
    }
  };
  const other = () => {
    setProblem(null);
    setCode("");
    setStep("email");
  };

  const question = (text: string) => (
    <Txt size="ask" medium accessibilityRole="header">
      {text}
    </Txt>
  );
  const inner = { paddingHorizontal: SPACE.paper, paddingTop: 20, paddingBottom: 8 } as const;
  const foot = {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: SPACE.paper,
    paddingRight: 8,
    paddingBottom: 8,
  } as const;
  const big = [fieldStyle(c.ink, "ask"), { height: 52, lineHeight: undefined, fontSize: TYPE.ask.fontSize }];

  const providers = ENV.env?.loginProviders ?? [];
  const paper =
    step === "email" ? (
      <>
        <View style={inner}>
          {question("What is your email address?")}
          <TextInput
            ref={field}
            testID="email"
            accessibilityLabel="Your email address"
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              setProblem(null);
            }}
            placeholder="you@example.com"
            placeholderTextColor={c.faint}
            selectionColor={c.ink}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="go"
            submitBehavior="submit"
            onSubmitEditing={sendCode}
            style={big}
          />
          <Under problem={problem} />
        </View>
        <View style={foot}>
          <TextAction
            testID="send-link"
            label={busy === "link" ? "Sending a link" : "Send a link instead"}
            disabled={!!busy}
            onPress={sendLink}
            style={{ flexShrink: 1 }}
          />
          <View style={{ flex: 1 }} />
          <GoButton
            testID="send-code"
            label={busy === "code" ? "Sending" : "Send code"}
            held={busy === "code"}
            onPress={sendCode}
          />
        </View>
        {providers.length > 0 ? (
          <View style={{ marginHorizontal: SPACE.paper, borderTopWidth: 0.5, borderTopColor: c.line }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                flexWrap: "wrap",
                columnGap: 20,
                paddingVertical: 6,
              }}
            >
              <Txt tone="soft" style={{ flexGrow: 1 }}>
                Or with
              </Txt>
              {providers.map((p) => (
                <TextAction
                  key={p}
                  testID={`with-${p}`}
                  label={PROVIDER[p]}
                  spoken={`Continue with ${PROVIDER[p]}`}
                  tone="ink"
                  disabled={!!busy}
                  onPress={() =>
                    void run(
                      p,
                      () => signInSocial(p),
                      () => router.replace("/"),
                    )
                  }
                />
              ))}
            </View>
          </View>
        ) : null}
      </>
    ) : step === "code" ? (
      <>
        <View style={inner}>
          {question("What is the code?")}
          <TextInput
            ref={field}
            testID="code"
            autoFocus
            accessibilityLabel="Six digits from the email"
            value={code}
            onChangeText={(v) => {
              const digits = v.replace(/\D/g, "").slice(0, 6);
              setProblem(null);
              setCode(digits);
              // The last digit is the answer: nothing has to be pressed after it.
              if (digits.length === 6 && digits !== code) void verify(digits);
            }}
            placeholder="000000"
            placeholderTextColor={c.faint}
            selectionColor={c.ink}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            style={[...big, { letterSpacing: 8, fontVariant: ["tabular-nums"] }]}
          />
          <Under
            problem={problem}
            note={`${sent > 1 ? "A new one is on its way" : "It is on its way"} to ${address}.`}
          />
        </View>
        <View style={foot}>
          <TextAction
            testID="other-address"
            label="Other address"
            disabled={busy === "verify"}
            onPress={other}
          />
          <View style={{ width: 20 }} />
          <TextAction
            testID="new-code"
            label={busy === "code" ? "Sending" : wait > 0 ? `New code in ${wait}` : "New code"}
            spoken={wait > 0 ? `Send a new code, possible in ${wait} seconds` : "Send a new code"}
            disabled={wait > 0 || !!busy}
            onPress={sendCode}
          />
          <View style={{ flex: 1 }} />
          <GoButton
            testID="verify"
            label={busy === "verify" ? "Checking" : "Sign in"}
            held={busy === "verify" || code.length < 6}
            onPress={() => busy !== "verify" && void verify(code)}
          />
        </View>
      </>
    ) : (
      <>
        <View style={inner}>
          {question("Open the link in your mail.")}
          <Txt size="body" tone="soft" style={{ marginTop: 8 }}>
            {`It is on its way to ${address}. Open it on this phone and you are in.`}
          </Txt>
          <Under problem={problem} />
        </View>
        <View style={foot}>
          <TextAction label="Other address" onPress={other} />
          <View style={{ width: 20 }} />
          <TextAction
            label={wait > 0 ? `New link in ${wait}` : "New link"}
            disabled={wait > 0 || !!busy}
            onPress={sendLink}
          />
          <View style={{ flex: 1 }} />
          <TextAction
            testID="code-instead"
            tone="ink"
            label={busy === "code" ? "Sending" : "Use a code"}
            disabled={!!busy}
            onPress={sendCode}
            style={{ height: 52, paddingRight: 8 }}
          />
        </View>
      </>
    );

  return (
    <AskPage
      title="Your mail, already answered."
      lead="One person at a time, with a reply that is ready to send or to change."
      paper={paper}
      below={
        step === "email" ? (
          <View style={{ flexDirection: "row", justifyContent: "center", columnGap: 24 }}>
            {(["Terms", "Privacy"] as const).map((page) => (
              <TextAction
                key={page}
                label={page}
                size="small"
                onPress={() => void Linking.openURL(`https://akatsuki.vc/${page.toLowerCase()}`)}
              />
            ))}
          </View>
        ) : null
      }
    />
  );
}
