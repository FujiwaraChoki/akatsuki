// Sign-in (§6.4): magic link to `akatsuki://auth/callback`, email OTP, and Google / Microsoft when the server has
// them configured (EXPO_PUBLIC_LOGIN_PROVIDERS, D-332). Login identity only: mailboxes are connected separately.
import { AUTH_COPY } from "@akatsuki/ui/copy";
import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { Dot } from "../src/components/Brand";
import { Icon } from "../src/components/Icon";
import { Button, Field, Screen, Txt } from "../src/components/ui";
import { ENV } from "../src/env";
import { authClient, sendMagicLink, sendOtp, signInSocial, verifyOtp } from "../src/lib/auth";
import { useFold } from "../src/lib/fold";
import { useTheme } from "../src/theme/ThemeProvider";
import { isEmail } from "../src/vm/compose";
import { overlayFrame } from "../src/vm/split";

type Step = { kind: "email" } | { kind: "link_sent" } | { kind: "otp" };

const RESEND_SECONDS = 30;
const PROVIDER_TITLES = { google: "Continue with Google", microsoft: "Continue with Microsoft" } as const;

export default function SignIn() {
  const t = useTheme();
  const { width } = useWindowDimensions();
  // On an open iPhone Duo the form sits on the right-hand page, never across the fold.
  const fold = useFold();
  const page = overlayFrame(width, { left: 0, right: 0 }, fold).left;
  const session = authClient!.useSession();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step>({ kind: "email" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  if (session.data) return <Redirect href="/home" />;

  const address = email.trim().toLowerCase();
  const valid = isEmail(address);

  async function link() {
    if (!valid) return setError("Enter your email address.");
    setBusy("link");
    setError(null);
    const r = await sendMagicLink(address);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setCooldown(RESEND_SECONDS);
    setStep({ kind: "link_sent" });
  }

  async function otp() {
    if (!valid) return setError("Enter your email address.");
    setBusy("otp");
    setError(null);
    const r = await sendOtp(address);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setCooldown(RESEND_SECONDS);
    setStep({ kind: "otp" });
  }

  async function verify() {
    const c = code.replace(/\s/g, "");
    if (!/^\d{4,10}$/.test(c)) return setError("Enter the code from the email.");
    setBusy("verify");
    setError(null);
    const r = await verifyOtp(address, c);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    router.replace("/home");
  }

  async function social(provider: "google" | "microsoft") {
    setBusy(provider);
    setError(null);
    const r = await signInSocial(provider);
    setBusy(null);
    if (!r.ok) setError(r.error);
  }

  function changeAddress() {
    setCode("");
    setError(null);
    setStep({ kind: "email" });
  }

  const providers = ENV.env?.loginProviders ?? [];
  const enteringEmail = step.kind === "email";
  const title = enteringEmail ? "Akatsuki" : step.kind === "otp" ? "Enter your code" : AUTH_COPY.checkEmail;
  const subtitle = enteringEmail
    ? "Mail at the speed of thought."
    : step.kind === "otp"
      ? `We sent a sign-in code to ${address}.`
      : `We sent a link to ${address}. Open it on this device within 15 minutes.`;

  return (
    <Screen edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, marginLeft: page }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: t.space[3],
            paddingTop: t.space[4],
            paddingBottom: t.space[2],
            maxWidth: 456,
            width: "100%",
            alignSelf: "center",
          }}
        >
          <View style={{ flexGrow: 1 }} />
          <View style={{ marginBottom: 36, alignItems: "center", gap: t.space[1] }}>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 3 }}>
              <Txt
                accessibilityRole="header"
                variant="display"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  flexShrink: 1,
                  fontSize: enteringEmail ? 68 : 44,
                  lineHeight: enteringEmail ? 76 : 52,
                  letterSpacing: enteringEmail ? -1.5 : -0.8,
                }}
              >
                {title}
              </Txt>
              <Dot size={enteringEmail ? 11 : 7} />
            </View>
            <Txt tone="tertiary" style={{ textAlign: "center", fontSize: 17, lineHeight: 23 }}>
              {subtitle}
            </Txt>
          </View>

          {step.kind === "email" ? (
            <View style={{ gap: 12 }}>
              <View>
                <Field
                  accessibilityLabel="Email"
                  value={email}
                  onChangeText={(v) => {
                    setEmail(v);
                    setError(null);
                  }}
                  placeholder="Email address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  returnKeyType="send"
                  clearButtonMode="while-editing"
                  editable={!busy}
                  onSubmitEditing={otp}
                  error={error}
                  style={{ paddingLeft: 50, minHeight: 54, fontSize: 17, borderRadius: 17 }}
                />
                <View
                  pointerEvents="none"
                  style={{ position: "absolute", left: 17, height: 54, justifyContent: "center" }}
                >
                  <Icon name="mail" size={20} color={t.colors.muted} />
                </View>
              </View>
              <Button
                title={AUTH_COPY.sendCode}
                variant="brand"
                onPress={otp}
                busy={busy === "otp"}
                disabled={!!busy && busy !== "otp"}
                style={{ minHeight: 54 }}
              />
              <Button
                title={AUTH_COPY.sendLink}
                variant="ghost"
                onPress={link}
                busy={busy === "link"}
                disabled={!!busy && busy !== "link"}
              />
              {providers.length ? (
                <View style={{ gap: t.space[1] }}>
                  {providers.map((p) => (
                    <Button
                      key={p}
                      title={PROVIDER_TITLES[p]}
                      onPress={() => social(p)}
                      busy={busy === p}
                      disabled={!!busy && busy !== p}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {step.kind === "link_sent" ? (
            <View style={{ gap: t.space[1] }} accessibilityLiveRegion="polite">
              {error ? (
                <Txt variant="meta" tone="error">
                  {error}
                </Txt>
              ) : null}
              <Button
                title={cooldown > 0 ? `Send again in ${cooldown} s` : "Send again"}
                onPress={link}
                disabled={cooldown > 0 || busy === "otp"}
                busy={busy === "link"}
              />
              <Button
                title={AUTH_COPY.useCodeInstead}
                variant="ghost"
                onPress={otp}
                busy={busy === "otp"}
                disabled={cooldown > 0 || busy === "link"}
              />
              <Button
                title={AUTH_COPY.otherEmail}
                variant="ghost"
                onPress={changeAddress}
                disabled={!!busy}
              />
            </View>
          ) : null}

          {step.kind === "otp" ? (
            <View style={{ gap: 12 }}>
              <Field
                accessibilityLabel="Code"
                value={code}
                onChangeText={(v) => {
                  setCode(v);
                  setError(null);
                }}
                style={{ minHeight: 54, textAlign: "center", fontSize: 22, letterSpacing: 5 }}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                maxLength={10}
                returnKeyType="done"
                onSubmitEditing={verify}
                error={error}
                autoFocus
              />
              <Button
                title={AUTH_COPY.verify}
                variant="brand"
                onPress={verify}
                busy={busy === "verify"}
                disabled={busy === "otp"}
                style={{ minHeight: 54 }}
              />
              <Button
                title={cooldown > 0 ? `Send a new code in ${cooldown} s` : AUTH_COPY.resendCode}
                variant="ghost"
                onPress={otp}
                busy={busy === "otp"}
                disabled={cooldown > 0 || busy === "verify"}
              />
              <Button
                title={AUTH_COPY.otherEmail}
                variant="ghost"
                onPress={changeAddress}
                disabled={!!busy}
              />
            </View>
          ) : null}

          <View style={{ flexGrow: 1.4, minHeight: 24 }} />
          <View style={{ flexDirection: "row", justifyContent: "center", gap: t.space[3] }}>
            {(["Terms", "Privacy"] as const).map((page) => (
              <Pressable
                key={page}
                accessibilityRole="link"
                onPress={() => Linking.openURL(`https://akatsuki.vc/${page.toLowerCase()}`)}
                style={({ pressed }) => ({
                  minHeight: 44,
                  justifyContent: "center",
                  opacity: pressed ? 0.5 : 1,
                })}
              >
                <Txt variant="meta" tone="tertiary">
                  {page}
                </Txt>
              </Pressable>
            ))}
          </View>
          <Txt variant="caption" tone="muted" style={{ textAlign: "center" }}>
            Open source, free for personal use.
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
