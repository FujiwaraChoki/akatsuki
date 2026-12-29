// What a demo mailbox consists of. `classic` is the synthetic mailbox the web tests use; `showcase` is the
// curated one. The store, the canned apps/api and the worker read everything specific from here.
import type { Avatar, StreamedAiFeature } from "@akatsuki/wire";
import type { MockStore } from "./store.ts";
import type {
  LabelView,
  MailAccountView,
  MessageBody,
  MessageMeta,
  Prefs,
  SplitView,
  ThreadRow,
  TriageCategory,
} from "./types.ts";

export interface SeedThread {
  row: ThreadRow;
  messages: MessageMeta[];
  /** The demo failure: archiving this thread is rejected by the provider. */
  failsOnArchive?: boolean;
}

export interface Seed {
  accounts: MailAccountView[];
  labels: LabelView[];
  splits: SplitView[];
  threads: SeedThread[];
}

export interface SessionAccount {
  provider: "gmail" | "imap";
  email: string;
}

export interface AiContext {
  store: MockStore;
  now: number;
}

export interface ScenarioAi {
  /** The answer of a text feature, or null when the feature answers with an object. */
  text(feature: StreamedAiFeature, vars: Record<string, unknown>, ctx: AiContext): string | null;
  object(feature: StreamedAiFeature, vars: Record<string, unknown>, ctx: AiContext): unknown;
  /** What dictation heard; `n` counts up from 0. */
  transcript(n: number): string;
  /** Milliseconds: before the first word, per word, and per word of an object (0 = one partial). */
  pace: { start: number; word: number; objectWord: number; transcribe: number };
}

export interface DemoPart {
  filename: string;
  mimeType: string;
  base64: string;
}

export interface Scenario {
  name: "classic" | "showcase";
  user: { name: string; email: string; timezone?: string };
  /** Preferences of this person, on top of the product's defaults. */
  prefs?: Partial<Prefs>;
  /** The mailboxes of a finished setup. */
  accounts: readonly SessionAccount[];
  /** The address the simulated provider signs in with during onboarding. */
  connectAs: { google: string; microsoft: string };
  vips: ReadonlySet<string>;
  signatureHtml(account: MailAccountView): string;
  seed(accounts: readonly SessionAccount[], now: number): Seed;
  /** Fills everything around the mailbox (snippets, rules, timers, scheduled sends) after a rebuild. */
  setup?(store: MockStore): void;
  body(message: MessageMeta, opts: { remoteImages: boolean }): MessageBody;
  /** Everything a search should look at beyond subject, snippet and people. */
  searchText?(threadId: string): string;
  part(messageId: string, partId: string): DemoPart;
  avatars(emails: string[], contactPhotos: boolean): Record<string, Avatar | null>;
  ai: ScenarioAi;
}

export type { TriageCategory };
