// Settings: short questions, each with the answer it has now. What needs one tap opens here; the rest has a page.
import { senderName } from "@akatsuki/ai/sender";
import { api } from "@akatsuki/convex";
import { useMutation, useQuery } from "convex/react";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { appVersion, deviceName, getDeviceId } from "../../src/lib/device";
import { easProjectId, obtainPushToken, type PushPermission, pushPermission } from "../../src/lib/push";
import { type Prefs, useMail } from "../../src/state/mail";
import {
  FULL_MODE_WARNING,
  type NotificationMode,
  needsWarning,
  permissionText,
} from "../../src/vm/notifications";
import { TextAction } from "../kit/Button";
import { ask } from "../kit/confirm";
import { type Choice, ChoiceSheet, Group, Page, Question } from "../kit/Page";
import { planWords } from "../logic/account";
import { blockedBy } from "../logic/rules";
import { useWriting } from "../state/consent";
import { deleteAccount, signOut } from "../state/leave";
import { tell, usePrefs } from "../state/prefs";
import { useShow, useShown } from "../state/show";
import { SPACE } from "../theme";

export type SettingsPage =
  | "ai"
  | "memory"
  | "snippets"
  | "accounts"
  | "labels"
  | "rules"
  | "people"
  | "photos"
  | "devices"
  | "help"
  | "name";
export const openPage = (page: SettingsPage) =>
  router.push({ pathname: "/settings/[page]", params: { page } });

const NOTIFY: readonly Choice<NotificationMode>[] = [
  { id: "private", label: "How many", text: "“3 new messages”. No name, subject or text leaves Akatsuki." },
  {
    id: "full",
    label: "Sender and subject",
    text: "Both pass through Expo and Apple, and stand on your lock screen.",
  },
  { id: "off", label: "Nothing" },
];
const UNDO: readonly Choice<Prefs["undoSendSeconds"]>[] = [5, 10, 20, 30, 0].map((id) => ({
  id: id as Prefs["undoSendSeconds"],
  label: id === 0 ? "Not at all" : `${id} seconds`,
}));
const PICTURES: readonly Choice<Prefs["remoteImages"]>[] = [
  {
    id: "block",
    label: "When I ask",
    text: "A picture can tell the sender that you opened the message, so you decide each time.",
  },
  {
    id: "proxy",
    label: "Always",
    text: "Loaded through Akatsuki. The sender may see that it was opened, but not from where.",
  },
];
const KEEP: readonly Choice<"yes" | "no">[] = [
  { id: "yes", label: "Yes, up to 300 MB", text: "They open at once, also without a connection." },
  { id: "no", label: "No", text: "Each is read from your provider when you open it." },
];
const THEME: readonly Choice<Prefs["theme"]>[] = [
  { id: "system", label: "Like the iPhone" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];
const KEYS: readonly Choice<Prefs["keymap"]>[] = [
  { id: "superhuman", label: "Superhuman’s" },
  { id: "gmail", label: "Gmail’s" },
];

const labelOf = <T extends string | number>(options: readonly Choice<T>[], id: T | undefined) =>
  options.find((o) => o.id === id)?.label ?? "";
const many = (n: number | undefined) => (n === undefined ? "" : n === 0 ? "None" : String(n));

type Open = null | "notify" | "undo" | "pictures" | "keep" | "theme" | "keys";

export function SettingsScreen() {
  const mail = useMail();
  const writing = useWriting();
  const { prefs, set } = usePrefs();
  const register = useMutation(api.devices.register);
  const ready = mail.entitled;
  const snippets = useQuery(api.snippets.list, ready ? {} : "skip");
  const rules = useQuery(api.rules.list, ready ? {} : "skip");
  const devices = useQuery(api.devices.list, {});
  const [open, setOpen] = useState<Open>(null);
  const [permission, setPermission] = useState<PushPermission>("undetermined");
  const close = () => setOpen(null);
  useEffect(() => {
    pushPermission()
      .then(setPermission)
      .catch(() => setPermission("unavailable"));
  }, []);
  const show = useShow();
  useShown("notifications", !!prefs, () => setOpen("notify"));
  useShown("pictures", !!prefs, () => setOpen("pictures"));

  const notify = async (mode: NotificationMode) => {
    const apply = async () => {
      if (!(await set({ notifications: mode })) || mode === "off") return;
      const { token, permission: p } = await obtainPushToken().catch(() => ({
        token: null,
        permission: "unavailable" as const,
      }));
      setPermission(p);
      if (token)
        await tell(
          register({
            deviceId: await getDeviceId(),
            kind: "mobile",
            name: deviceName(),
            appVersion: appVersion(),
            expoPushToken: token,
          }),
        );
    };
    if (needsWarning(prefs?.notifications ?? "private", mode))
      ask(
        {
          title: FULL_MODE_WARNING.title,
          text: FULL_MODE_WARNING.body,
          go: "Show them",
          stay: "Leave it",
          calm: true,
        },
        () => void apply(),
      );
    else await apply();
  };
  const erase = () =>
    ask(
      {
        title: "Delete your Akatsuki account?",
        text: "Your mailboxes are disconnected, and your settings and everything Akatsuki keeps for you are deleted. Your mail stays with your provider. This cannot be undone.",
        go: "Delete account",
      },
      () => void deleteAccount(mail.me?.entitlement.state === "selfhost"),
    );

  if (!prefs || !mail.me) return <Page title="Settings" />;
  const plan = planWords(mail.me.entitlement, mail.me.billing, Date.now(), mail.timeZone);
  const boxes = mail.accounts.filter((a) => a.status !== "removing");
  const broken = boxes.find((a) => a.status === "reauth_required");
  const own = mail.labels.filter(
    (l) => l.labelKey.startsWith("l:") && !l.role && !l.hidden && !l.pendingDelete,
  );
  const ordinary = rules?.filter((r) => blockedBy(r) === null);
  const pushNote =
    prefs.notifications === "off"
      ? null
      : easProjectId() === null
        ? "This build cannot receive notifications."
        : permissionText(permission, true);
  return (
    <Page title="Settings" testID="settings" atEnd={show === "plan"}>
      <Group>
        <Question
          testID="set-ai"
          q="Who writes first?"
          answer={writing.on && writing.provided ? "Akatsuki" : "You"}
          leads
          onPress={() => openPage("ai")}
        />
        <Question q="What Akatsuki knows about you" leads onPress={() => openPage("memory")} />
        <Question q="Templates" answer={many(snippets?.length)} leads onPress={() => openPage("snippets")} />
      </Group>

      <Group>
        <Question
          testID="set-accounts"
          q="Mailboxes"
          answer={broken ? "One needs you" : boxes.length === 1 ? boxes[0]!.email : many(boxes.length)}
          leads
          onPress={() => openPage("accounts")}
        />
        <Question q="Labels" answer={many(own.length)} leads onPress={() => openPage("labels")} />
        <Question
          q="Rules for new mail"
          answer={many(ordinary?.length)}
          leads
          onPress={() => openPage("rules")}
        />
        <Question q="Important and blocked people" leads onPress={() => openPage("people")} />
      </Group>

      <Group>
        <Question
          testID="set-notify"
          q="What do notifications show?"
          answer={pushNote ? "Not available" : labelOf(NOTIFY, prefs.notifications)}
          onPress={() => setOpen("notify")}
        />
        <Question
          q="How long can you undo a send?"
          answer={labelOf(UNDO, prefs.undoSendSeconds)}
          onPress={() => setOpen("undo")}
        />
        <Question
          q="Show pictures in mail?"
          answer={labelOf(PICTURES, prefs.remoteImages)}
          onPress={() => setOpen("pictures")}
        />
        <Question
          q="Whose photos do you see?"
          answer={prefs.contactPhotos ? "My contacts" : "Nobody"}
          leads
          onPress={() => openPage("photos")}
        />
        <Question
          q="Keep opened mail on this iPhone?"
          answer={prefs.cacheBodiesOnDevice ? "Yes" : "No"}
          onPress={() => setOpen("keep")}
        />
        <Question q="Light or dark?" answer={labelOf(THEME, prefs.theme)} onPress={() => setOpen("theme")} />
      </Group>

      <Group>
        <Question q="Gestures and keys" leads onPress={() => openPage("help")} />
        <Question
          q="Which keys do you know?"
          answer={labelOf(KEYS, prefs.keymap)}
          onPress={() => setOpen("keys")}
        />
      </Group>

      <Group>
        <Question
          q="Your name"
          answer={senderName(mail.me.name) || "Not set"}
          leads
          onPress={() => openPage("name")}
        />
        <Question testID="plan" q="Your plan" answer={plan.title} note={plan.detail} />
        <Question q="Devices" answer={many(devices?.length)} leads onPress={() => openPage("devices")} />
        <Question
          testID="sign-out"
          q="Sign out"
          note={mail.me.email ? `You are signed in as ${mail.me.email}.` : undefined}
          onPress={signOut}
        />
        <Question testID="delete-account" q="Delete account" tone="alert" onPress={erase} />
      </Group>

      <View style={{ flexDirection: "row", columnGap: 20, paddingHorizontal: SPACE.edge }}>
        <TextAction label="Terms" onPress={() => void Linking.openURL("https://akatsuki.vc/terms")} />
        <TextAction label="Privacy" onPress={() => void Linking.openURL("https://akatsuki.vc/privacy")} />
        <View style={{ flex: 1 }} />
        <TextAction label={`Version ${appVersion()}`} tone="faint" disabled onPress={() => {}} />
      </View>

      <ChoiceSheet
        open={open === "notify"}
        onClose={close}
        title="What do notifications show?"
        note={pushNote ?? undefined}
        value={prefs.notifications}
        options={NOTIFY}
        onPick={(m) => void notify(m)}
      />
      <ChoiceSheet
        open={open === "undo"}
        onClose={close}
        title="How long can you undo a send?"
        value={prefs.undoSendSeconds}
        options={UNDO}
        onPick={(undoSendSeconds) => void set({ undoSendSeconds })}
      />
      <ChoiceSheet
        open={open === "pictures"}
        onClose={close}
        title="Show pictures in mail?"
        value={prefs.remoteImages}
        options={PICTURES}
        onPick={(remoteImages) => void set({ remoteImages })}
      />
      <ChoiceSheet
        open={open === "keep"}
        onClose={close}
        title="Keep opened mail on this iPhone?"
        value={prefs.cacheBodiesOnDevice ? "yes" : "no"}
        options={KEEP}
        onPick={(v) => void set({ cacheBodiesOnDevice: v === "yes" })}
      />
      <ChoiceSheet
        open={open === "theme"}
        onClose={close}
        title="Light or dark?"
        value={prefs.theme}
        options={THEME}
        onPick={(theme) => void set({ theme })}
      />
      <ChoiceSheet
        open={open === "keys"}
        onClose={close}
        title="Which keys do you know?"
        note="For a keyboard you connect. Press ? on it to see what works."
        value={prefs.keymap}
        options={KEYS}
        onPick={(keymap) => void set({ keymap })}
      />
    </Page>
  );
}
