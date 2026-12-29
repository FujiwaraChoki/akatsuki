// Words written again and again. ";name" and Tab puts one into a letter.
import { errorMessage } from "@akatsuki/ui";
import { useState } from "react";
import { useBackend } from "../../../backend/context.tsx";
import type { SnippetView } from "../../../backend/types.ts";
import { htmlToText, textToHtml, variablesIn } from "../../../compose/text.ts";
import { Field } from "../../kit/Inline.tsx";
import { DONE, notify } from "../../kit/notices.tsx";
import { Button, Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { attempt, inView, Line, Note, P, Part } from "./parts.tsx";

const BODY_MAX = 20 * 1024;

export function Snippets() {
  const all = useBackend().useSnippets();
  const [editing, setEditing] = useState<string | null>(null);
  if (!all) return null;
  const list = [...all].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <P>
        <Word inline aria-expanded={editing === "new"} onClick={() => setEditing("new")}>
          Write a snippet
        </Word>{" "}
        {list.length === 0
          ? "once: directions, your bank details, the answer you give every week."
          : "for what you say again and again."}
      </P>
      <Note>In a letter, type a semicolon and its short name, then press Tab.</Note>
      {editing === "new" && <Form onDone={() => setEditing(null)} />}
      {list.length > 0 && (
        <Part>
          <ul className="pa-set__list" aria-label="Snippets">
            {list.map((s) =>
              editing === s._id ? (
                <li key={s._id}>
                  <Form snippet={s} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <Line
                  key={s._id}
                  name={s.name}
                  acts={
                    <Word aria-label={`Change ${s.name}`} onClick={() => setEditing(s._id)}>
                      Change
                    </Word>
                  }
                >
                  <span className="pa-set__clip">{htmlToText(s.bodyHtml).replace(/\s+/g, " ")}</span>
                  {s.shortcut && <Note>;{s.shortcut}</Note>}
                </Line>
              ),
            )}
          </ul>
        </Part>
      )}
    </>
  );
}

function Form({ snippet, onDone }: { snippet?: SnippetView; onDone: () => void }) {
  const { m } = useMail();
  const [name, setName] = useState(snippet?.name ?? "");
  const [shortcut, setShortcut] = useState(snippet?.shortcut ?? "");
  const [subject, setSubject] = useState(snippet?.subject ?? "");
  const [body, setBody] = useState(snippet ? htmlToText(snippet.bodyHtml).trimEnd() : "");
  const [error, setError] = useState<string | null>(null);
  const vars = variablesIn(body);
  const short = shortcut.trim().replace(/^;/, "").toLowerCase();
  const save = async () => {
    const html = textToHtml(body);
    if (!body.trim()) return setError("It has no words yet.");
    if (!name.trim()) return setError("Give it a name.");
    if (short && !/^[a-z0-9_-]{1,32}$/.test(short))
      return setError("The short name can have letters, digits, - and _.");
    if (html.length > BODY_MAX) return setError("A snippet can have at most 20 KB.");
    try {
      await m.saveSnippet({
        ...(snippet && { snippetId: snippet._id }),
        name: name.trim(),
        ...(short && { shortcut: short }),
        ...(subject.trim() && { subject: subject.trim() }),
        bodyHtml: html,
        variables: vars,
      });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <form
      ref={inView}
      className="pa-set__form pa-set__form--open"
      aria-label={snippet ? `Change ${snippet.name}` : "A new snippet"}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p>
        It is called{" "}
        <Field
          label="Name"
          autoFocus
          autoCapitalize="sentences"
          maxLength={80}
          placeholder="a name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        , comes when you type ;
        <Field
          label="Short name"
          maxLength={33}
          placeholder="short"
          value={shortcut}
          onChange={(e) => setShortcut(e.target.value)}
        />{" "}
        and gives a new letter the subject{" "}
        <Field
          label="Subject"
          autoCapitalize="sentences"
          placeholder="you choose then"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        />
        .
      </p>
      <div className="pa-text pa-text--full" data-value={`${body || "The words."}\u200b`}>
        <textarea
          aria-label="Words"
          rows={1}
          placeholder="The words."
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </div>
      <Note>
        {vars.length > 0
          ? `${vars.map((v) => `{{${v}}}`).join(", ")} ${vars.length === 1 ? "is" : "are"} filled in, or left as a blank for you.`
          : "{{first_name}}, {{name}}, {{day}} and {{date}} are filled in. Anything else in double braces becomes a blank for you."}
      </Note>
      {error && (
        <p className="pa-set__error" role="alert">
          {error}
        </p>
      )}
      <div className="pa-acts">
        <Button type="submit">Keep it</Button>
        <Word onClick={onDone}>Cancel</Word>
        {snippet && (
          <Word
            onClick={async () => {
              if (!(await attempt(() => m.removeSnippet({ snippetId: snippet._id })))) return;
              onDone();
              const { name, shortcut, subject, bodyHtml, variables } = snippet;
              notify({
                id: DONE,
                title: `${name} was deleted.`,
                durationMs: 8000,
                action: {
                  label: "Undo",
                  onAction: () =>
                    void attempt(() =>
                      m.saveSnippet({
                        name,
                        bodyHtml,
                        variables: [...variables],
                        ...(shortcut && { shortcut }),
                        ...(subject && { subject }),
                      }),
                    ),
                },
              });
            }}
          >
            Delete
          </Word>
        )}
      </div>
    </form>
  );
}
