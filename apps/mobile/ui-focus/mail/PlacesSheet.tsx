// Every place mail can be, as words in two columns, so that the thumb reaches all of them. With more than one mailbox the first line says whose places these are.
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { useQuery } from "convex/react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { countLabel } from "../../src/vm/format";
import { editableLabels, renamableFolders } from "../../src/vm/labels";
import { TextAction } from "../kit/Button";
import { Sheet } from "../kit/Sheet";
import { Txt } from "../kit/Txt";
import { PLACES, type PlaceId } from "../logic/mail";
import { accountName } from "../logic/words";
import { SPACE, useFocus } from "../theme";

/** The ones used every day stand first; the rest are a step away. */
const ORDER: readonly PlaceId[] = [
  "inbox",
  "starred",
  "snoozed",
  "scheduled",
  "drafts",
  "sent",
  "archive",
  "all",
  "spam",
  "trash",
];

export function PlacesSheet({
  open,
  onClose,
  place,
  accountId,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  /** The place shown now: a place id or a label key. */
  place: string;
  accountId: string | null;
  onPick: (place: string, accountId: string | null) => void;
}) {
  const mail = useMail();
  const { fontScale } = useWindowDimensions();
  const accounts = mail.accounts.filter((a) => a.status !== "removing");
  const unread = useQuery(
    api.mail.unreadCounts,
    open && mail.entitled
      ? {
          labelKeys: [SYS.inbox],
          ...(accountId && { accountId: accountId as (typeof accounts)[number]["_id"] }),
        }
      : "skip",
  );
  const labels = [...editableLabels(mail.labels), ...renamableFolders(mail.labels)].filter(
    (l) => !accountId || l.accountId === accountId,
  );
  const go = (next: string, account = accountId) => {
    onClose();
    onPick(next, account);
  };
  const title = (name: string, account: string) => {
    // Two mailboxes may have a label of the same name; then the row says whose it is.
    const twice = labels.filter((l) => l.name === name).length > 1;
    return twice ? accountName(mail.accountById.get(account)) : undefined;
  };
  const wide = fontScale > 1.35;
  const grid = { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: SPACE.paper - 10 } as const;
  return (
    <Sheet open={open} onClose={onClose}>
      {accounts.length > 1 ? (
        <View
          accessibilityRole="tablist"
          style={{ flexDirection: "row", gap: 24, paddingHorizontal: SPACE.paper, paddingBottom: 4 }}
        >
          {[
            { _id: null, name: "All" },
            ...accounts.map((a) => ({ _id: a._id as string, name: accountName(a) })),
          ].map((a) => (
            <TextAction
              key={a._id ?? "all"}
              testID={`mailbox-${a.name}`}
              label={a.name}
              spoken={a._id ? `Only ${a.name}` : "All mailboxes"}
              tone={a._id === accountId ? "ink" : "faint"}
              underline={a._id === accountId}
              selected={a._id === accountId}
              onPress={() => onPick(place.startsWith("l:") ? "inbox" : place, a._id)}
              style={{ flexShrink: 1 }}
            />
          ))}
        </View>
      ) : null}
      <ScrollView style={{ flexGrow: 0 }}>
        <View style={grid}>
          {ORDER.map((id) => {
            const n = id === "inbox" ? unread?.[SYS.inbox] : undefined;
            const name = PLACES.find((x) => x.id === id)!.title;
            return (
              <Spot
                key={id}
                testID={`place-${id}`}
                wide={wide}
                name={name}
                detail={countLabel(n) || undefined}
                spoken={n ? `${name}, ${n} unread` : name}
                here={place === id}
                onPress={() => go(id)}
              />
            );
          })}
        </View>
        {labels.length > 0 ? (
          <Txt
            size="small"
            medium
            tone="soft"
            accessibilityRole="header"
            style={{ paddingHorizontal: SPACE.paper, paddingTop: 16, paddingBottom: 2 }}
          >
            Labels
          </Txt>
        ) : null}
        <View style={grid}>
          {labels.map((l) => {
            const whose = title(l.name, l.accountId);
            return (
              <Spot
                key={l._id}
                testID={`place-${l.name}`}
                wide={wide}
                name={l.name}
                detail={whose}
                spoken={whose ? `${l.name}, ${whose}` : l.name}
                here={place === l.labelKey}
                onPress={() => go(l.labelKey)}
              />
            );
          })}
        </View>
      </ScrollView>
    </Sheet>
  );
}

/** One place. Where the text is large each has the whole width. */
function Spot({
  name,
  detail,
  spoken,
  here,
  wide,
  onPress,
  testID,
}: {
  name: string;
  detail?: string;
  spoken: string;
  here: boolean;
  wide: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { c } = useFocus();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ selected: here }}
      onPress={() => {
        haptics.tick();
        onPress();
      }}
      style={({ pressed }) => ({
        width: wide ? "100%" : "50%",
        minHeight: 48,
        paddingHorizontal: 10,
        borderRadius: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: here || pressed ? c.well : "transparent",
      })}
    >
      <Txt size="body" medium={here} numberOfLines={1} style={{ flexShrink: 1 }}>
        {name}
      </Txt>
      {detail ? (
        <Txt tone="soft" numberOfLines={1} style={{ flexShrink: 1 }}>
          {detail}
        </Txt>
      ) : null}
    </Pressable>
  );
}
