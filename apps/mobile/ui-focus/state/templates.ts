// The person's templates for one letter: what is typed as `;name` and what is picked from the list.
import { api } from "@akatsuki/convex";
import { useMutation, useQuery } from "convex/react";
import { useMail } from "../../src/state/mail";
import type { Template } from "../kit/AddSheet";
import { type Placed, place, placeTyped } from "../logic/templates";
import { say } from "./actions";
import { letters } from "./stores";

export function useTemplates(id: string) {
  const mail = useMail();
  const all = useQuery(api.snippets.list, mail.entitled ? {} : "skip") ?? [];
  const markUsed = useMutation(api.snippets.markUsed);
  const around = () => {
    const s = letters.get(id)?.compose;
    return { subject: s?.subject ?? "", to: s?.to ?? [], now: Date.now(), timeZone: mail.timeZone };
  };
  const settle = (t: Template, p: Placed): string => {
    if (p.subject) letters.update(id, (s) => ({ ...s, subject: p.subject! }));
    if (p.missing.length > 0) say(`Still to fill in: ${p.missing.join(", ")}`);
    markUsed({ snippetId: t._id }).catch(() => {});
    return p.text;
  };
  return {
    insert: (t: Template, text: string, at: { start: number; end: number }) =>
      settle(t, place(t, text, at, around())),
    /** The text after typing, when a short name in it became a template; else null. */
    typed(before: string, after: string): string | null {
      const p = placeTyped(before, after, all, around());
      return p && settle(p.used, p);
    },
  };
}
