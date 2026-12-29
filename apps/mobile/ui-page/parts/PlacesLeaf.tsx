// The contents page: every place mail can be in, then the labels, mailbox by mailbox.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { useStore } from "@akatsuki/pilot/react";
import { useQuery } from "convex/react";
import { View } from "react-native";
import { useMail } from "../../src/state/mail";
import { SCHEDULED_STATES, scheduledRows } from "../../src/vm/scheduled";
import { accountName } from "../logic/accounts";
import { PLACES } from "../logic/places";
import { kept } from "../logic/state";
import { LeafBody, LeafLine } from "./Leaf";
import { Type } from "./Type";

export function PlacesLeaf({
  accountId,
  current,
  onPick,
}: {
  accountId: string | null;
  /** The place or the label that is open. */
  current: string;
  onPick: (to: { place: string; label?: string }) => void;
}) {
  const mail = useMail();
  const counts = useQuery(
    api.mail.unreadCounts,
    mail.entitled
      ? { labelKeys: [SYS.inbox], ...(accountId ? { accountId: accountId as Id<"mailAccounts"> } : {}) }
      : "skip",
  );
  const sends = useQuery(api.sends.list, mail.entitled ? { states: [...SCHEDULED_STATES] } : "skip");
  const waiting = scheduledRows(sends ?? [], () => "").length;
  const here = useStore(kept).length;
  const detail: Partial<Record<string, string>> = {
    ...(counts?.[SYS.inbox] ? { inbox: `${counts[SYS.inbox]} unread` } : {}),
    ...(waiting > 0 ? { scheduled: String(waiting) } : {}),
    ...(here > 0 ? { drafts: `${here} on this phone` } : {}),
  };
  const own = mail.accounts
    .filter((a) => !accountId || a._id === accountId)
    .map((account) => ({
      account,
      labels: mail.labels
        .filter(
          (l) =>
            l.accountId === account._id &&
            l.labelKey.startsWith("l:") &&
            l.kind !== "system" &&
            !l.role &&
            !l.hidden &&
            !l.pendingDelete,
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((g) => g.labels.length > 0);
  return (
    <LeafBody title="Where to look">
      {PLACES.map((x) => (
        <LeafLine
          key={x.id}
          title={x.title}
          detail={detail[x.id]}
          ink={x.id === current ? "full" : "soft"}
          selected={x.id === current}
          onPress={() => onPick({ place: x.id })}
        />
      ))}
      {own.map((g) => (
        <View key={g.account._id} style={{ paddingTop: 18 }}>
          <Type as="note" ink="faint" accessibilityRole="header">
            {own.length > 1 ? `Labels in ${accountName(g.account, mail.accounts)}` : "Labels"}
          </Type>
          {g.labels.map((l) => (
            <LeafLine
              key={l._id}
              title={l.name}
              ink={l._id === current ? "full" : "soft"}
              selected={l._id === current}
              onPress={() => onPick({ place: "label", label: l._id })}
            />
          ))}
        </View>
      ))}
    </LeafBody>
  );
}
