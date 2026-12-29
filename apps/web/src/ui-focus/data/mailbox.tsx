// Everything a signed-in screen needs, read once: who you are, your accounts and labels, the actions with their undo,
// and Akatsuki's settings. Screens take it with `useMailbox()`.
import { markdownToHtml } from "@akatsuki/mail-model";
import type { ToastApi } from "@akatsuki/ui";
import { useToast } from "@akatsuki/ui";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type UseMemory, useMemory } from "../../ai/memory.ts";
import { type UseAi, useAi } from "../../ai/useAi.ts";
import { useBackend, useBodies } from "../../backend/context.tsx";
import type {
  Backend,
  IdentityView,
  LabelView,
  MailAccountView,
  MeView,
  Mutations,
  Prefs,
  ThreadRow,
} from "../../backend/types.ts";
import type { LocalDraft } from "../../compose/model.ts";
import { deviceId } from "../../lib/ids.ts";
import { defaultStore, type KvStore, onLocalWipe } from "../../lib/kv.ts";
import { useOffline } from "../../mail/Banners.tsx";
import type { BodyLoader } from "../../mail/bodyCache.ts";
import { type Gesture, type MailActions, useMailActions } from "../../mail/useMailActions.ts";
import { Desk } from "./desk.ts";
import { replies } from "./stores.ts";

export interface Mailbox {
  me: MeView;
  tz: string;
  prefs: Prefs;
  backend: Backend;
  m: Mutations;
  loader: BodyLoader;
  accounts: readonly MailAccountView[];
  labels: readonly LabelView[];
  identities: readonly IdentityView[];
  /** Every address of the person's own, lowercased. */
  myEmails: ReadonlySet<string>;
  ai: UseAi;
  mem: UseMemory;
  actions: MailActions;
  offline: boolean;
  toast: ToastApi["toast"];
  dismiss: ToastApi["dismiss"];
  labelsOf: (row: ThreadRow) => LabelView[];
}

const Ctx = createContext<Mailbox | null>(null);

export function useMailbox(): Mailbox {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMailbox outside MailboxProvider");
  return v;
}

const NONE: never[] = [];

/** Labels a person made: not Inbox, Sent and the like, and not hidden. */
export const ownLabels = (labels: readonly LabelView[]) =>
  labels.filter((l) => !l.hidden && l.kind !== "system" && l.role === undefined);

let store: KvStore<LocalDraft> | null = null;
/** The composer's drafts on this device, shared with the other interfaces (same database, same shape). */
export const draftStore = (): KvStore<LocalDraft> => {
  store ??= defaultStore<LocalDraft>("drafts");
  return store;
};
export const desk = new Desk(replies);
export function resetDesk(next: KvStore<LocalDraft> | null = null): void {
  desk.reset();
  store = next;
}
onLocalWipe(() => resetDesk());

/** `onUndone` hears of a mail action that was taken back, by any road. */
export function MailboxProvider({
  me,
  onUndone,
  waiting,
  children,
}: {
  me: MeView;
  onUndone: (g: Gesture) => void;
  waiting: ReactNode;
  children: ReactNode;
}) {
  const backend = useBackend();
  const loader = useBodies();
  const m = backend.useMutations();
  const accounts = backend.useAccounts();
  const labels = backend.useLabels() ?? NONE;
  const identities = backend.useIdentities();
  const ai = useAi();
  const mem = useMemory(ai);
  const offline = useOffline(0);
  const { toast, dismiss } = useToast();
  const actions = useMailActions({ accounts: accounts ?? NONE, labels, onUndone });

  // Drafts kept on this device come before the first conversation, so that none is written over.
  const [drafts, setDrafts] = useState(false);
  const connected = useRef(false);
  useEffect(() => {
    if (connected.current) return;
    connected.current = true;
    const go = () => setDrafts(true);
    const late = setTimeout(go, 1500);
    void desk
      .connect({ worker: backend.worker, local: draftStore(), deviceId: deviceId(), html: markdownToHtml })
      .then(() => {
        clearTimeout(late);
        go();
      });
  }, [backend.worker]);
  useEffect(() => {
    const flush = () => desk.flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);

  const myEmails = useMemo(
    () =>
      new Set(
        [
          me.email,
          ...(accounts ?? NONE).map((a) => a.email),
          ...(identities ?? NONE).map((i) => i.email),
        ].map((e) => e.toLowerCase()),
      ),
    [me.email, accounts, identities],
  );
  const value = useMemo<Mailbox | null>(
    () =>
      accounts && identities
        ? {
            me,
            tz: me.profile.timezone,
            prefs: me.profile.prefs,
            backend,
            m,
            loader,
            accounts,
            labels,
            identities,
            myEmails,
            ai,
            mem,
            actions,
            offline,
            toast,
            dismiss,
            labelsOf: (row) => ownLabels(labels).filter((l) => row.labelKeys.includes(l.labelKey)),
          }
        : null,
    [
      me,
      backend,
      m,
      loader,
      accounts,
      labels,
      identities,
      myEmails,
      ai,
      mem,
      actions,
      offline,
      toast,
      dismiss,
    ],
  );
  if (!value || !drafts) return waiting;
  return <Ctx value={value}>{children}</Ctx>;
}
