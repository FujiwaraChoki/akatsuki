// Connection problems appear above the list and reader. The status pill shows sync progress.
import { Button, maskAccount } from "@akatsuki/ui";
import { useEffect, useState } from "react";
import { useBackend } from "../backend/context.tsx";
import type { MailAccountView } from "../backend/types.ts";

function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

/** True after the live connection has been down for `graceMs` (short blips are not worth a banner). */
export function useOffline(graceMs = 2500): boolean {
  const backend = useBackend();
  const connected = backend.useConnected();
  const online = useOnline();
  const down = !connected || !online;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!down) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), graceMs);
    return () => clearTimeout(t);
  }, [down, graceMs]);
  return shown;
}

export function Banners({
  accounts,
  onReconnect,
}: {
  accounts: readonly MailAccountView[];
  onReconnect: (a: MailAccountView) => void;
}) {
  const offline = useOffline();
  const reauth = accounts.filter((a) => a.status === "reauth_required");
  const degraded = accounts.filter((a) => a.status === "degraded");
  if (!offline && reauth.length === 0 && degraded.length === 0) return null;
  return (
    <div className="ak-banners">
      {offline && (
        <p className="ak-banner ak-banner--warn" role="status">
          Offline. Changes will sync when you reconnect.
        </p>
      )}
      {reauth.map((a) => (
        <div key={a._id} className="ak-banner ak-banner--error" role="alert">
          <span>Sync paused for {maskAccount(a.email)}.</span>
          <Button size="sm" variant="secondary" onClick={() => onReconnect(a)}>
            Reconnect
          </Button>
        </div>
      ))}
      {degraded.map((a) => (
        <p key={a._id} className="ak-banner" role="status">
          Sync delayed for {maskAccount(a.email)}.
        </p>
      ))}
    </div>
  );
}
