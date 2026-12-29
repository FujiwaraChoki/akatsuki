// Everything that can be done to a conversation, as words. Later and Archive are one gesture away on the page; the
// rest lives here.
import { SYS } from "@akatsuki/mail-model";
import { useMail } from "../../src/state/mail";
import type { Row } from "../logic/PageProvider";
import { firstNameOf, personOf } from "../logic/pilot";
import type { Acts } from "../logic/useActs";
import { LabelLeaf, MoveLeaf } from "./LabelLeaf";
import { LeafBody, LeafLine, useLeaf } from "./Leaf";
import { TimeLeaf } from "./TimeLeaf";

export interface ActionLeafProps {
  row: Row;
  acts: Acts;
  title: string;
  /** On the page Later and Archive are part of the list; a conversation has them on screen already. */
  first?: boolean;
  /** More lines, before the ones that remove it. */
  extra?: readonly { title: string; note?: string; onPress: () => void }[];
  /** Not on today's page, where the sentence changes: a note says what was done. */
  away?: boolean;
  /** It left the page. */
  onLeft?: () => void;
}

export function ActionLeaf({
  row,
  acts,
  title,
  first = false,
  away = false,
  extra = [],
  onLeft,
}: ActionLeafProps) {
  const mail = useMail();
  const leaf = useLeaf();
  const who = personOf(row, mail.selfEmails);
  const name = firstNameOf(who);
  const starred = row.labelKeys.includes(SYS.starred);
  const unread = row.unreadCount > 0;
  const inbox = row.labelKeys.includes(SYS.inbox);
  const then =
    (run: () => void, leaves = false) =>
    () => {
      leaf.close();
      run();
      if (leaves) onLeft?.();
    };
  const time = (purpose: "later" | "remind") =>
    leaf.open(
      <TimeLeaf
        purpose={purpose}
        onPick={(at) => {
          if (purpose === "remind") return void acts.remind([row], at);
          acts.later([row], at, away);
          onLeft?.();
        }}
      />,
      { label: purpose === "later" ? "Later" : "Remind me" },
    );
  return (
    <LeafBody title={title}>
      {first ? (
        <>
          <LeafLine title="Later" onPress={() => time("later")} />
          {inbox ? (
            <LeafLine title="Archive" onPress={then(() => void acts.archive([row], undefined, away), true)} />
          ) : null}
        </>
      ) : null}
      <LeafLine title="Remind me if nobody answers" onPress={() => time("remind")} />
      <LeafLine
        title={starred ? "Remove the star" : "Star"}
        onPress={then(() => acts.mark(starred ? "unstar" : "star", [row]))}
      />
      <LeafLine
        title={unread ? "Mark as read" : "Mark as unread"}
        onPress={then(() => acts.mark(unread ? "markRead" : "markUnread", [row]))}
      />
      <LeafLine
        title="Labels"
        onPress={() => leaf.open(<LabelLeaf rows={[row]} acts={acts} />, { label: "Labels" })}
      />
      <LeafLine
        title="Move to a folder"
        onPress={() =>
          leaf.open(<MoveLeaf rows={[row]} acts={acts} onLeft={onLeft} />, { label: "Move to a folder" })
        }
      />
      {extra.map((e) => (
        <LeafLine key={e.title} title={e.title} note={e.note} onPress={then(e.onPress)} />
      ))}
      <LeafLine title="Report as spam" ink="faint" onPress={then(() => void acts.spam([row], away), true)} />
      {who ? (
        <LeafLine
          title={`Block ${name}`}
          ink="faint"
          onPress={() =>
            leaf.open(
              <LeafBody title={`Block ${name}?`}>
                <LeafLine
                  title={`Block ${who.email}`}
                  note="Nothing more from this address reaches your page, and this conversation goes to spam."
                  onPress={then(() => void acts.block(row, who), true)}
                />
                <LeafLine title="Cancel" ink="faint" onPress={leaf.close} />
              </LeafBody>,
              { label: "Block" },
            )
          }
        />
      ) : null}
      <LeafLine title="Move to trash" ink="faint" onPress={then(() => void acts.trash([row], away), true)} />
    </LeafBody>
  );
}
