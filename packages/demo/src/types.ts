// The shapes the demo store works with. They are the Convex row views from @akatsuki/wire/convex plus the few
// view types apps/web declares in `src/backend/types.ts`; the web mock backend type-checks one against the other.
import type { HomeReason, HomeSection, ThreadAction } from "@akatsuki/mail-model";
import type {
  AaspEvent,
  AiFeatureRequest,
  CheckoutRequest,
  QuotaResponse,
  StreamedAiFeature,
  TranscribeRequest,
  TranscribeResponse,
} from "@akatsuki/wire";
import type {
  AiSettingsView,
  BillingView,
  DeviceView,
  DraftMeta,
  Entitlement,
  Id,
  IdentityView,
  LabelView,
  MailAccountView,
  MessageMeta,
  OpFailure,
  OpSummary,
  Prefs,
  ProfileView,
  Rule,
  RuleView,
  ScheduledSendView,
  SnippetView,
  SplitView,
  ThreadRow,
  TimerView,
} from "@akatsuki/wire/convex";

export type { MessageBody } from "@akatsuki/wire";
export type {
  AiSettingsView,
  BillingView,
  DeviceView,
  DraftMeta,
  Entitlement,
  IdentityView,
  LabelView,
  MailAccountView,
  MessageMeta,
  OpFailure,
  Prefs,
  ProfileView,
  Rule,
  RuleView,
  ScheduledSendView,
  SnippetView,
  SplitView,
  ThreadAction,
  ThreadRow,
  TimerView,
};
export type AccountId = Id<"mailAccounts">;
export type ThreadId = Id<"threads">;
export type MessageId = Id<"messages">;
export type LabelId = Id<"labels">;
export type TriageCategory = NonNullable<ThreadRow["triage"]>["category"];

export interface SessionInfo {
  id: string;
  token: string;
  userAgent: string | null;
  createdAt: number;
  expiresAt: number;
  current: boolean;
}

export interface BillingInfo {
  entitlement: Entitlement;
  billing: BillingView;
  aiUsage: { period: string; usedMicros: number; limitMicros: number };
}

export interface MeView {
  userId: string;
  email: string;
  name?: string;
  profile: ProfileView;
  entitlement: Entitlement;
  billing: BillingView;
}

export interface ThreadDetail {
  thread: ThreadRow;
  account: {
    _id: AccountId;
    provider: "gmail" | "graph" | "imap";
    email: string;
    caps: { multiLabel: boolean; categories: boolean; serverSearch: boolean; deleteForever: boolean };
  };
  messages: MessageMeta[];
  truncated: boolean;
  pendingOps: OpSummary[];
  timers: TimerView[];
}

export interface ListViewArgs {
  labelKey: string;
  accountId?: AccountId;
  unreadOnly?: boolean;
}

export interface HomeResult {
  items: { thread: ThreadRow; section: HomeSection; reason: HomeReason }[];
  rest: Record<string, number>;
}

export interface AiSettingsPatch {
  profiles?: AiSettingsView["profiles"];
  routes?: AiSettingsView["routes"];
  consent?: AiSettingsView["consent"];
  voiceProfile?: string | null;
}

export interface ApiService {
  configured: boolean;
  streamFeature(
    feature: StreamedAiFeature,
    body: AiFeatureRequest,
    signal?: AbortSignal,
  ): AsyncGenerator<AaspEvent>;
  transcribe(req: TranscribeRequest, signal?: AbortSignal): Promise<TranscribeResponse>;
  quota(): Promise<QuotaResponse>;
  checkout(body?: CheckoutRequest): Promise<{ url: string }>;
  portal(): Promise<{ url: string }>;
  cancel(body: { immediately: boolean }): Promise<void>;
}
