// Settings, one subject to a page, listed in the margin like the places of the index.
import { useRef } from "react";
import { navigate } from "../../../app/router.tsx";
import { Contents, ContentsTitle, type Entry } from "../../kit/Contents.tsx";
import { useKeys } from "../../state/keys.ts";
import { useStops } from "../useStops.ts";
import { Account } from "./Account.tsx";
import { Akatsuki } from "./Akatsuki.tsx";
import { Billing } from "./Billing.tsx";
import { Devices } from "./Devices.tsx";
import { General } from "./General.tsx";
import { LabelList } from "./LabelList.tsx";
import { Mailboxes } from "./Mailboxes.tsx";
import { MemoryPage } from "./MemoryPage.tsx";
import { People } from "./People.tsx";
import { Rules } from "./Rules.tsx";
import { Snippets } from "./Snippets.tsx";

const PAGES = [
  { id: "general", name: "General", rest: "How the page looks and behaves", Page: General },
  { id: "ai", name: "Akatsuki", rest: "What it does by itself, and where your words go", Page: Akatsuki },
  { id: "memory", name: "Memory", rest: "What Akatsuki knows about you", Page: MemoryPage },
  {
    id: "accounts",
    name: "Mailboxes",
    rest: "Where your mail comes from, and how you sign",
    Page: Mailboxes,
  },
  { id: "labels", name: "Labels", rest: "Yours, also at your provider", Page: LabelList },
  { id: "rules", name: "Rules", rest: "What happens to new mail before you see it", Page: Rules },
  { id: "snippets", name: "Snippets", rest: "Your own words, ready to use", Page: Snippets },
  { id: "senders", name: "People", rest: "Who matters, and who may not write", Page: People },
  { id: "devices", name: "Devices", rest: "Where you are signed in", Page: Devices },
  { id: "billing", name: "Billing", rest: "What it costs", Page: Billing },
  { id: "account", name: "Account", rest: "You, and the way out", Page: Account },
] as const;

/** Addresses the app, its mails and Stripe already use. */
const ALSO: Record<string, (typeof PAGES)[number]["id"]> = {
  mail: "general",
  appearance: "general",
  shortcuts: "general",
  notifications: "general",
  identities: "accounts",
  splits: "rules",
  data: "account",
};
const LISTS: readonly (readonly Entry[])[] = [
  PAGES.map(({ id, name }) => ({ id, name, href: `/settings/${id}` })),
];

export function Settings({ section }: { section?: string | undefined }) {
  const page = useRef<HTMLElement>(null);
  const id = (section && ALSO[section]) || section;
  const now = PAGES.find((p) => p.id === id) ?? PAGES[0];
  const { move } = useStops(page);
  useKeys({ "nav.back": () => navigate("/home"), "nav.next": () => move(1), "nav.prev": () => move(-1) }, 1);
  return (
    <main ref={page} className="pa-page pa-index pa-set">
      <Contents label="Settings" lists={LISTS} at={now.id} />
      <header className="pa-date">
        <ContentsTitle label="Settings" lists={LISTS} at={now.id}>
          {now.name}
        </ContentsTitle>
        <p className="pa-date__rest">{now.rest}.</p>
      </header>
      <now.Page key={now.id} />
    </main>
  );
}
