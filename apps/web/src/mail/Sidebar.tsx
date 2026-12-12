// The account menu owns switching. Inbox splits live in the inbox header.
import { SPLIT_OTHER } from "@akatsuki/mail-model";
import {
  Avatar,
  Kbd,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from "@akatsuki/ui";
import { useEffect, useState } from "react";
import { Link, navigate } from "../app/router.tsx";
import { formatRoute, type MailboxView, sameView, VIEW_TITLES } from "../app/routes.ts";
import type { LabelView, MailAccountView, SplitView } from "../backend/types.ts";
import { IconChevronDown } from "../components/Icons.tsx";
import { countLabel } from "../lib/format.ts";

export interface SidebarProps {
  view: MailboxView | null;
  accountId?: string;
  accounts: readonly MailAccountView[];
  labels: readonly LabelView[];
  counts: Record<string, number> | undefined;
  onOpenPalette: () => void;
  onOpenHelp: () => void;
  onSignOut: () => void;
  onConnect: () => void;
  onOpenSettings: () => void;
}

type Mailbox = Exclude<MailboxView, { kind: "label" }>;

const PRIMARY: Mailbox[] = [
  { kind: "home" },
  { kind: "inbox" },
  { kind: "sys", name: "starred" },
  { kind: "sys", name: "snoozed" },
  { kind: "sys", name: "drafts" },
  { kind: "sys", name: "sent" },
];

const MORE: Mailbox[] = [
  { kind: "reminders" },
  { kind: "sys", name: "all" },
  { kind: "sys", name: "spam" },
  { kind: "sys", name: "trash" },
];

/** Labels worth listing: user labels, categories, keywords and non-system folders that are not hidden. */
export function visibleLabels(labels: readonly LabelView[]): LabelView[] {
  return labels
    .filter(
      (l) => !l.hidden && !l.pendingDelete && l.kind !== "system" && l.role !== "archive" && l.role !== "all",
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The unread-count keys the sidebar and split tabs ask for (≤ 30, the server cap). */
export function countKeys(splits: readonly SplitView[], labels: readonly LabelView[]): string[] {
  const keys = [
    "sys:inbox",
    "sys:spam",
    ...splits.filter((s) => s.showCount).map((s) => s.labelKey),
    SPLIT_OTHER,
  ];
  for (const l of visibleLabels(labels)) if (!keys.includes(l.labelKey)) keys.push(l.labelKey);
  return keys.slice(0, 30);
}

const STATUS_COPY: Record<MailAccountView["status"], string | null> = {
  connecting: "Connecting",
  initial_sync: "Syncing",
  live: null,
  degraded: "Delayed",
  reauth_required: "Reconnect",
  paused: "Paused",
  removing: "Removing",
};

const PROVIDER_KIND: Record<string, string> = { gmail: "Gmail", graph: "Outlook", imap: "IMAP" };

function Count({ n }: { n: number | undefined }) {
  return <span className="ak-sidebar__count">{n ? countLabel(n) : ""}</span>;
}

export function Sidebar(props: SidebarProps) {
  const { view, accountId, accounts, labels, counts } = props;
  const href = (v: MailboxView) => formatRoute({ name: "mail", view: v, ...(accountId && { accountId }) });
  const shownLabels = visibleLabels(labels);
  const multi = accounts.length > 1;
  const current = multi ? accounts.find((a) => a._id === accountId) : accounts[0];
  const switchLabel = current?.email ?? (multi ? "All inboxes" : "Accounts");
  const accountHref = (id?: string) =>
    formatRoute({ name: "mail", view: view ?? { kind: "inbox" }, ...(id && { accountId: id }) });
  const activeExtra = MORE.find((v) => view && sameView(view, v));
  const [expanded, setExpanded] = useState(!!activeExtra);
  useEffect(() => {
    // A shortcut or deep link should reveal the active folder too.
    if (activeExtra) setExpanded(true);
  }, [activeExtra]);

  const mailbox = (v: Mailbox) => {
    const label = VIEW_TITLES[v.kind === "sys" ? v.name : v.kind];
    const active = view && (sameView(view, v) || (v.kind === "inbox" && view.kind === "inbox"));
    const n =
      v.kind === "home"
        ? counts?.home
        : v.kind === "inbox"
          ? counts?.["sys:inbox"]
          : v.kind === "sys" && v.name === "spam"
            ? counts?.["sys:spam"]
            : undefined;
    return (
      <li key={label}>
        <Link href={href(v)} className="ak-sidebar__item" aria-current={active ? "page" : undefined}>
          <span className="ak-sidebar__label">{label}</span>
          <Count n={n} />
        </Link>
      </li>
    );
  };

  return (
    <nav className="ak-sidebar" aria-label="Mailboxes">
      <Menu>
        <MenuTrigger>
          <button type="button" className="ak-sidebar__switch" aria-label={`${switchLabel}, account menu`}>
            {current && <Avatar email={current.email} name={current.displayName} size="sm" decorative />}
            <span className="ak-sidebar__switch-name">{switchLabel}</span>
            <IconChevronDown />
          </button>
        </MenuTrigger>
        <MenuContent align="start" className="ak-sidebar__menu">
          {multi ? (
            <>
              <MenuItem aria-current={!current || undefined} onSelect={() => navigate(accountHref())}>
                All inboxes
              </MenuItem>
              {accounts.map((a) => (
                <MenuItem
                  key={a._id}
                  aria-current={a === current || undefined}
                  onSelect={() => navigate(accountHref(a._id))}
                >
                  <Avatar email={a.email} name={a.displayName} size="sm" decorative />
                  {a.displayName && a.displayName !== a.email ? `${a.displayName} · ` : ""}
                  {a.email}
                  {STATUS_COPY[a.status] && ` · ${STATUS_COPY[a.status]}`}
                </MenuItem>
              ))}
              <MenuSeparator />
            </>
          ) : (
            current && (
              <MenuLabel>
                {current.displayName || PROVIDER_KIND[current.provider]} ·{" "}
                {STATUS_COPY[current.status] ?? "Connected"}
              </MenuLabel>
            )
          )}
          <MenuItem onSelect={props.onConnect}>Add account</MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={props.onSignOut}>Sign out</MenuItem>
        </MenuContent>
      </Menu>
      <ul className="ak-sidebar__list">
        {PRIMARY.map(mailbox)}
        <li>
          <button
            type="button"
            className="ak-sidebar__item ak-sidebar__more"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Less" : "More"}
            <IconChevronDown />
          </button>
        </li>
        {expanded && MORE.map(mailbox)}
      </ul>
      {shownLabels.length > 0 && (
        <section className="ak-sidebar__section" aria-label="Labels">
          <h2 className="ak-sidebar__heading">Labels</h2>
          <ul className="ak-sidebar__list">
            {shownLabels.map((l) => {
              const v: MailboxView = { kind: "label", labelId: l._id };
              const active = view !== null && sameView(view, v);
              const owner = multi ? accounts.find((a) => a._id === l.accountId)?.email : undefined;
              return (
                <li key={l._id}>
                  <Link
                    href={href(v)}
                    className="ak-sidebar__item"
                    aria-current={active ? "page" : undefined}
                    title={owner}
                  >
                    <span className="ak-sidebar__label">{l.name}</span>
                    <Count n={counts?.[l.labelKey]} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div className="ak-sidebar__footer">
        <button type="button" className="ak-sidebar__hint" onClick={props.onOpenPalette}>
          <span>Commands</span>
          <Kbd shortcut="palette.open" />
        </button>
        <button type="button" className="ak-sidebar__hint" onClick={props.onOpenHelp}>
          <span>Shortcuts</span>
          <Kbd shortcut="help.shortcuts" />
        </button>
        <button type="button" className="ak-sidebar__hint" onClick={props.onOpenSettings}>
          <span>Settings</span>
        </button>
      </div>
    </nav>
  );
}
