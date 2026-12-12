// Settings: account, plan status (no purchase, §13.1), mailboxes, notifications (§14.2), appearance, sending,
// privacy, AI providers, devices, shortcuts, account deletion.

import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { discoverImapSettings } from "@akatsuki/wire";
import { useMutation, useQuery } from "convex/react";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { type ReactNode, useEffect, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { Header } from "../../../src/components/Header";
import { Icon, type IconName } from "../../../src/components/Icon";
import { SenderAvatar } from "../../../src/components/SenderAvatar";
import { SheetModal } from "../../../src/components/SheetModal";
import {
  Button,
  Chip,
  Choice,
  Divider,
  Field,
  Row,
  Screen,
  Section,
  Toggle,
  Txt,
} from "../../../src/components/ui";
import { api as apiClient, worker } from "../../../src/lib/clients";
import { appVersion, deviceName, getDeviceId } from "../../../src/lib/device";
import { errorText } from "../../../src/lib/errors";
import { easProjectId, obtainPushToken, type PushPermission, pushPermission } from "../../../src/lib/push";
import { signOutEverywhereOnDevice } from "../../../src/lib/session";
import { useShortcuts } from "../../../src/state/keyboard";
import { useMail } from "../../../src/state/mail";
import { leaveMailTab, useMailDock } from "../../../src/state/tabBar";
import { showToast } from "../../../src/state/toasts";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { defaultProfile, egressView, settingsOrEmpty } from "../../../src/vm/aiSettings";
import {
  applyDiscovery,
  discoveryNote,
  domainToDetect,
  EMPTY_IMAP_FORM,
  editImapField,
  type ImapForm as ImapFormState,
  imapConnectBody,
  imapProblems,
  tlsLabel,
  toggleTls,
} from "../../../src/vm/imapForm";
import {
  FULL_MODE_WARNING,
  NOTIFICATION_MODES,
  type NotificationMode,
  needsWarning,
  permissionText,
} from "../../../src/vm/notifications";
import { planStatus } from "../../../src/vm/plan";

const CONNECT_RETURN = "akatsuki://connected";
const UNDO_CHOICES = [0, 5, 10, 20, 30];

function ImapForm({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const [f, setF] = useState<ImapFormState>(EMPTY_IMAP_FORM);
  const [busy, setBusy] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edit = (k: Parameters<typeof editImapField>[1]) => (v: string) => {
    setError(null);
    setF((x) => editImapField(x, k, v));
  };

  // Autodetect (§6.7 step 5): 600 ms after the address stops changing, ask the worker, else guess.
  const { email: typedEmail, detectedFor } = f;
  useEffect(() => {
    const domain = domainToDetect({ email: typedEmail, detectedFor });
    if (!domain || !visible) return;
    const email = typedEmail;
    let live = true;
    const id = setTimeout(() => {
      setDetecting(true);
      discoverImapSettings(email, worker ? () => worker!.discoverImap(email.trim()) : null)
        .then((d) => {
          if (live && d) setF((x) => (x.email === email ? applyDiscovery(x, d, domain) : x));
        })
        .finally(() => live && setDetecting(false));
    }, 600);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [typedEmail, detectedFor, visible]);

  const problems = imapProblems(f);
  const submit = async () => {
    if (!worker || problems.length > 0) return;
    setBusy(true);
    setError(null);
    try {
      await worker.connectImap(imapConnectBody(f));
      setF(EMPTY_IMAP_FORM);
      onClose();
      showToast({ id: "imap", text: "Mailbox connected. The first sync is running." });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const note = discoveryNote(f);
  return (
    <SheetModal visible={visible} presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView
        style={{ backgroundColor: t.colors.background }}
        contentContainerStyle={{ padding: t.space[2], gap: t.space[2] }}
        keyboardShouldPersistTaps="handled"
      >
        <Txt variant="title">Connect IMAP</Txt>
        <Txt variant="meta" tone="muted">
          Your password goes to the Akatsuki sync server once over TLS, is encrypted there, and never comes
          back to any device.
        </Txt>
        <Field
          label="Email"
          value={f.email}
          onChangeText={edit("email")}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
        />
        <Field
          label="Password"
          value={f.password}
          onChangeText={edit("password")}
          secureTextEntry
          autoCapitalize="none"
          textContentType="password"
        />
        {detecting ? (
          <Txt variant="meta" tone="muted" accessibilityLiveRegion="polite">
            Looking up the servers for this address…
          </Txt>
        ) : note ? (
          <Txt
            variant="meta"
            tone={f.appPasswordRequired ? "secondary" : "muted"}
            accessibilityLiveRegion="polite"
          >
            {note}
          </Txt>
        ) : null}
        <Field
          label="Username"
          value={f.username}
          onChangeText={edit("username")}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Usually the email address"
        />
        <Field
          label="IMAP server"
          value={f.imapHost}
          onChangeText={edit("imapHost")}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="imap.example.com"
        />
        <Field
          label="IMAP port"
          value={f.imapPort}
          onChangeText={edit("imapPort")}
          keyboardType="number-pad"
        />
        <Chip label={`Security: ${tlsLabel(f.imapTls)}`} onPress={() => setF((x) => toggleTls(x, "imap"))} />
        <Field
          label="SMTP server"
          value={f.smtpHost}
          onChangeText={edit("smtpHost")}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="smtp.example.com"
        />
        <Field
          label="SMTP port"
          value={f.smtpPort}
          onChangeText={edit("smtpPort")}
          keyboardType="number-pad"
        />
        <Chip label={`Security: ${tlsLabel(f.smtpTls)}`} onPress={() => setF((x) => toggleTls(x, "smtp"))} />
        {error ? (
          <Txt variant="meta" tone="error" accessibilityLiveRegion="polite">
            {error}
          </Txt>
        ) : null}
        <Button
          title="Connect"
          variant="primary"
          busy={busy}
          onPress={submit}
          disabled={problems.length > 0}
        />
        {problems.length > 0 && (f.email || f.password) ? (
          <Txt variant="meta" tone="muted">
            {problems[0]}
          </Txt>
        ) : null}
        <Button title="Cancel" variant="ghost" onPress={onClose} />
      </ScrollView>
    </SheetModal>
  );
}

const THEMES = { system: "System", light: "Light", dark: "Dark" } as const;

function undoLabel(seconds: number) {
  return seconds === 0 ? "Off" : `${seconds} seconds`;
}

/** Show the current value in the row. Open short pickers inline and push longer lists. */
function Setting({
  title,
  icon,
  value,
  detail,
  children,
  onPress,
}: {
  title: string;
  icon: IconName;
  value?: string;
  detail?: string;
} & ({ children: ReactNode; onPress?: never } | { onPress: () => void; children?: never })) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Row
        title={title}
        detail={detail}
        icon={
          <View style={{ width: 24, alignItems: "center" }}>
            <Icon name={icon} color={icon === "plus" ? t.colors.accentText : t.colors.secondary} />
          </View>
        }
        expanded={onPress ? undefined : open}
        onPress={onPress ?? (() => setOpen((v) => !v))}
        right={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, maxWidth: "48%" }}>
            {value ? (
              <Txt tone="muted" style={{ flexShrink: 1 }} numberOfLines={1}>
                {value}
              </Txt>
            ) : null}
            <Icon
              name={onPress ? "chevron-right" : open ? "chevron-up" : "chevron-down"}
              size={14}
              color={t.colors.muted}
            />
          </View>
        }
      />
      {open ? (
        <>
          <Divider inset={52} />
          <View style={{ paddingLeft: t.space[4], paddingVertical: t.space["0_5"] }}>{children}</View>
        </>
      ) : null}
    </View>
  );
}

export default function Settings() {
  const t = useTheme();
  const mail = useMail();
  const updatePrefs = useMutation(api.me.updatePrefs);
  const register = useMutation(api.devices.register);
  const removeAccount = useMutation(api.accounts.remove);
  const removeDevice = useMutation(api.devices.remove);
  const deleteAccount = useMutation(api.me.deleteAccount);
  const devices = useQuery(api.devices.list, {});
  const ai = settingsOrEmpty(useQuery(api.ai.getSettings, {}));
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [permission, setPermission] = useState<PushPermission>("undetermined");
  const [imap, setImap] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const prefs = mail.prefs;

  useEffect(() => {
    getDeviceId().then(setDeviceId);
    pushPermission()
      .then(setPermission)
      .catch(() => setPermission("unavailable"));
  }, []);

  const dock = useMailDock();
  useShortcuts("list", { "nav.back": leaveMailTab });

  const patch = (p: Parameters<typeof updatePrefs>[0]["patch"]) =>
    updatePrefs({ patch: p }).catch((err) => showToast({ id: "prefs", text: errorText(err), tone: "error" }));

  const setNotifications = async (mode: NotificationMode) => {
    const apply = async () => {
      await patch({ notifications: mode });
      if (mode === "off" || !deviceId) return;
      const { token, permission: p } = await obtainPushToken().catch(() => ({
        token: null,
        permission: "unavailable" as const,
      }));
      setPermission(p);
      if (token)
        await register({
          deviceId,
          kind: "mobile",
          name: deviceName(),
          appVersion: appVersion(),
          expoPushToken: token,
        });
    };
    if (needsWarning(prefs?.notifications ?? "private", mode))
      Alert.alert(FULL_MODE_WARNING.title, FULL_MODE_WARNING.body, [
        { text: FULL_MODE_WARNING.cancel, style: "cancel" },
        { text: FULL_MODE_WARNING.confirm, onPress: () => void apply() },
      ]);
    else await apply();
  };

  const connect = async (provider: "google" | "microsoft", accountId?: string) => {
    if (!worker) return;
    setConnecting(provider);
    try {
      const { authorizeUrl } = await worker.connectStart(provider, {
        returnTo: CONNECT_RETURN,
        ...(accountId ? { accountId: accountId as Id<"mailAccounts"> } : {}),
      });
      const result = await WebBrowser.openAuthSessionAsync(authorizeUrl, CONNECT_RETURN);
      if (result.type === "success") {
        const url = new URL(result.url);
        const grant = url.searchParams.get("grant");
        if (url.searchParams.get("status") === "pending" && grant) {
          // The worker creates the account only for the user who started the flow (D-395).
          const done = await worker.connectComplete({ grant });
          showToast({
            id: "connect",
            text: done.reconnected ? "Mailbox reconnected." : "Mailbox connected. The first sync is running.",
          });
        } else
          showToast({
            id: "connect",
            text: errorText({
              code: url.searchParams.get("code") ?? "internal",
              message: "",
              retryable: false,
            }),
            tone: "error",
          });
      }
    } catch (err) {
      showToast({ id: "connect", text: errorText(err), tone: "error" });
    } finally {
      setConnecting(null);
    }
  };

  const confirmRemoveAccount = (accountId: string, email: string) =>
    Alert.alert(
      `Remove ${email}?`,
      "Akatsuki stops syncing it and deletes its data here. Mail stays at your provider.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            removeAccount({ accountId: accountId as Id<"mailAccounts"> }).catch((err) =>
              showToast({ id: "rm", text: errorText(err), tone: "error" }),
            ),
        },
      ],
    );

  const signOut = () =>
    Alert.alert(
      "Sign out?",
      "Cached mail, drafts saved on this phone and AI keys on this phone are removed.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign out",
          style: "destructive",
          onPress: () => signOutEverywhereOnDevice().then(() => router.replace("/sign-in")),
        },
      ],
    );

  const confirmDelete = () =>
    Alert.alert(
      "Delete your Akatsuki account?",
      "This removes your connected mailboxes from Akatsuki, your settings and everything Akatsuki stores for you. Mail at your providers is not touched. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: async () => {
            if (mail.me?.entitlement.state !== "selfhost") {
              try {
                if (!apiClient) throw new Error("Billing unavailable");
                await apiClient.cancel({ immediately: true });
              } catch {
                showToast({
                  id: "delete",
                  text: "Couldn't confirm cancellation. Your account is still open. Please try again.",
                  tone: "error",
                });
                return;
              }
            }
            try {
              await deleteAccount({ confirm: "DELETE" });
              await signOutEverywhereOnDevice();
              router.replace("/sign-in");
            } catch (err) {
              showToast({ id: "delete", text: errorText(err), tone: "error" });
            }
          },
        },
      ],
    );

  const plan = planStatus(mail.me?.entitlement, mail.me?.billing, Date.now(), mail.timeZone);
  const aiDefault = defaultProfile(ai);
  const notifMode = prefs?.notifications ?? "private";
  const permText = permissionText(permission, easProjectId() !== null);

  const name = mail.me?.name || mail.me?.email || "Signed in";
  const theme = prefs?.theme ?? "system";
  const keymap = prefs?.keymap ?? "superhuman";
  const undo = prefs?.undoSendSeconds ?? 10;

  return (
    <Screen>
      <Header title="Settings" onBack={dock ? leaveMailTab : undefined} variant={dock ? "page" : "large"} />
      <ScrollView
        contentContainerStyle={{
          paddingBottom: t.space[8],
          width: "100%",
          maxWidth: 700,
          alignSelf: "center",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 22,
            paddingTop: 20,
            gap: 16,
          }}
        >
          <SenderAvatar name={name} email={mail.me?.email ?? null} size={60} />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt variant="title" style={{ fontSize: 21, lineHeight: 26 }}>
              {name}
            </Txt>
            {mail.me?.name ? <Txt tone="tertiary">{mail.me.email}</Txt> : null}
            <Txt variant="meta" tone="muted">
              {plan.title}
            </Txt>
          </View>
        </View>

        <Section title="Mailboxes">
          {mail.accounts.map((a) => {
            const provider = a.provider === "gmail" ? "Gmail" : a.provider === "graph" ? "Outlook" : "IMAP";
            const status =
              a.status === "live"
                ? "Connected"
                : a.status === "reauth_required"
                  ? "Sign in again"
                  : a.status.replaceAll("_", " ");
            return (
              <Setting key={a._id} icon="mail" title={a.email} detail={`${provider} · ${status}`}>
                {a.status === "reauth_required" && a.provider !== "imap" ? (
                  <Button
                    title="Reconnect"
                    variant="ghost"
                    busy={!!connecting}
                    onPress={() => connect(a.provider === "gmail" ? "google" : "microsoft", a._id)}
                  />
                ) : null}
                <Button
                  title="Remove mailbox"
                  variant="destructive"
                  onPress={() => confirmRemoveAccount(a._id, a.email)}
                />
              </Setting>
            );
          })}
          {mail.entitled ? (
            <Setting title="Add mailbox" icon="plus">
              <Row
                title={connecting === "google" ? "Connecting Gmail…" : "Gmail"}
                onPress={connecting ? undefined : () => connect("google")}
              />
              <Row
                title={connecting === "microsoft" ? "Connecting Outlook…" : "Outlook"}
                onPress={connecting ? undefined : () => connect("microsoft")}
              />
              <Row title="Other (IMAP)" onPress={connecting ? undefined : () => setImap(true)} />
            </Setting>
          ) : (
            <Row title="Connecting mailboxes needs an active plan" />
          )}
        </Section>

        <Section title="Preferences">
          <Setting title="Appearance" icon="appearance" value={THEMES[theme]}>
            {(["system", "light", "dark"] as const).map((th) => (
              <Choice
                key={th}
                title={THEMES[th]}
                selected={theme === th}
                onPress={() => patch({ theme: th })}
              />
            ))}
          </Setting>
          <Setting
            title="Notifications"
            icon="bell"
            value={NOTIFICATION_MODES.find((m) => m.mode === notifMode)?.title}
          >
            {NOTIFICATION_MODES.map((m) => (
              <Choice
                key={m.mode}
                title={m.title}
                detail={m.detail}
                selected={notifMode === m.mode}
                onPress={() => void setNotifications(m.mode)}
              />
            ))}
            {permText ? (
              <Txt variant="meta" tone="muted" style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
                {permText}
              </Txt>
            ) : null}
          </Setting>
          <Setting title="Undo send" icon="undo" value={undoLabel(undo)}>
            {UNDO_CHOICES.map((s) => (
              <Choice
                key={s}
                title={undoLabel(s)}
                selected={undo === s}
                onPress={() => patch({ undoSendSeconds: s })}
              />
            ))}
          </Setting>
          <Setting
            title="AI"
            icon="sparkle"
            value={aiDefault?.label ?? "Off"}
            detail={aiDefault ? egressView(aiDefault).text : undefined}
            onPress={() => router.push("/settings/ai")}
          />
          <Setting title="Keyboard" icon="keyboard" value={keymap === "gmail" ? "Gmail" : "Superhuman"}>
            <Choice
              title="Superhuman keys"
              selected={keymap === "superhuman"}
              onPress={() => patch({ keymap: "superhuman" })}
            />
            <Choice
              title="Gmail keys"
              selected={keymap === "gmail"}
              onPress={() => patch({ keymap: "gmail" })}
            />
            <Row
              title="Keyboard shortcuts"
              detail="For an external keyboard"
              onPress={() => router.push("/settings/shortcuts")}
            />
          </Setting>
        </Section>

        <Section title="Mail">
          <Setting title="Labels" icon="tag" onPress={() => router.push("/settings/labels")} />
          <Setting title="Snippets" icon="file" onPress={() => router.push("/settings/snippets")} />
          <Setting title="Scheduled messages" icon="clock" onPress={() => router.push("/scheduled")} />
        </Section>

        <Section title="Privacy">
          <Row
            title="Load remote images"
            detail="Images load through the Akatsuki image proxy, so senders do not see your address or location."
            right={
              <Toggle
                accessibilityLabel="Load remote images"
                value={prefs?.remoteImages === "proxy"}
                onValueChange={(v) => {
                  void patch({ remoteImages: v ? "proxy" : "block" });
                }}
              />
            }
          />
          <Row
            title="Keep messages on this phone"
            detail="Opened and prefetched messages are cached here (up to 300 MB) for speed and offline reading."
            right={
              <Toggle
                accessibilityLabel="Keep messages on this phone"
                value={prefs?.cacheBodiesOnDevice ?? true}
                onValueChange={(v) => {
                  void patch({ cacheBodiesOnDevice: v });
                }}
              />
            }
          />
        </Section>

        <Section title="Devices">
          {(devices ?? []).map((d) => (
            <Row
              key={d._id}
              title={d.name}
              detail={d.deviceId === deviceId ? "This device" : `${d.kind} · ${d.appVersion}`}
              right={
                d.deviceId === deviceId ? null : (
                  <Button
                    title="Remove"
                    variant="destructive"
                    onPress={() =>
                      removeDevice({ deviceId: d.deviceId }).catch((err) =>
                        showToast({ id: "dev", text: errorText(err), tone: "error" }),
                      )
                    }
                  />
                )
              }
            />
          ))}
        </Section>

        <Section title="About" footer="Akatsuki is open source, free for personal use.">
          <Row title="Version" detail={appVersion()} />
          <Row title="Terms" onPress={() => Linking.openURL("https://akatsuki.vc/terms")} />
          <Row title="Privacy" onPress={() => Linking.openURL("https://akatsuki.vc/privacy")} />
        </Section>

        <Section title="Account">
          <Row title={plan.title} detail={plan.detail} />
          <Button title="Sign out" variant="ghost" onPress={signOut} />
          <Button title="Delete account" variant="destructive" onPress={confirmDelete} />
        </Section>
      </ScrollView>
      <ImapForm visible={imap} onClose={() => setImap(false)} />
    </Screen>
  );
}
