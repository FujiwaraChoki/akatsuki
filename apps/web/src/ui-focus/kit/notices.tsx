// What just happened, with its Undo: one quiet line at the bottom left, and at the top on narrow windows. It takes
// the place of the toasts of @akatsuki/ui by filling the same context, so `useToast()` in shared logic
// (mail/useMailActions, compose/sendFlow) works as it is. `Z` presses the newest Undo.
import { type ToastApi, ToastContext, type ToastOptions } from "@akatsuki/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { IconAction, TextAction } from "./controls.tsx";
import { useKeys } from "./keys.tsx";

interface Notice extends ToastOptions {
  id: string;
}

const DEFAULT_MS = 5000;
const MAX = 3;

export function NoticesProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<readonly Notice[]>([]);
  const seq = useRef(0);
  const api = useMemo<ToastApi>(() => {
    const drop = (id: string) => setNotices((all) => all.filter((n) => n.id !== id));
    return {
      toast(options) {
        const id = options.id ?? `notice:${++seq.current}`;
        // Replaced in place: "Sending to Ravi" becomes "Sent to Ravi" where it stands.
        setNotices((all) => {
          const next = { ...options, id };
          return all.some((n) => n.id === id) ? all.map((n) => (n.id === id ? next : n)) : [...all, next];
        });
        return id;
      },
      dismiss: drop,
      dismissAll: () => setNotices([]),
    };
  }, []);
  const undoable = notices.findLast((n) => n.action?.shortcut === "undo");
  useKeys({
    undo: undoable && (() => press(undoable, "action", api)),
  });
  return (
    <ToastContext value={api}>
      {children}
      <section className="fo-notices" aria-label="What just happened">
        {notices.slice(-MAX).map((n, i, shown) => (
          <NoticeLine key={n.id} notice={n} newest={i === shown.length - 1} api={api} undo={n === undoable} />
        ))}
      </section>
    </ToastContext>
  );
}

function press(n: Notice, which: "action" | "secondaryAction", api: ToastApi) {
  api.dismiss(n.id);
  n[which]?.onAction();
}

function NoticeLine({
  notice: n,
  newest,
  undo,
  api,
}: {
  notice: Notice;
  newest: boolean;
  undo: boolean;
  api: ToastApi;
}) {
  const [held, setHeld] = useState(false);
  const error = n.tone === "error";
  const ms = n.durationMs === undefined ? (error ? null : DEFAULT_MS) : n.durationMs;
  useEffect(() => {
    if (ms === null || held) return;
    const t = setTimeout(() => {
      n.onDismiss?.();
      api.dismiss(n.id);
    }, ms);
    return () => clearTimeout(t);
  }, [n, ms, held, api]);
  return (
    <div
      className="fo-notice"
      data-old={!newest || undefined}
      data-error={error || undefined}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
    >
      <p role={error ? "alert" : "status"} className="fo-notice__text">
        {n.title.replace(/([^.])\.$/, "$1")}
        {n.description && <span className="fo-notice__more"> {n.description}</span>}
      </p>
      {n.action && (
        <TextAction
          small
          ink
          underline
          shortcut={undo ? "undo" : undefined}
          onClick={() => press(n, "action", api)}
        >
          {n.action.label}
        </TextAction>
      )}
      {n.secondaryAction && (
        <TextAction small onClick={() => press(n, "secondaryAction", api)}>
          {n.secondaryAction.label}
        </TextAction>
      )}
      {error && !n.secondaryAction && (
        <IconAction
          icon="close"
          label="Dismiss"
          onClick={() => {
            n.onDismiss?.();
            api.dismiss(n.id);
          }}
        />
      )}
    </div>
  );
}
