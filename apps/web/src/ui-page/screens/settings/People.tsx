// What holds for one sender: whether they matter, whether their pictures load, and whether they may write at all.
import { useState } from "react";
import { useBackend } from "../../../backend/context.tsx";
import { isEmail } from "../../../compose/text.ts";
import { BLOCK_RULE_PREFIX } from "../../../settings/ruleModel.ts";
import { Choice, Field } from "../../kit/Inline.tsx";
import { DONE, notify } from "../../kit/notices.tsx";
import { Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { attempt, Line, Note, P, Part } from "./parts.tsx";

const DOMAIN = /^@[^\s@]+\.[^\s@]+$/;

export function People() {
  const { m, setBlocked } = useMail();
  const backend = useBackend();
  const rules = backend.useRules() ?? [];
  const [text, setText] = useState("");
  const sender = text.trim().toLowerCase();
  const valid = isEmail(sender) || DOMAIN.test(sender);
  const pref = backend.useSenderPrefFull(valid ? sender : null);
  const blocked = rules
    .filter((r) => r.name.startsWith(BLOCK_RULE_PREFIX))
    .map((r) => r.name.slice(BLOCK_RULE_PREFIX.length));
  const block = async (who: string, on: boolean) => {
    if (await attempt(() => setBlocked(who, on)))
      notify({
        id: DONE,
        title: on ? `${who} is blocked.` : `${who} can write to you again.`,
        durationMs: 8000,
        action: { label: "Undo", onAction: () => void attempt(() => setBlocked(who, !on)) },
      });
  };
  return (
    <>
      <P>
        How should Akatsuki treat{" "}
        <Field
          label="Address or domain"
          inputMode="email"
          autoComplete="off"
          placeholder="mara@example.com"
          value={text}
          aria-invalid={(sender !== "" && !valid) || undefined}
          onChange={(e) => setText(e.target.value)}
        />
        ?
      </P>
      {valid && pref !== undefined ? (
        <P>
          {sender.startsWith("@") ? "Everyone there" : "This person"}{" "}
          <Choice
            label="How much they matter"
            value={pref?.vip ?? false}
            options={[
              { value: true, label: "matters to you", hint: "Akatsuki is told, and rules can use it" },
              { value: false, label: "is like everyone else" },
            ]}
            onChange={(vip) => void attempt(() => m.setSenderPref({ sender, vip }))}
          />
          . Pictures in their mail{" "}
          <Choice
            label="Pictures"
            value={pref?.allowRemoteImages ?? false}
            options={[
              { value: true, label: "are shown" },
              { value: false, label: "wait until you ask" },
            ]}
            onChange={(allowRemoteImages) =>
              void attempt(() => m.setSenderPref({ sender, allowRemoteImages }))
            }
          />
          . What they write{" "}
          <Choice
            label="What they write"
            value={pref?.blocked ?? false}
            options={[
              { value: false, label: "reaches you" },
              { value: true, label: "goes to the trash", hint: "Blocked" },
            ]}
            onChange={(on) => void block(sender, on)}
          />
          .
        </P>
      ) : (
        <Note>An address, or everyone at one place, like @example.com.</Note>
      )}
      <Part title={blocked.length > 0 ? "Blocked" : undefined}>
        {blocked.length === 0 ? (
          <Note>Nobody is blocked. To block someone, open their letter and choose More.</Note>
        ) : (
          <ul className="pa-set__list" aria-label="Blocked">
            {blocked.map((who) => (
              <Line
                key={who}
                acts={
                  <Word aria-label={`Unblock ${who}`} onClick={() => void block(who, false)}>
                    Unblock
                  </Word>
                }
              >
                {who}
              </Line>
            ))}
          </ul>
        )}
      </Part>
    </>
  );
}
