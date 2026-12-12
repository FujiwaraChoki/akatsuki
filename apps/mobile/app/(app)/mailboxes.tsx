// Keep everyday mailboxes and Settings within reach. More reveals the less-used views.
import { formatKeys, getShortcut, keysFor } from "@akatsuki/shortcuts";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, useWindowDimensions } from "react-native";
import { Icon, type IconName } from "../../src/components/Icon";
import { Row, Section, showKeyHints, Txt } from "../../src/components/ui";
import { useKeyboard, useShortcuts } from "../../src/state/keyboard";
import { useMail } from "../../src/state/mail";
import { useTheme } from "../../src/theme/ThemeProvider";
import { MAILBOXES, type Mailbox, type MailboxId } from "../../src/vm/threadList";

const MAILBOX_ICON: Record<MailboxId, IconName> = {
  inbox: "inbox",
  starred: "star",
  snoozed: "clock",
  sent: "send",
  drafts: "file",
  all: "all",
  spam: "octagon",
  trash: "trash",
};

const additional = new Set<MailboxId>(["all", "spam", "trash"]);

export default function Mailboxes() {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const mail = useMail();
  const keyboard = useKeyboard();
  const { current } = useLocalSearchParams<{ current?: string }>();
  const [more, setMore] = useState(() => [...additional].some((key) => key === current));
  const check = <Icon name="check" size={17} color={t.colors.accentText} strokeWidth={2.25} />;
  const hint = (id: string) => {
    if (!showKeyHints(width)) return null;
    const k = keysFor(getShortcut(id), keyboard.platform, keyboard.keymap)[0];
    return k ? (
      <Txt variant="code" tone="muted">
        {formatKeys(k, keyboard.platform)}
      </Txt>
    ) : null;
  };
  useShortcuts("palette", { "palette.close": () => router.back() });
  const userLabels = mail.labels
    .filter((l) => l.labelKey.startsWith("l:") && !l.role && !l.hidden && !l.name.startsWith("Akatsuki/"))
    .sort((a, b) => a.name.localeCompare(b.name));
  const multi = mail.accounts.length > 1;
  const mailboxRow = (m: Mailbox) => (
    <Row
      key={m.id}
      icon={<Icon name={MAILBOX_ICON[m.id]} color={t.colors.muted} />}
      title={m.title}
      selected={m.id === current}
      right={m.id === current ? check : hint(m.shortcut)}
      onPress={() => {
        router.back();
        router.navigate({ pathname: "/inbox", params: { mailbox: m.id } });
      }}
    />
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.colors.background }}
      contentContainerStyle={{ paddingBottom: t.space[4] }}
    >
      <Section title="Mailboxes">
        <Row
          icon={<Icon name="home" color={t.colors.muted} />}
          title="Home"
          selected={current === "home"}
          right={current === "home" ? check : hint("go.home")}
          onPress={() => {
            router.back();
            router.navigate("/home");
          }}
        />
        {MAILBOXES.filter((m) => !additional.has(m.id)).map(mailboxRow)}
        <Row
          icon={<Icon name={more ? "chevron-up" : "chevron-down"} color={t.colors.muted} />}
          title={more ? "Less" : "More"}
          expanded={more}
          accessibilityHint="All mail, Spam, Trash, Reminders and Scheduled"
          onPress={() => setMore((open) => !open)}
        />
        {more ? MAILBOXES.filter((m) => additional.has(m.id)).map(mailboxRow) : null}
        {more ? (
          <Row
            icon={<Icon name="bell" color={t.colors.muted} />}
            title="Reminders"
            right={hint("go.reminders")}
            onPress={() => {
              router.back();
              router.push("/reminders");
            }}
          />
        ) : null}
        {more ? (
          <Row
            icon={<Icon name="clock" color={t.colors.muted} />}
            title="Scheduled"
            onPress={() => {
              router.back();
              router.push("/scheduled");
            }}
          />
        ) : null}
      </Section>
      <Section>
        <Row
          icon={<Icon name="settings" color={t.colors.muted} />}
          title="Settings"
          right={hint("settings.open") ?? <Icon name="chevron-right" color={t.colors.muted} size={14} />}
          onPress={() => {
            router.back();
            router.navigate("/settings");
          }}
        />
      </Section>
      {userLabels.length > 0 ? (
        <Section title="Labels">
          {userLabels.map((l) => (
            <Row
              key={l._id}
              icon={<Icon name="tag" color={t.colors.muted} />}
              selected={l.labelKey === current}
              right={l.labelKey === current ? check : null}
              title={l.name}
              detail={multi ? (mail.accountById.get(l.accountId)?.email ?? null) : null}
              onPress={() => {
                router.back();
                router.navigate({ pathname: "/inbox", params: { labelKey: l.labelKey, title: l.name } });
              }}
            />
          ))}
        </Section>
      ) : null}
    </ScrollView>
  );
}
