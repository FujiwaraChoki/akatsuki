// What can be done with everything that is picked. The likely thing is the button; the rest are symbols beside it.
import { SYS } from "@akatsuki/mail-model";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMail } from "../../src/state/mail";
import { editableLabels } from "../../src/vm/labels";
import { GoButton, IconButton, Row } from "../kit/Button";
import { Glyph } from "../kit/Glyph";
import { Sheet } from "../kit/Sheet";
import { TimeSheet } from "../kit/TimeSheet";
import { Txt } from "../kit/Txt";
import type { MailLike, Place } from "../logic/mail";
import { accountName } from "../logic/words";
import { useFocusActions } from "../state/actions";
import { MOTION, RADIUS, SPACE, useFocus } from "../theme";

const has = (t: MailLike, key: string) => t.labelKeys.includes(key);

export function PickBar({
  rows,
  place,
  onDone,
}: {
  rows: readonly MailLike[];
  place: Place["id"];
  /** The picking is over: something was done with it. */
  onDone: () => void;
}) {
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  const act = useFocusActions();
  const [sheet, setSheet] = useState<"later" | "label" | "more" | null>(null);
  const n = rows.length;
  const end = (then: () => void) => () => {
    setSheet(null);
    onDone();
    then();
  };
  const all = (key: string) => rows.every((t) => has(t, key));
  const inTrash = all(SYS.trash);
  const inSpam = all(SYS.spam);
  const main = inTrash
    ? { label: "Put back", go: () => void act.bringBack(rows, "trash") }
    : inSpam
      ? { label: "Not spam", go: () => void act.bringBack(rows, "spam") }
      : place === "snoozed"
        ? { label: "Bring back", go: () => void act.bringBack(rows, "snoozed") }
        : rows.some((t) => has(t, SYS.inbox))
          ? { label: "Archive", go: () => void act.doneMany(rows) }
          : { label: "Move to inbox", go: () => void act.bringBack(rows, "archive") };
  const read = rows.some((t) => t.unreadCount > 0 || has(t, SYS.unread));
  const star = !all(SYS.starred);
  const live = !inTrash && !inSpam;
  return (
    <>
      <Animated.View
        entering={FadeIn.duration(MOTION.quick)}
        exiting={FadeOut.duration(MOTION.quick)}
        style={{
          position: "absolute",
          left: SPACE.inset,
          right: SPACE.inset,
          bottom: Math.max(insets.bottom - 8, SPACE.inset),
          zIndex: 13,
          padding: 8,
          borderRadius: RADIUS.paper,
          backgroundColor: c.paper,
          borderWidth: 0.5,
          borderColor: c.paperLine,
          boxShadow: c.shadow,
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
        }}
      >
        {live ? (
          <IconButton testID="pick-later" name="clock" label="Later" onPress={() => setSheet("later")} />
        ) : null}
        {live ? (
          <IconButton testID="pick-label" name="tag" label="Label" onPress={() => setSheet("label")} />
        ) : null}
        {inTrash ? null : (
          <IconButton
            testID="pick-trash"
            name="trash"
            label="Move to Trash"
            onPress={end(() => void act.trashMany(rows))}
          />
        )}
        <IconButton testID="pick-more" name="more" label="More" onPress={() => setSheet("more")} />
        <View style={{ flex: 1 }} />
        <GoButton
          testID="pick-main"
          label={`${main.label} ${n}`}
          spoken={`${main.label}, ${n}`}
          onPress={end(main.go)}
        />
      </Animated.View>
      <TimeSheet
        use={sheet === "later" ? "later" : null}
        who=""
        onClose={() => setSheet(null)}
        onPick={(at) => end(() => act.laterMany(rows, at))()}
      />
      <Sheet open={sheet === "more"} onClose={() => setSheet(null)}>
        <Row
          icon={read ? "read" : "unread"}
          title={read ? "Mark as read" : "Mark as unread"}
          onPress={end(() => void act.markMany(rows, read ? "markRead" : "markUnread"))}
        />
        <Row
          icon={star ? "star" : "starred"}
          title={star ? "Star" : "Remove the star"}
          onPress={end(() => void act.markMany(rows, star ? "star" : "unstar"))}
          last={!live}
        />
        {live ? (
          <Row icon="spam" title="Report spam" onPress={end(() => void act.spamMany(rows))} last />
        ) : null}
      </Sheet>
      <PickLabels
        open={sheet === "label"}
        rows={rows}
        onClose={() => setSheet(null)}
        onPick={(labelId, accountId, add) => end(() => act.labelMany(rows, labelId, accountId, add))()}
      />
    </>
  );
}

/** Labels belong to one mailbox; with several picked it says how many of them a label can go on. */
function PickLabels({
  open,
  rows,
  onClose,
  onPick,
}: {
  open: boolean;
  rows: readonly MailLike[];
  onClose: () => void;
  onPick: (labelId: string, accountId: string, add: boolean) => void;
}) {
  const { c } = useFocus();
  const mail = useMail();
  const accounts = [...new Set(rows.map((t) => t.accountId))];
  const labels = editableLabels(mail.labels).filter((l) => accounts.includes(l.accountId));
  return (
    <Sheet open={open} onClose={onClose} title="Labels">
      {labels.length === 0 ? (
        <Txt tone="soft" style={{ paddingHorizontal: SPACE.paper, paddingBottom: 24 }}>
          There are no labels yet. You can make them in Settings.
        </Txt>
      ) : (
        <ScrollView style={{ flexGrow: 0 }}>
          {labels.map((l, i) => {
            const mine = rows.filter((t) => t.accountId === l.accountId);
            const on = mine.every((t) => has(t, l.labelKey));
            return (
              <Row
                key={l._id}
                testID={`pick-label-${l.name}`}
                title={l.name}
                detail={
                  accounts.length > 1
                    ? `${mine.length} in ${accountName(mail.accountById.get(l.accountId))}`
                    : undefined
                }
                selected={on}
                last={i === labels.length - 1}
                onPress={() => onPick(l._id, l.accountId, !on)}
                trailing={on ? <Glyph name="check" color={c.ink} strong /> : undefined}
              />
            );
          })}
        </ScrollView>
      )}
    </Sheet>
  );
}
