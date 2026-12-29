// Connecting a mailbox with Google or Microsoft: their page in the system's own browser sheet, then the worker checks
// that the person who comes back is the one who left.
import type { Id } from "@akatsuki/convex";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useRef, useState } from "react";
import { worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";

const RETURN = "akatsuki://connected";
export type OAuthProvider = "google" | "microsoft";
export type Connected =
  | { result: "connected"; reconnected: boolean }
  | { result: "stopped" }
  | { result: "failed"; text: string };

function refused(code: string): string {
  if (code === "invalid_argument")
    return "This was started from another Akatsuki account, so nothing was added. Start again from here.";
  if (code === "not_found") return "This took too long and expired. Start again.";
  return errorText({ code, message: "", retryable: false });
}

export function useConnect() {
  const [busy, setBusy] = useState<OAuthProvider | "finishing" | null>(null);
  const working = useRef(false);
  const connect = useCallback(
    async (
      provider: OAuthProvider,
      opts: { accountId?: string; loginHint?: string; photos?: boolean } = {},
    ): Promise<Connected> => {
      if (!worker || working.current) return { result: "stopped" };
      working.current = true;
      setBusy(provider);
      try {
        const { authorizeUrl } = await worker.connectStart(provider, {
          returnTo: RETURN,
          ...(opts.accountId && { accountId: opts.accountId as Id<"mailAccounts"> }),
          ...(opts.loginHint && { loginHint: opts.loginHint }),
          ...(opts.photos && { extraScopes: ["contact_photos"] }),
        });
        const back = await WebBrowser.openAuthSessionAsync(authorizeUrl, RETURN);
        if (back.type !== "success") return { result: "stopped" };
        const q = new URL(back.url).searchParams;
        const grant = q.get("grant");
        if (q.get("status") !== "pending" || !grant)
          return { result: "failed", text: refused(q.get("code") ?? "internal") };
        setBusy("finishing");
        const done = await worker.connectComplete({ grant });
        return { result: "connected", reconnected: done.reconnected };
      } catch (e) {
        const code = (e as { code?: string }).code;
        return {
          result: "failed",
          text: code === "invalid_argument" || code === "not_found" ? refused(code) : errorText(e),
        };
      } finally {
        working.current = false;
        setBusy(null);
      }
    },
    [],
  );
  return { connect, busy };
}
