// Snippets in a letter: from the menu, or by ";shortcut" and Tab. What cannot be filled in from the recipient and the
// date becomes a blank, which holds Send like any other.
import { useMemo } from "react";
import { useBackend } from "../../backend/context.tsx";
import type { SnippetView } from "../../backend/types.ts";
import { builtinVariables, expandVariables, htmlToText } from "../../compose/text.ts";
import { desk, editDraft } from "./desk.ts";
import { useMail } from "./mail.tsx";

export function useSnippetsFor(key: string) {
  const { m, tz } = useMail();
  const all = useBackend().useSnippets();
  return useMemo(() => {
    const list = [...(all ?? [])].sort((a, b) => b.useCount - a.useCount || a.name.localeCompare(b.name));
    const take = (s: SnippetView): string => {
      const draft = desk.get().get(key)?.draft;
      if (s.subject && draft && !draft.subject.trim()) editDraft(key, { subject: s.subject });
      void m.markSnippetUsed({ snippetId: s._id }).catch(() => undefined);
      const vars = builtinVariables(draft?.to ?? [], Date.now(), tz);
      return expandVariables(htmlToText(s.bodyHtml), vars).text.replace(
        /\{\{\s*([\w.-]+)\s*\}\}/g,
        (_, name: string) => `[${name.replace(/[_.-]+/g, " ")}]`,
      );
    };
    return {
      list,
      take,
      byShortcut: (shortcut: string): string | null => {
        const s = list.find((x) => x.shortcut?.toLowerCase() === shortcut.toLowerCase());
        return s ? take(s) : null;
      },
    };
  }, [all, key, m, tz]);
}
