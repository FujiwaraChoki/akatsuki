// Conversations behind a few words ("two receipts", "Noah wrote too"): one line each, and each opens.
import { View } from "react-native";
import { useMail } from "../../src/state/mail";
import { type Row, usePageState } from "../logic/PageProvider";
import { cleanSubject, nameOf, personOf } from "../logic/pilot";
import { rowDate } from "../logic/when";
import { LeafBody, LeafLine, useLeaf } from "./Leaf";

export function ThreadLeaf({
  title,
  threadIds,
  onOpen,
}: {
  title: string;
  threadIds: readonly string[];
  onOpen: (threadId: string) => void;
}) {
  const page = usePageState();
  const mail = useMail();
  const leaf = useLeaf();
  const rows = threadIds.map((id) => page.rowOf(id)).filter((r): r is Row => !!r);
  return (
    <LeafBody title={title}>
      <View>
        {rows.map((r) => (
          <LeafLine
            key={r._id}
            title={nameOf(personOf(r, mail.selfEmails))}
            note={cleanSubject(r.subject) || r.snippet}
            detail={rowDate(r.lastMessageAt, page.now, mail.timeZone)}
            onPress={() => {
              leaf.close();
              onOpen(r._id);
            }}
          />
        ))}
      </View>
    </LeafBody>
  );
}
