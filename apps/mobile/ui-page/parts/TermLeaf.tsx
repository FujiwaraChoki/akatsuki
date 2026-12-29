// One part of a search, opened from the sentence it stands in: said the other way round, with another value, or left
// out. The same leaf asks for the value of a part that is new.
import { useState } from "react";
import { View } from "react-native";
import { useMail } from "../../src/state/mail";
import { usePageState } from "../logic/PageProvider";
import { capitalize, nameOf } from "../logic/pilot";
import { CONDITIONS, phraseOf, type Term, type TermContext, withValue } from "../logic/terms";
import { Button } from "./Button";
import { Field } from "./Field";
import { LeafBody, LeafLine, useLeaf } from "./Leaf";

const ASK: Record<string, string> = {
  from: "A name or an address",
  to: "A name or an address",
  cc: "A name or an address",
  subject: "Words in the subject",
  label: "Label",
  list: "Mailing list",
  filename: "File name",
  account: "Mailbox",
  before: "Year, month and day, as in 2026-11-01",
  after: "Year, month and day, as in 2026-11-01",
  older_than: "How long: 7d, 2w, 3m or 1y",
  newer_than: "How long: 7d, 2w, 3m or 1y",
};

export function TermLeaf({
  term,
  ctx,
  fresh = false,
  onDone,
}: {
  term: Term;
  ctx: TermContext;
  /** It is not part of the search yet. */
  fresh?: boolean;
  /** The new term; null takes it out. */
  onDone: (term: Term | null) => void;
}) {
  const mail = useMail();
  const page = usePageState();
  const leaf = useLeaf();
  const [value, setValue] = useState(term.value);
  const done = (t: Term | null) => {
    leaf.close();
    onDone(t);
  };
  const { field } = term;
  const group = field === null && / OR |^\(/.test(term.raw);
  const ask = group ? null : field === null ? "Words" : (ASK[field] ?? null);
  const typed = value.trim().toLowerCase();
  const fits = (s: string) =>
    typed.length > 0 && s.toLowerCase().includes(typed) && s.toLowerCase() !== typed;
  const offers: { title: string; note?: string; value: string }[] =
    field === "from" || field === "to" || field === "cc"
      ? page.people
          .filter((a) => (fresh && !typed) || fits(`${a.name ?? ""} ${a.email}`))
          .slice(0, 4)
          .map((a) => ({ title: nameOf(a), ...(a.name ? { note: a.email } : {}), value: a.email }))
      : field === "label"
        ? [...new Set(mail.labels.filter((l) => l.labelKey.startsWith("l:") && !l.hidden).map((l) => l.name))]
            .filter((n) => n.toLowerCase() !== term.value.toLowerCase())
            .slice(0, 6)
            .map((n) => ({ title: n, value: n }))
        : [];
  const other: Term = { ...term, not: !term.not, raw: term.not ? term.raw.slice(1) : `-${term.raw}` };
  const said = (t: Term) => capitalize(phraseOf(t, ctx).text);
  const next = withValue(term, value);
  return (
    <LeafBody
      title={fresh ? (CONDITIONS.find((c) => c.term === `${field}:`)?.title ?? said(term)) : said(term)}
    >
      {ask ? (
        <View style={{ gap: 8, paddingBottom: 6 }}>
          <Field
            label={ask}
            value={value}
            onChangeText={setValue}
            autoFocus={fresh}
            returnKeyType="search"
            onSubmitEditing={() => next && done(next)}
          />
          {offers.map((o) => (
            <LeafLine
              key={o.value}
              title={o.title}
              note={o.note ?? null}
              onPress={() => done(withValue(term, o.value))}
            />
          ))}
          {fresh || (value !== term.value && next) ? (
            <Button
              title={fresh ? "Add it" : "Change it"}
              disabled={!next}
              onPress={() => next && done(next)}
              style={{ marginTop: 4 }}
            />
          ) : null}
        </View>
      ) : null}
      {fresh ? null : (
        <>
          {group ? null : <LeafLine title={said(other)} onPress={() => done(other)} />}
          <LeafLine title="Leave it out" onPress={() => done(null)} />
        </>
      )}
    </LeafBody>
  );
}
