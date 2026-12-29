// Everyone the command line can name, the ones written to most first.
import type { Addr } from "@akatsuki/pilot";
import { useMemo } from "react";
import { useBackend } from "../../backend/context.tsx";
import { useMail } from "./mail.tsx";

const ALL = { labelKey: "all" };
export function usePeople(): Addr[] {
  const { myEmails } = useMail();
  const { rows } = useBackend().useThreadList(ALL);
  return useMemo(() => {
    const by = new Map<string, { a: Addr; n: number }>();
    for (const row of rows) {
      const answered = row.labelKeys.includes("sys:sent");
      for (const p of row.participants) {
        const email = p.email.toLowerCase();
        if (myEmails.has(email)) continue;
        const weight = row.isBulk ? 0.1 : answered ? 3 : 1;
        const e = by.get(email);
        if (e) {
          e.n += weight;
          if (!e.a.name && p.name) e.a = { ...e.a, name: p.name };
        } else by.set(email, { a: { email, ...(p.name && { name: p.name }) }, n: weight });
      }
    }
    return [...by.values()].sort((a, b) => b.n - a.n).map((e) => e.a);
  }, [rows, myEmails]);
}
