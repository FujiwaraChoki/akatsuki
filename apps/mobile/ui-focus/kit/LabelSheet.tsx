// The labels of the mailbox a conversation is in. A tap puts one on or takes it off, at once; the sheet stays open.

import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { useQuery } from "convex/react";
import { ScrollView, View } from "react-native";
import { useMail } from "../../src/state/mail";
import { SPACE, useFocus } from "../theme";
import { Row } from "./Button";
import { Glyph } from "./Glyph";
import { Sheet } from "./Sheet";
import { Txt } from "./Txt";

export function LabelSheet({
  threadId,
  open,
  onClose,
  onToggle,
}: {
  threadId: string;
  open: boolean;
  onClose: () => void;
  onToggle: (labelId: string, add: boolean) => void;
}) {
  const { c } = useFocus();
  const mail = useMail();
  const data = useQuery(api.mail.getThread, open ? { threadId: threadId as Id<"threads"> } : "skip");
  const labels = data
    ? mail.labels
        .filter((l) => l.accountId === data.account._id && l.labelKey.startsWith("l:"))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  return (
    <Sheet open={open} onClose={onClose} title="Labels">
      {labels.length === 0 ? (
        <Txt tone="soft" style={{ paddingHorizontal: SPACE.paper, paddingBottom: 24 }}>
          {data ? "This mailbox has no labels yet. You can make them in Settings." : " "}
        </Txt>
      ) : (
        <ScrollView style={{ flexGrow: 0 }}>
          {labels.map((l, i) => {
            const on = data!.thread.labelKeys.includes(l.labelKey);
            return (
              <Row
                key={l._id}
                testID={`label-${l.name}`}
                title={l.name}
                selected={on}
                last={i === labels.length - 1}
                onPress={() => onToggle(l._id, !on)}
                trailing={
                  <View style={{ width: 22 }}>{on ? <Glyph name="check" color={c.ink} strong /> : null}</View>
                }
              />
            );
          })}
        </ScrollView>
      )}
    </Sheet>
  );
}
