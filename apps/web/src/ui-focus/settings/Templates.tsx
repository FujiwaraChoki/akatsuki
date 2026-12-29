// Text you write again and again. In a message a template comes with its key, or by typing its short name.
import { useState } from "react";
import type { SnippetView } from "../../backend/types.ts";
import { htmlToText, textToHtml, variablesIn } from "../../compose/text.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { Dialog } from "../kit/Layer.tsx";
import { RowField } from "../kit/Rows.tsx";
import { Form, Part, RowText, Thing, useTell } from "./parts.tsx";

/** The text in one line; what is filled in later is named, not spelled. */
const inOneLine = (text: string) =>
  text
    .replace(/\{\{(\w+)\}\}/g, (_, name: string) => `[${name.replaceAll("_", " ")}]`)
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(", ")
    .replace(/([.,:;!?]), /g, "$1 ");

const BODY_MAX = 20 * 1024;

export function Templates() {
  const { backend, m } = useMailbox();
  const tell = useTell();
  const all = backend.useSnippets();
  const [open, setOpen] = useState<SnippetView | "new" | null>(null);
  const close = () => setOpen(null);
  const sorted = [...(all ?? [])].sort((a, b) => b.useCount - a.useCount || a.name.localeCompare(b.name));
  return (
    <Part
      id="templates"
      title="Templates"
      lead="For text you send often. In a message, open the menu and choose Use a template."
    >
      <ul className="fo-things">
        {sorted.map((s) => (
          <Thing
            key={s._id}
            title={s.name}
            line={inOneLine(htmlToText(s.bodyHtml))}
            onOpen={() => setOpen(s)}
          />
        ))}
      </ul>
      <p className="fo-part__acts">
        <TextAction aria-haspopup="dialog" onClick={() => setOpen("new")}>
          {all?.length === 0 ? "Write the first" : "Write another"}
        </TextAction>
      </p>
      <Dialog
        open={open !== null}
        onClose={close}
        title={open && open !== "new" ? open.name : "A new template"}
        wide
      >
        {open && (
          <TemplateForm
            key={open === "new" ? "new" : open._id}
            snippet={open === "new" ? undefined : open}
            onClose={close}
            onRemove={(s) => {
              close();
              void tell(m.removeSnippet({ snippetId: s._id }), `Deleted ${s.name}`);
            }}
          />
        )}
      </Dialog>
    </Part>
  );
}

function TemplateForm({
  snippet,
  onRemove,
  onClose,
}: {
  snippet?: SnippetView;
  onRemove: (s: SnippetView) => void;
  onClose: () => void;
}) {
  const { m } = useMailbox();
  const [name, setName] = useState(snippet?.name ?? "");
  const [shortcut, setShortcut] = useState(snippet?.shortcut ?? "");
  const [subject, setSubject] = useState(snippet?.subject ?? "");
  const was = snippet ? htmlToText(snippet.bodyHtml) : "";
  const [body, setBody] = useState(was);
  return (
    <Form
      onClose={onClose}
      onSave={async () => {
        if (!name.trim()) return "Give it a name.";
        if (!body.trim()) return "Write its text.";
        const short = shortcut.trim().replace(/^;/, "").toLowerCase();
        if (short && !/^[a-z0-9_-]{1,32}$/.test(short))
          return "A short name has only letters, digits, - and _.";
        const bodyHtml = body === was && snippet ? snippet.bodyHtml : textToHtml(body);
        if (bodyHtml.length > BODY_MAX) return "This text is too long for a template.";
        await m.saveSnippet({
          ...(snippet && { snippetId: snippet._id }),
          name: name.trim(),
          ...(short && { shortcut: short }),
          ...(subject.trim() && { subject: subject.trim() }),
          bodyHtml,
          variables: variablesIn(body),
        });
      }}
      aside={snippet && <TextAction onClick={() => onRemove(snippet)}>Delete</TextAction>}
    >
      <div className="fo-rows">
        <RowField data-autofocus label="Name" value={name} onText={setName} maxLength={120} />
        <RowField
          label="Short name"
          value={shortcut}
          onText={setShortcut}
          spellCheck={false}
          placeholder="None"
        />
        <RowField
          label="Subject"
          value={subject}
          onText={setSubject}
          placeholder="Leaves the subject as it is"
        />
      </div>
      <RowText label="Text" rows={8} value={body} onText={setBody} />
      <p className="fo-form__note fo-soft">
        {"{{first_name}}, {{name}}, {{email}}, {{day}} and {{date}} are filled in for you."}
      </p>
    </Form>
  );
}
