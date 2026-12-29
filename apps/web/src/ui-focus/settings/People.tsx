// Exceptions for single people or whole companies: who counts as important, whose pictures show, who is blocked.
import { useState } from "react";
import { isEmail } from "../../compose/text.ts";
import { blockSender } from "../../senders/block.ts";
import { BLOCK_RULE_PREFIX } from "../../settings/ruleModel.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { RowField } from "../kit/Rows.tsx";
import { Ask, Choice, Part, useTell } from "./parts.tsx";

const YES_NO = [
  { id: "yes", label: "Yes" },
  { id: "no", label: "No" },
] as const;

export function People() {
  const { backend, m } = useMailbox();
  const tell = useTell();
  const rules = backend.useRules() ?? [];
  const [typed, setTyped] = useState("");
  const who = typed.trim().toLowerCase();
  const valid = isEmail(who) || /^@[^\s@]+\.[^\s@]+$/.test(who);
  const pref = backend.useSenderPrefFull(valid ? who : null);
  const blocked = rules.filter((r) => r.name.startsWith(BLOCK_RULE_PREFIX));
  const block = (sender: string, on: boolean) =>
    tell(
      blockSender(sender, on, { m, rules }),
      on ? `Blocked ${sender}` : `${sender} can write to you again`,
    );
  return (
    <Part id="people" title="People" lead="Decide about one person, or about a whole company.">
      <div className="fo-rows">
        <RowField
          label="Who"
          type="text"
          inputMode="email"
          spellCheck={false}
          value={typed}
          onText={setTyped}
          placeholder="mara@example.com or @example.com"
        />
      </div>
      {valid && pref !== undefined && (
        <div className="fo-decide">
          <Ask q="Are they important to you?" note="Rules can use this.">
            <Choice
              label="Important"
              value={pref?.vip ? "yes" : "no"}
              options={YES_NO}
              onPick={(v) => tell(m.setSenderPref({ sender: who, vip: v === "yes" }))}
            />
          </Ask>
          <Ask q="Do their pictures always show?">
            <Choice
              label="Pictures always show"
              value={pref?.allowRemoteImages ? "yes" : "no"}
              options={YES_NO}
              onPick={(v) => tell(m.setSenderPref({ sender: who, allowRemoteImages: v === "yes" }))}
            />
          </Ask>
          <Ask q="Where does their new mail go?">
            <Choice
              label="New mail"
              value={pref?.blocked ? "trash" : "inbox"}
              options={[
                { id: "inbox", label: "To the inbox" },
                { id: "trash", label: "To Trash, blocked" },
              ]}
              onPick={(v) => block(who, v === "trash")}
            />
          </Ask>
        </div>
      )}
      {blocked.length > 0 && (
        <>
          <h3 className="fo-part__sub">Blocked</h3>
          <ul>
            {blocked.map((r) => {
              const sender = r.name.slice(BLOCK_RULE_PREFIX.length);
              return (
                <li key={r._id} className="fo-known">
                  <p>{sender}</p>
                  <TextAction aria-label={`Unblock ${sender}`} onClick={() => void block(sender, false)}>
                    Unblock
                  </TextAction>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Part>
  );
}
