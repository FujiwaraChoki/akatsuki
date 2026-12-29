// What Akatsuki has to say that has no place on the page: one line above the command line. Hooks shared with the
// other interfaces (`useMailActions`, `sendFlow`) speak through `useToast()`, so this is that API, drawn our way.
// What was done is written on the page with Undo beside it, so notices that only repeat that are dropped.

import { createStore } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { ToastContext, type ToastOptions } from "@akatsuki/ui";
import { type ReactNode, useEffect, useMemo, useRef } from "react";

export interface Notice extends ToastOptions {
  id: string;
}

/** What was just done, with its Undo. There is one at a time, and undoing it any other way takes it away. */
export const DONE = "done";

const notices = createStore<readonly Notice[]>([]);
let seq = 0;

/** Ids whose words are already on the page: the undo line of an action, and the course of a send. */
const onPage = (o: ToastOptions) => o.id === "undo" || (!!o.id?.startsWith("send:") && o.tone !== "error");

export const notify = (o: ToastOptions): string => {
  const id = o.id ?? `notice-${++seq}`;
  if (onPage(o)) return id;
  // The page shows the result of an undo by itself.
  if (o.title === "Undone.") return id;
  notices.set((list) => [...list.filter((n) => n.id !== id).slice(-2), { ...o, id }]);
  return id;
};
export const dismissNotice = (id: string): void => {
  const gone = notices.get().find((n) => n.id === id);
  notices.set((list) => (gone ? list.filter((n) => n.id !== id) : list));
  gone?.onDismiss?.();
};
export const clearNotices = (): void => notices.set(() => []);

export function NoticeProvider({ children }: { children: ReactNode }) {
  const api = useMemo(() => ({ toast: notify, dismiss: dismissNotice, dismissAll: clearNotices }), []);
  return <ToastContext.Provider value={api}>{children}</ToastContext.Provider>;
}

const life = (n: Notice): number | null =>
  n.durationMs === undefined ? (n.tone === "error" ? null : 5000) : n.durationMs;

/** The newest notice, which leaves by itself unless it is an error or someone is on it. */
export function useNotice(): { notice: Notice | null; hold: (on: boolean) => void } {
  const list = useStore(notices);
  const notice = list[list.length - 1] ?? null;
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arm = useRef(() => {});
  arm.current = () => {
    if (timer.current) clearTimeout(timer.current);
    const ms = notice && life(notice);
    if (!notice || ms === null || held.current) return;
    timer.current = setTimeout(() => dismissNotice(notice.id), ms);
  };
  useEffect(() => {
    if (notice) arm.current();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [notice]);
  return {
    notice,
    hold: (on) => {
      held.current = on;
      arm.current();
    },
  };
}
