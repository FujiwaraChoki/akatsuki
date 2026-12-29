// Snippets: words that are written again and again, put into a letter with their short name after a semicolon.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import {
  BUILTIN_VARIABLES,
  rankSnippets,
  snippetHtmlToText,
  snippetProblems,
  snippetSaveArgs,
  variablesIn,
} from "@akatsuki/mail-model/snippets";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { View } from "react-native";
import { useMail } from "../../src/state/mail";
import { listOf } from "../logic/pilot";
import { snippetPreview } from "../logic/snippet";
import { goBack } from "../parts/Chapter";
import { Field } from "../parts/Field";
import { Type, Word } from "../parts/Type";
import { fail, goTo, Line, Section, say } from "./parts";

type Snippet = (typeof api.snippets.list)["_returnType"][number];

export function Snippets() {
  const mail = useMail();
  const all = useQuery(api.snippets.list, mail.entitled ? {} : "skip");
  const rows = rankSnippets(all ?? []);
  return (
    <Section
      title="Snippets"
      lead="Write a semicolon and the short name in a letter, and the words are there."
      right={<Word onPress={() => goTo("snippet")}>New</Word>}
    >
      {all && rows.length === 0 ? (
        <Type as="past" ink="faint">
          None yet. An address, a thank-you, directions to the studio: whatever you write every week.
        </Type>
      ) : null}
      {rows.map((s) => (
        <Line
          key={s._id}
          title={s.name}
          note={snippetPreview(s.bodyHtml)}
          detail={s.shortcut ? `;${s.shortcut}` : null}
          onPress={() => goTo("snippet", s._id)}
        />
      ))}
    </Section>
  );
}

export function SnippetPage({ id }: { id: string | null }) {
  const all = useQuery(api.snippets.list, {});
  if (id && all === undefined) return <Section title="Snippet">{null}</Section>;
  const snippet = all?.find((s) => s._id === id) ?? null;
  if (id && !snippet)
    return (
      <Section title="Snippet">
        <Type ink="faint">This snippet is no longer there.</Type>
      </Section>
    );
  return <Form key={id ?? "new"} snippet={snippet} />;
}

function Form({ snippet }: { snippet: Snippet | null }) {
  const saveIt = useMutation(api.snippets.save);
  const remove = useMutation(api.snippets.remove);
  const [name, setName] = useState(snippet?.name ?? "");
  const [shortcut, setShortcut] = useState(snippet?.shortcut ?? "");
  const [subject, setSubject] = useState(snippet?.subject ?? "");
  const [text, setText] = useState(snippet ? snippetHtmlToText(snippet.bodyHtml) : "");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const known = new Set<string>(BUILTIN_VARIABLES);
  const own = variablesIn(text).filter((v) => !known.has(v));
  const about = (words: RegExp) => problems.find((x) => words.test(x)) ?? null;
  const save = () => {
    const wrong = snippetProblems({ name, shortcut, text });
    setProblems(wrong);
    if (wrong.length > 0 || busy) return;
    setBusy(true);
    const args = snippetSaveArgs({
      ...(snippet ? { snippetId: snippet._id } : {}),
      name,
      shortcut,
      subject,
      text,
    });
    void saveIt({ ...args, snippetId: args.snippetId as Id<"snippets"> | undefined })
      .then(() => {
        say(`“${args.name}” is saved.`);
        goBack();
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const drop = () => {
    if (!snippet) return;
    void remove({ snippetId: snippet._id })
      .then(() => {
        say(`“${snippet.name}” is gone.`, {
          label: "Undo",
          run: () => {
            const { name: n, shortcut: s, subject: about, bodyHtml, variables } = snippet;
            void saveIt({
              name: n,
              bodyHtml,
              variables: variables ?? [],
              ...(s ? { shortcut: s } : {}),
              ...(about ? { subject: about } : {}),
            }).catch(fail);
          },
        });
        goBack();
      })
      .catch(fail);
  };
  const short = shortcut.replace(/^;/, "").trim();
  return (
    <Section
      title={snippet ? "Snippet" : "New snippet"}
      right={
        <Word disabled={busy || !name.trim() || !text.trim()} onPress={save}>
          Save
        </Word>
      }
    >
      <View style={{ gap: 22 }}>
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          autoCapitalize="sentences"
          autoFocus={!snippet}
          maxLength={100}
          problem={about(/name/i)}
        />
        <Field
          label="Words"
          lines={6}
          value={text}
          onChangeText={setText}
          autoCapitalize="sentences"
          autoCorrect
          placeholder="Hello {{first_name}}, thank you for"
          problem={about(/text|variables|20 KB/i)}
          note={
            own.length > 0
              ? `You will be asked for ${listOf(own.map((v) => `{{${v}}}`))}.`
              : "{{first_name}}, {{name}}, {{email}}, {{day}} and {{date}} fill themselves in."
          }
        />
        <Field
          label="Short name"
          value={shortcut}
          onChangeText={setShortcut}
          placeholder="thanks"
          problem={about(/shortcut/i)}
          note={short ? `Write ;${short} in a letter.` : "You can also leave it out."}
        />
        <Field
          label="Subject, when the letter has none"
          value={subject}
          onChangeText={setSubject}
          autoCapitalize="sentences"
          maxLength={998}
        />
        {snippet ? (
          <Word ink="faint" style={{ alignSelf: "flex-start" }} onPress={drop}>
            Delete this snippet
          </Word>
        ) : null}
      </View>
    </Section>
  );
}
