// Settings: the first page as sentences, and behind its words and lines one page each. One route with `at` and `id`.
import { useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { Screen } from "../parts/Screen";
import { Ai, Provider } from "../settings/Ai";
import { First } from "../settings/First";
import { Help } from "../settings/Help";
import { Labels } from "../settings/Labels";
import { Address, Mailbox, Mailboxes } from "../settings/Mailboxes";
import { Memory } from "../settings/Memory";
import type { SettingsPage } from "../settings/parts";
import { Devices, Plan } from "../settings/Rest";
import { RulePage, Rules } from "../settings/Rules";
import { SnippetPage, Snippets } from "../settings/Snippets";

const PAGES: Record<SettingsPage, (id: string | null) => ReactNode> = {
  ai: () => <Ai />,
  provider: (id) => <Provider id={id ?? ""} />,
  memory: () => <Memory />,
  mailboxes: () => <Mailboxes />,
  mailbox: (id) => <Mailbox id={id ?? ""} />,
  address: (id) => <Address id={id ?? ""} />,
  labels: () => <Labels />,
  rules: () => <Rules />,
  rule: (id) => <RulePage id={id} />,
  snippets: () => <Snippets />,
  snippet: (id) => <SnippetPage id={id} />,
  devices: () => <Devices />,
  plan: () => <Plan />,
  help: () => <Help />,
};

export function Settings() {
  const { at, id } = useLocalSearchParams<{ at?: string; id?: string }>();
  const page = at && Object.hasOwn(PAGES, at) ? PAGES[at as SettingsPage] : null;
  return <Screen>{page ? page(id ?? null) : <First />}</Screen>;
}
