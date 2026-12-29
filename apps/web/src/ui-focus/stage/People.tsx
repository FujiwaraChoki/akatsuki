// Who is in a conversation: names, addresses, and the two things worth deciding about a person.
import { firstNameOf, nameOf } from "@akatsuki/pilot";
import { navigate } from "../../app/router.tsx";
import type { ThreadDetail, ThreadRow } from "../../backend/types.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { Avatar } from "../kit/Avatar.tsx";
import { TextAction } from "../kit/controls.tsx";

export function People({
  row,
  detail,
  onClose,
}: {
  row: ThreadRow;
  detail: ThreadDetail | null;
  onClose: () => void;
}) {
  const { myEmails, backend, m, toast } = useMailbox();
  const seen = new Map<string, { name?: string; email: string }>();
  for (const a of [
    ...(row.lastFrom ? [row.lastFrom] : []),
    ...row.participants,
    ...(detail?.messages.flatMap((x) => [...x.to, ...x.cc]) ?? []),
  ]) {
    const email = a.email.toLowerCase();
    if (!myEmails.has(email) && !seen.get(email)?.name) seen.set(email, a);
  }
  const people = [...seen.values()];
  const first = people[0];
  const pref = backend.useSenderPrefFull(first?.email.toLowerCase() ?? null);
  return (
    <div className="fo-crowd">
      <ul>
        {people.slice(0, 12).map((a) => (
          <li key={a.email} className="fo-crowd__one">
            <Avatar name={a.name} email={a.email} size={32} />
            <span className="fo-crowd__name">
              {nameOf(a)}
              {a.name && <span className="fo-small fo-soft">{a.email}</span>}
            </span>
          </li>
        ))}
      </ul>
      {first && (
        <p className="fo-crowd__acts">
          <TextAction
            small
            ink
            underline
            onClick={() => {
              onClose();
              navigate(`/compose?to=${encodeURIComponent(first.email)}`);
            }}
          >
            Write to {firstNameOf(first)}
          </TextAction>
          <TextAction
            small
            ink
            underline
            onClick={() => {
              const vip = !pref?.vip;
              void m.setSenderPref({ sender: first.email.toLowerCase(), vip }).then(() =>
                toast({
                  title: vip
                    ? `${firstNameOf(first)} comes first from now on`
                    : `${firstNameOf(first)} no longer comes first`,
                }),
              );
              onClose();
            }}
          >
            {pref?.vip ? "No longer first" : `Put ${firstNameOf(first)} first`}
          </TextAction>
        </p>
      )}
    </div>
  );
}
