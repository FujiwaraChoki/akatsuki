// What Akatsuki learned about you: read it, change it, take single lines out, or have all of it forgotten. It is
// encrypted on the devices; a new one gets the key from one that has it, or from the recovery code.
import type { Memory } from "@akatsuki/ai";
import { nameOf } from "@akatsuki/pilot";
import { useState } from "react";
import { useMailbox } from "../data/mailbox.tsx";
import { Button, TextAction } from "../kit/controls.tsx";
import { Dialog } from "../kit/Layer.tsx";
import { RowField } from "../kit/Rows.tsx";
import { Form, Part, RowText, useTell } from "./parts.tsx";

const NOTHING: Memory = { v: 1, about: "", voice: "", people: [], facts: [], learnedAt: 0, seenUntil: 0 };
const FEW = 5;
const LEAD =
  "Learned from the mail you send, and used only to write for you. It is encrypted on your devices, so our servers cannot read it.";

type Open = null | "about" | "voice" | "fact" | "code" | "forget" | "join" | "restart";

export function MemoryPart() {
  const { ai, mem, toast, backend } = useMailbox();
  const tell = useTell();
  const [open, setOpen] = useState<Open>(null);
  const emails = mem.memory?.people.map((p) => p.email).slice(0, 12) ?? [];
  const known = backend.useCorrespondents(emails.length > 0 ? emails : null) ?? [];
  const called = (email: string) =>
    nameOf({ email, name: known.find((k) => k.email.toLowerCase() === email.toLowerCase())?.name });
  const [all, setAll] = useState({ people: false, facts: false });
  const [busy, setBusy] = useState(false);
  const close = () => setOpen(null);
  const lib = ai.ai;
  if (mem.status === "loading" || !lib) return null;
  const now = mem.memory ?? NOTHING;
  const save = async (next: Memory) => {
    if (!(await mem.save(next))) throw new Error("This device does not have the key yet.");
  };
  /** Taken out at once; Undo puts it back. */
  const forget = async (next: Memory, what: string) => {
    if (await tell(save(next)))
      toast({
        title: `Forgot ${what}`,
        action: { label: "Undo", shortcut: "undo", onAction: () => void tell(save(now)) },
      });
  };

  if (mem.status === "waiting")
    return (
      <Part id="memory" title="What Akatsuki knows about you" lead={LEAD}>
        <p className="fo-prose">
          Your other devices have it and this one does not, yet. Open Settings on one of them and let this
          device in. It must show the same code:
        </p>
        <p className="fo-cipher">{mem.fingerprint}</p>
        <p className="fo-part__acts">
          <TextAction ink underline aria-haspopup="dialog" onClick={() => setOpen("join")}>
            Use the recovery code
          </TextAction>
          <TextAction aria-haspopup="dialog" onClick={() => setOpen("restart")}>
            Start again without it
          </TextAction>
        </p>
        <Dialog open={open === "join"} onClose={close} title="Your recovery code">
          <Join onClose={close} />
        </Dialog>
        <Sure
          open={open === "restart"}
          onClose={close}
          title="Start again?"
          text="What your other devices know is deleted there too and cannot be brought back."
          go="Delete it and start again"
          onGo={() => tell(mem.startOver(), "Akatsuki starts from nothing")}
        />
      </Part>
    );

  const learn = async () => {
    setBusy(true);
    await tell(
      mem.learnNow(true).then((r) => {
        toast({
          title:
            r === "updated"
              ? "Read your newest sent mail"
              : r === "nothing"
                ? "There is no new sent mail to learn from"
                : "This does not work right now. Try again later",
        });
      }),
    );
    setBusy(false);
  };
  const empty = !(now.about || now.voice || now.people.length || now.facts.length);

  return (
    <Part id="memory" title="What Akatsuki knows about you" lead={LEAD}>
      {mem.waiting.map((d) => (
        <section key={d.deviceId} className="fo-let-in" aria-label={`${d.name} asks to know this`}>
          <p>
            {d.name} asks to know this too. Let it in only if it shows{" "}
            <span className="fo-cipher">{d.fingerprint}</span>
          </p>
          <p className="fo-part__acts">
            <TextAction ink underline onClick={() => void tell(mem.approve(d), `${d.name} is let in`)}>
              Let it in
            </TextAction>
            <TextAction onClick={() => void tell(mem.dismissDevice(d.deviceId))}>Refuse</TextAction>
          </p>
        </section>
      ))}
      <Said title="About you" text={now.about} onEdit={() => setOpen("about")} />
      <Said title="How you write" text={now.voice} onEdit={() => setOpen("voice")} />
      {now.people.length > 0 && (
        <Lines
          title="The people you write to"
          lines={now.people.map((p) => ({
            key: p.email,
            strong: called(p.email),
            text: p.note,
            hint: p.email,
          }))}
          all={all.people}
          onAll={() => setAll({ ...all, people: true })}
          onForget={(email) =>
            void forget({ ...now, people: now.people.filter((p) => p.email !== email) }, called(email))
          }
        />
      )}
      <Lines
        title="Good to know"
        lines={now.facts.map((f) => ({ key: f, text: f }))}
        all={all.facts}
        onAll={() => setAll({ ...all, facts: true })}
        onForget={(f) => void forget({ ...now, facts: now.facts.filter((x) => x !== f) }, "this")}
        onAdd={() => setOpen("fact")}
      />
      <p className="fo-part__acts">
        <TextAction
          disabled={busy || mem.learning || ai.status("learn") !== "ready"}
          onClick={() => void learn()}
        >
          {busy || mem.learning ? "Reading your sent mail" : "Learn from recent mail"}
        </TextAction>
        {mem.status === "ready" && (
          <TextAction aria-haspopup="dialog" onClick={() => setOpen("code")}>
            Recovery code
          </TextAction>
        )}
        {!empty && (
          <TextAction aria-haspopup="dialog" onClick={() => setOpen("forget")}>
            Forget everything
          </TextAction>
        )}
      </p>

      <Dialog
        open={open === "about" || open === "voice"}
        onClose={close}
        title={open === "voice" ? "How you write" : "About you"}
      >
        {(open === "about" || open === "voice") && (
          <Edit
            text={now[open]}
            max={open === "about" ? 1200 : 2000}
            hint={
              open === "about"
                ? "What you do, who you work with, what is going on."
                : "How long, how formal, how you begin and how you sign off."
            }
            onClose={close}
            onSave={(text) => save(lib.editMemory(now, { [open]: text }))}
          />
        )}
      </Dialog>
      <Dialog open={open === "fact"} onClose={close} title="What should Akatsuki know?">
        <Fact
          onClose={close}
          onSave={(text) => save({ ...now, facts: [...now.facts.filter((f) => f !== text), text] })}
          full={now.facts.length >= 40}
        />
      </Dialog>
      <Dialog
        open={open === "code"}
        onClose={close}
        title="Your recovery code"
        actions={
          <>
            <TextAction
              onClick={() =>
                void tell(navigator.clipboard.writeText(mem.recoveryCode() ?? ""), "Copied the recovery code")
              }
            >
              Copy
            </TextAction>
            <Button quiet data-autofocus onClick={close}>
              Close
            </Button>
          </>
        }
      >
        <p className="fo-dialog__text">
          It opens what Akatsuki knows on a new device when no other device is at hand. We do not have it.
          Keep it where you keep your passwords.
        </p>
        <p className="fo-cipher fo-cipher--long">{open === "code" && mem.recoveryCode()}</p>
      </Dialog>
      <Sure
        open={open === "forget"}
        onClose={close}
        title="Forget everything?"
        text="On every device, and it cannot be brought back. Akatsuki learns again from the mail you send next, unless you turn it off."
        go="Forget everything"
        onGo={() => tell(mem.forget(), "Akatsuki forgot everything about you")}
      />
    </Part>
  );
}

/** A last question before something that cannot be undone. */
export function Sure({
  open,
  onClose,
  title,
  text,
  go,
  onGo,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  text: string;
  go: string;
  onGo: () => unknown;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      actions={
        <>
          <TextAction data-autofocus onClick={onClose}>
            Cancel
          </TextAction>
          <Button
            quiet
            onClick={() => {
              onClose();
              void onGo();
            }}
          >
            {go}
          </Button>
        </>
      }
    >
      <p className="fo-dialog__text">{text}</p>
    </Dialog>
  );
}

function Said({ title, text, onEdit }: { title: string; text: string; onEdit: () => void }) {
  return (
    <div className="fo-said">
      <div className="fo-said__head">
        <h3 className="fo-said__title">{title}</h3>
        <TextAction
          aria-haspopup="dialog"
          aria-label={`${text ? "Edit" : "Write"}: ${title}`}
          onClick={onEdit}
        >
          {text ? "Edit" : "Write it"}
        </TextAction>
      </div>
      <p className="fo-said__text">{text || <span className="fo-faint">Nothing yet.</span>}</p>
    </div>
  );
}

function Lines({
  title,
  lines,
  all,
  onAll,
  onForget,
  onAdd,
}: {
  title: string;
  lines: readonly { key: string; strong?: string; text: string; hint?: string }[];
  all: boolean;
  onAll: () => void;
  onForget: (key: string) => void;
  onAdd?: () => void;
}) {
  const shown = all ? lines : lines.slice(0, FEW);
  return (
    <div className="fo-said">
      <div className="fo-said__head">
        <h3 className="fo-said__title">{title}</h3>
        {onAdd && (
          <TextAction aria-haspopup="dialog" onClick={onAdd}>
            Add something
          </TextAction>
        )}
      </div>
      {lines.length === 0 && <p className="fo-faint">Nothing yet.</p>}
      <ul>
        {shown.map((l) => (
          <li key={l.key} className="fo-known">
            <p>
              {l.strong && (
                <span className="fo-known__who" title={l.hint}>
                  {l.strong}
                </span>
              )}
              {l.text}
            </p>
            <TextAction aria-label={`Forget ${l.strong ?? l.text}`} onClick={() => onForget(l.key)}>
              Forget
            </TextAction>
          </li>
        ))}
      </ul>
      {lines.length > shown.length && <TextAction onClick={onAll}>Show all {lines.length}</TextAction>}
    </div>
  );
}

function Edit({
  text,
  max,
  hint,
  onSave,
  onClose,
}: {
  text: string;
  max: number;
  hint: string;
  onSave: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(text);
  return (
    <Form onClose={onClose} onSave={async () => onSave(value.trim()).then(() => null)}>
      <RowText label={hint} rows={7} maxLength={max} value={value} onText={setValue} />
    </Form>
  );
}

function Fact({
  onSave,
  onClose,
  full,
}: {
  onSave: (text: string) => Promise<void>;
  onClose: () => void;
  full: boolean;
}) {
  const [value, setValue] = useState("");
  return (
    <Form
      save="Remember it"
      onClose={onClose}
      onSave={async () => {
        const text = value.replace(/\s+/g, " ").trim();
        if (!text) return "Write one sentence.";
        if (full) return "It holds 40 of these. Forget one first.";
        await onSave(text);
      }}
    >
      <RowText
        label="One sentence, as you would tell a new colleague."
        rows={2}
        maxLength={160}
        value={value}
        onText={setValue}
        placeholder="I never take calls on Fridays."
      />
    </Form>
  );
}

function Join({ onClose }: { onClose: () => void }) {
  const { mem } = useMailbox();
  const [code, setCode] = useState("");
  return (
    <Form
      save="Use it"
      onClose={onClose}
      onSave={async () => {
        if (!code.trim()) return "Paste or type the code.";
        await mem.join(code);
      }}
    >
      <div className="fo-rows">
        <RowField data-autofocus label="Code" spellCheck={false} value={code} onText={setCode} />
      </div>
    </Form>
  );
}
