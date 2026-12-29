// Connecting a mailbox at Google or Microsoft: the provider's own page opens, and the mailbox is made only for the
// person who started it here. Also for signing in again, and for a permission that is asked for later (contact photos).
import type { Id } from "@akatsuki/convex";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useState } from "react";
import { worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";

const RETURN = "akatsuki://connected";
export type AtProvider = "google" | "microsoft";

export function useConnect() {
  const [busy, setBusy] = useState<AtProvider | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Resolves to true when the mailbox is connected; null: the person came back without deciding. */
  const start = useCallback(
    async (
      provider: AtProvider,
      options: { accountId?: string; extraScopes?: ["contact_photos"]; loginHint?: string } = {},
    ): Promise<boolean | null> => {
      if (!worker) return false;
      setBusy(provider);
      setProblem(null);
      const { accountId, ...rest } = options;
      try {
        const { authorizeUrl } = await worker.connectStart(provider, {
          returnTo: RETURN,
          ...(accountId ? { accountId: accountId as Id<"mailAccounts"> } : {}),
          ...rest,
        });
        const back = await WebBrowser.openAuthSessionAsync(authorizeUrl, RETURN);
        if (back.type !== "success") return null;
        const url = new URL(back.url);
        const grant = url.searchParams.get("grant");
        if (url.searchParams.get("status") !== "pending" || !grant) {
          const code = url.searchParams.get("code") ?? "internal";
          setProblem(errorText({ code, message: "", retryable: false }));
          return false;
        }
        await worker.connectComplete({ grant });
        return true;
      } catch (e) {
        setProblem(errorText(e));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [],
  );
  return { start, busy, problem, clear: () => setProblem(null) };
}
