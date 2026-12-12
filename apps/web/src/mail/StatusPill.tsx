// Short feedback like “Copied the verification code” takes precedence over sync progress for four seconds.
// Actions with Undo use a toast. Connection problems stay in the banners above the list and reader.
import { maskAccount, Spinner } from "@akatsuki/ui";
import type { MailAccountView } from "../backend/types.ts";
import { useEcho } from "./statusEcho.ts";

/** "Syncing a…@example.com · 1,240 of about 5,000 conversations", "Syncing 2 accounts". */
export function syncingText(syncing: readonly MailAccountView[]): string | null {
  if (syncing.length === 0) return null;
  if (syncing.length > 1) return `Syncing ${syncing.length} accounts…`;
  const a = syncing[0]!;
  const done = a.progress?.threadsDone ?? 0;
  const of = a.progress?.threadsEstimated;
  const progress =
    done > 0
      ? ` · ${done.toLocaleString()}${of ? ` of about ${of.toLocaleString()}` : ""} conversations`
      : "…";
  return `Syncing ${maskAccount(a.email)}${progress}`;
}

export function StatusPill({ accounts }: { accounts: readonly MailAccountView[] }) {
  const echoText = useEcho();
  const sync = syncingText(accounts.filter((a) => a.status === "initial_sync" || a.status === "connecting"));
  return (
    // The live region stays mounted so screen readers hear each change; only its content comes and goes.
    <div className="ak-statuspill-region" role="status" aria-live="polite">
      {echoText ? (
        <p key="echo" className="ak-statuspill" data-kind="echo">
          {echoText}
        </p>
      ) : sync ? (
        <p key="sync" className="ak-statuspill" data-kind="syncing">
          <Spinner size="sm" label="" aria-hidden="true" />
          {sync}
        </p>
      ) : null}
    </div>
  );
}
