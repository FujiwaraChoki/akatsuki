// Everyone in a conversation, with their addresses: the check whether someone is who they say they are.
import { capitalize, countOf } from "@akatsuki/pilot";
import * as Clipboard from "expo-clipboard";
import { useMemo } from "react";
import { ScrollView, View } from "react-native";
import { useAvatars } from "../../src/lib/avatars";
import { displayName } from "../../src/vm/format";
import { say } from "../state/actions";
import type { Message } from "../state/conversation";
import { SPACE, useFocus } from "../theme";
import { Avatar } from "./Avatar";
import { TextAction } from "./Button";
import { Sheet } from "./Sheet";
import { Txt } from "./Txt";

export function PeopleSheet({
  messages,
  mine,
  open,
  onClose,
}: {
  messages: readonly Message[];
  mine: ReadonlySet<string>;
  open: boolean;
  onClose: () => void;
}) {
  const { c } = useFocus();
  const people = useMemo(() => {
    const seen = new Map<string, { name?: string; email: string }>();
    for (const m of [...messages].reverse())
      for (const a of [m.from, ...m.to, ...m.cc])
        if (a && (!seen.has(a.email.toLowerCase()) || (a.name && !seen.get(a.email.toLowerCase())!.name)))
          seen.set(a.email.toLowerCase(), a);
    return [...seen.values()];
  }, [messages]);
  const avatars = useAvatars(open ? people.map((p) => p.email) : []);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        people.length === 1 ? "In this conversation" : capitalize(countOf(people.length, "person", "people"))
      }
    >
      <ScrollView style={{ flexGrow: 0 }}>
        {people.map((p, i) => (
          <View
            key={p.email}
            style={{
              marginHorizontal: SPACE.paper,
              minHeight: 64,
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              borderBottomWidth: i === people.length - 1 ? 0 : 0.5,
              borderBottomColor: c.line,
            }}
          >
            <Avatar name={displayName(p)} email={p.email} data={avatars.get(p.email.toLowerCase())} />
            <View style={{ flex: 1 }}>
              <Txt medium numberOfLines={1}>
                {mine.has(p.email.toLowerCase()) ? "You" : displayName(p)}
              </Txt>
              <Txt tone="faint" selectable numberOfLines={1} ellipsizeMode="middle">
                {p.email}
              </Txt>
            </View>
            <TextAction
              label="Copy"
              spoken={`Copy ${p.email}`}
              onPress={() => {
                void Clipboard.setStringAsync(p.email);
                onClose();
                say("Address copied");
              }}
            />
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}
