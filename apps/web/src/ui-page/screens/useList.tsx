// A list of entries that can be walked with the keyboard, acted on, and chosen from: the index and search results.
// It tells the command line what is on screen, so "archive those" means the chosen ones, or all of them.
import { useStore } from "@akatsuki/pilot/react";
import { type ReactNode, type RefObject, useEffect, useState } from "react";
import type { ThreadRow } from "../../backend/types.ts";
import {
  chooseAll,
  chooseNone,
  chosen,
  chosenRows,
  keepChosen,
  listed,
  toggleChosen,
} from "../state/chosen.ts";
import { type Handlers, useKeys } from "../state/keys.ts";
import { onScreen } from "../state/line.ts";
import { useMail } from "../state/mail.tsx";
import { useMany, type Verb } from "../state/many.ts";
import { Labels } from "./Labels.tsx";
import { useStops } from "./useStops.ts";
import { When } from "./When.tsx";

export function useList(
  page: RefObject<HTMLElement | null>,
  {
    rows,
    complete,
    loading,
    threadId,
    onOpen,
    onBack,
    fixed,
  }: {
    rows: readonly ThreadRow[];
    /** There is no more than `rows`. */
    complete: boolean;
    loading: boolean;
    threadId: string | null;
    onOpen: (threadId: string) => void;
    onBack: () => void;
    /** Only to be walked: what is in it is not mail. */
    fixed?: boolean;
  },
): { ids: ReadonlySet<string> | null; choosing: boolean; menus: ReactNode } {
  const { snooze } = useMail();
  const ids = useStore(chosen);
  useEffect(() => {
    listed.set({ rows, complete });
    if (!loading) keepChosen(rows);
  }, [rows, complete, loading]);
  useEffect(() => {
    onScreen.set(ids && ids.size > 0 ? rows.filter((r) => ids.has(r._id)) : rows);
  }, [ids, rows]);
  useEffect(
    () => () => {
      chooseNone();
      onScreen.set([]);
      listed.set({ rows: [], complete: true });
    },
    [],
  );

  const { move, current } = useStops(page);
  const many = useMany();
  const [picking, setPicking] = useState<{
    what: "later" | "labels";
    rows: ThreadRow[];
    at: HTMLElement | null;
  } | null>(null);
  /** The chosen ones, or the one the focus is on. */
  const meant = (): ThreadRow[] => {
    const some = chosenRows();
    if (some.length > 0) return some;
    const id = current();
    return rows.filter((r) => r._id === id);
  };
  const act = (verb: Verb) => () => {
    const stops = [...(page.current?.querySelectorAll<HTMLElement>("[data-thread]") ?? [])];
    const from = stops.findIndex((x) => x.dataset.thread === current());
    const gone = new Set(meant().map((r) => r._id as string));
    if (!many(verb, meant())) return;
    chooseNone();
    if (verb === "read" || verb === "star" || from < 0) return;
    // The next one that stays takes the focus.
    const next = [...stops.slice(from), ...stops.slice(0, from).reverse()].find(
      (x) => !gone.has(x.dataset.thread ?? ""),
    );
    requestAnimationFrame(() => next?.focus({ preventScroll: true }));
  };
  const pick = (what: "later" | "labels") => () => {
    const list = meant();
    if (list.length > 0) setPicking({ what, rows: list, at: document.activeElement as HTMLElement });
  };
  const extend = (step: 1 | -1) => () => {
    const id = current();
    if (id && !chosen.get()?.has(id)) toggleChosen(id);
    move(step);
    const next = current();
    if (next && next !== id && !chosen.get()?.has(next)) toggleChosen(next);
  };
  const walk: Handlers = {
    "nav.next": () => move(1),
    "nav.prev": () => move(-1),
    "nav.back": () => (chosen.get() && !threadId ? chooseNone() : onBack()),
    "nav.open": () => (document.activeElement as HTMLElement | null)?.click(),
  };
  useKeys(
    fixed
      ? walk
      : {
          ...walk,
          "select.toggle": () => {
            const id = current();
            if (id) toggleChosen(id);
          },
          "select.extendDown": extend(1),
          "select.extendUp": extend(-1),
          "select.all": chooseAll,
          "thread.archive": act("archive"),
          "thread.moveToInbox": act("back"),
          "thread.trash": act("trash"),
          "thread.spam": act("spam"),
          "thread.star": act("star"),
          "thread.toggleRead": act("read"),
          "thread.snooze": pick("later"),
          "thread.label": pick("labels"),
          "thread.reply": () => {
            const id = current();
            if (id) onOpen(id);
          },
        },
    1,
  );
  const menus =
    picking &&
    (picking.what === "later" ? (
      <When
        title="Bring it back when?"
        anchor={picking.at}
        onClose={() => setPicking(null)}
        onPick={(until) => {
          snooze(picking.rows, until);
          chooseNone();
        }}
      />
    ) : (
      <Labels rows={picking.rows} anchor={picking.at} onClose={() => setPicking(null)} onDone={chooseNone} />
    ));
  return { ids, choosing: ids !== null, menus };
}
