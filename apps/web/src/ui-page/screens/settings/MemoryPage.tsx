// What Akatsuki knows about the person: every line can be read, rewritten and deleted. It is encrypted on the
// devices, so a new one has to be let in by one that has it, or by the recovery code.
import type { Memory } from "@akatsuki/ai";
import { useState } from "react";
import { useAiModuleFailed } from "../../../ai/module.ts";
import { navigate } from "../../../app/router.tsx";
import { Field } from "../../kit/Inline.tsx";
import { DONE, notify } from "../../kit/notices.tsx";
import { fullDay } from "../../kit/text.ts";
import { Button, Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { attempt, Line, Note, P, Part, Sure, Text } from "./parts.tsx";

const EMPTY: Memory = { v: 1, about: "", voice: "", people: [], facts: [], learnedAt: 0, seenUntil: 0 };

export function MemoryPage() {
  const { ai, mem, tz } = useMail();
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [fact, setFact] = useState("");
  const lib = ai.ai;
  const failed = useAiModuleFailed();
  if (failed && !lib)
    return <P>The memory could not be opened. It is tried again when there is a connection.</P>;
  if (mem.status === "loading" || !lib) return null;
  if (mem.status === "waiting") return <Waiting />;
  const now = mem.memory ?? EMPTY;
  /** Saves, and throws when it could not, so that the old words come back. */
  const save = async (next: Memory) => {
    const ok = await attempt(async () => {
      if (!(await mem.save(next)))
        throw new Error("This device cannot save the memory yet. Try again in a moment.");
    });
    if (!ok) throw new Error("refused");
  };
  const drop = (next: Memory) => {
    void save(next).then(
      () =>
        notify({
          id: DONE,
          title: "Forgotten.",
          durationMs: 8000,
          action: { label: "Undo", onAction: () => void save(now).catch(() => undefined) },
        }),
      () => undefined,
    );
  };
  const on = ai.settings.consent.grantedAt !== undefined;
  const egress = ai.egress("learn");
  const learn = ai.status("learn") === "ready";
  const nothing = !now.about && !now.voice && now.people.length === 0 && now.facts.length === 0;
  return (
    <>
      {mem.waiting.map((d) => (
        <section key={d.deviceId} className="pa-set__ask" aria-label={`${d.name} asks for your memory`}>
          <P>
            {d.name} asks for your memory. Let it in only if it shows{" "}
            <span className="pa-code">{d.fingerprint}</span>
          </P>
          <div className="pa-acts pa-set__foot">
            <Button onClick={() => void attempt(() => mem.approve(d), `${d.name} has your memory now.`)}>
              It shows that
            </Button>
            <Word onClick={() => void attempt(() => mem.dismissDevice(d.deviceId))}>Turn it away</Word>
          </div>
        </section>
      ))}
      <Note>
        {nothing
          ? on
            ? "Nothing yet. Akatsuki fills this in from the letters you send, or you write it yourself."
            : "Akatsuki is off, so it learns nothing. What you write here is used once it is on."
          : `Learned from the letters you send${now.learnedAt ? `, last on ${fullDay(now.learnedAt, tz)}` : ""}. Change anything that is wrong; what you write yourself is never overwritten.`}
      </Note>
      <Part title="Who you are">
        <Text
          label="Who you are"
          value={now.about}
          max={1200}
          placeholder="What you do, where you live, what you are working on."
          save={(about) => save(lib.editMemory(now, { about }))}
        />
      </Part>
      <Part title="How you write">
        <Text
          label="How you write"
          value={now.voice}
          max={2000}
          placeholder="Short, friendly sentences. First names. Best, and the name."
          save={(voice) => save(lib.editMemory(now, { voice }))}
        />
      </Part>
      {now.people.length > 0 && (
        <Part title="Your people">
          <ul className="pa-set__list pa-set__people" aria-label="Your people">
            {now.people.map((p) => (
              <Line
                key={p.email}
                acts={
                  <Word
                    aria-label={`Forget ${p.email}`}
                    onClick={() => drop({ ...now, people: now.people.filter((x) => x.email !== p.email) })}
                  >
                    Forget
                  </Word>
                }
              >
                {p.email}
                <Text
                  label={`About ${p.email}`}
                  value={p.note}
                  max={160}
                  save={(note) =>
                    save({
                      ...now,
                      people: note.trim()
                        ? now.people.map((x) => (x.email === p.email ? { ...x, note: note.trim() } : x))
                        : now.people.filter((x) => x.email !== p.email),
                    })
                  }
                />
              </Line>
            ))}
          </ul>
        </Part>
      )}
      <Part title="Good to know">
        <ul className="pa-set__list" aria-label="Good to know">
          {now.facts.map((f) => (
            <Line
              key={f}
              acts={
                <Word
                  aria-label={`Forget: ${f}`}
                  onClick={() => drop({ ...now, facts: now.facts.filter((x) => x !== f) })}
                >
                  Forget
                </Word>
              }
            >
              <Text
                label={`Change: ${f}`}
                value={f}
                max={160}
                save={(next) =>
                  save({
                    ...now,
                    facts: next.trim()
                      ? now.facts.map((x) => (x === f ? next.trim() : x))
                      : now.facts.filter((x) => x !== f),
                  })
                }
              />
            </Line>
          ))}
          {now.facts.length < 40 && (
            <li className="pa-set__line">
              <form
                className="pa-set__about"
                onSubmit={(e) => {
                  e.preventDefault();
                  const next = fact.trim();
                  if (!next || now.facts.includes(next)) return setFact("");
                  void save({ ...now, facts: [...now.facts, next] }).then(
                    () => setFact(""),
                    () => undefined,
                  );
                }}
              >
                <Field
                  label="Something it should know"
                  className="pa-field--wide"
                  autoCapitalize="sentences"
                  spellCheck
                  maxLength={160}
                  placeholder="Something it should know"
                  value={fact}
                  onChange={(e) => setFact(e.target.value)}
                />
              </form>
              {fact.trim() && <span className="pa-set__acts pa-ink--faint">Enter to keep it</span>}
            </li>
          )}
        </ul>
      </Part>
      <Part>
        <Note>
          Your devices encrypt this before it leaves them; Akatsuki cannot read it.
          {egress ? ` ${egress.replace(/\.?$/, ".")}` : ""}
        </Note>
        <div className="pa-acts pa-set__foot">
          {learn && (
            <Word
              full
              disabled={mem.learning}
              onClick={() =>
                void attempt(async () => {
                  const r = await mem.learnNow(true);
                  notify({
                    id: DONE,
                    title:
                      r === "updated"
                        ? "Read your newest letters."
                        : r === "nothing"
                          ? "You have not sent anything to learn from yet."
                          : "That is not possible right now.",
                  });
                })
              }
            >
              {mem.learning ? "Reading your letters" : "Learn from my letters now"}
            </Word>
          )}
          {!on && <Word onClick={() => navigate("/settings/ai")}>Turn Akatsuki on</Word>}
          {mem.status === "ready" && (
            <>
              <Word aria-expanded={code !== null} onClick={() => setCode(code ? null : mem.recoveryCode())}>
                {code ? "Hide the recovery code" : "Recovery code"}
              </Word>
              <Word onClick={() => setAsking(true)}>Forget everything</Word>
            </>
          )}
        </div>
        {code && (
          <div className="pa-set__code">
            <p className="pa-code" data-testid="recovery-code">
              {code}
            </p>
            <Note>
              Keep it somewhere safe. It opens your memory on a new device when none of the others is at hand.
            </Note>
          </div>
        )}
      </Part>
      {asking && (
        <Sure
          title="Forget everything?"
          button="Forget everything"
          onClose={() => setAsking(false)}
          onYes={async () => {
            if (await attempt(() => mem.forget(), "Akatsuki forgot everything about you.")) {
              setAsking(false);
              setCode(null);
            }
          }}
        >
          <p>
            Who you are, how you write and what it knows about your people is deleted on all your devices. It
            cannot be brought back.
            {on ? " While Akatsuki is on, it learns again from the letters you send." : ""}
          </p>
        </Sure>
      )}
    </>
  );
}

/** This device has no key yet. */
function Waiting() {
  const { mem } = useMail();
  const [code, setCode] = useState("");
  const [asking, setAsking] = useState(false);
  return (
    <>
      <P>
        Your memory is on your other devices, and this one has not been let in yet. Open Memory on one of them
        and check that it shows{" "}
        <span className="pa-code" data-testid="vault-code">
          {mem.fingerprint}
        </span>
      </P>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim())
            void attempt(() => mem.join(code.trim()).then(() => setCode("")), "This device has your memory.");
        }}
      >
        <P>
          No other device at hand? Type your{" "}
          <Field
            label="Recovery code"
            className="pa-field--code"
            autoComplete="off"
            placeholder="recovery code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </P>
        <div className="pa-acts pa-set__foot">
          <Button type="submit" held={!code.trim()}>
            Open my memory
          </Button>
          <Word onClick={() => setAsking(true)}>Start again without it</Word>
        </div>
      </form>
      {asking && (
        <Sure
          title="Start a new memory?"
          button="Delete it and start again"
          onClose={() => setAsking(false)}
          onYes={async () => {
            if (await attempt(() => mem.startOver(), "A new memory was started.")) setAsking(false);
          }}
        >
          <p>What your other devices know about you is deleted and cannot be brought back.</p>
        </Sure>
      )}
    </>
  );
}
