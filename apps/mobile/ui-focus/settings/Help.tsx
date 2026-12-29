// What a finger and a keyboard can do. Everything here also has a button or a menu row, so nothing has to be learned.
import { formatKeys, keysFor } from "@akatsuki/shortcuts";
import { useWindowDimensions, View } from "react-native";
import { useKeyboard } from "../../src/state/keyboard";
import { MOBILE_SHORTCUTS } from "../../src/vm/keyboard";
import { Group, Page } from "../kit/Page";
import { Txt } from "../kit/Txt";
import { RADIUS, SPACE, useFocus } from "../theme";

const TOUCH: readonly { title: string; rows: readonly (readonly [string, string])[] }[] = [
  {
    title: "One person at a time",
    rows: [
      ["Swipe the message right", "Done, and on to the next person"],
      ["Swipe the message left", "Later, at a time you choose"],
      ["Swipe the paper sideways", "The next of the three answers"],
      ["Pull the paper up", "Change the text yourself"],
      ["Pull the paper down", "More room for their message"],
      ["Hold Send", "Send it later"],
      ["Hold the microphone", "Say what to change, and let go"],
    ],
  },
  {
    title: "In All mail",
    rows: [
      ["Swipe a line right", "Done"],
      ["Swipe a line left", "Later"],
      ["Hold a line", "Select several"],
    ],
  },
];

/** An id of the shortcut map, or the key itself where the map has none. */
type Key = readonly [id: string, says: string];
const KEYS: readonly { title: string; rows: readonly Key[] }[] = [
  {
    title: "Moving on",
    rows: [
      ["compose.send", "Send"],
      ["thread.archive", "Done, without an answer"],
      ["thread.snooze", "Later"],
      ["nav.next", "Next person or line"],
      ["nav.prev", "The one before"],
      ["undo", "Undo"],
    ],
  },
  {
    title: "The answer",
    rows: [
      ["=1", "First answer"],
      ["=2", "Second answer"],
      ["=3", "Third answer"],
      ["thread.reply", "Into the text"],
      ["=escape", "Out of the text, and back"],
    ],
  },
  {
    title: "The conversation",
    rows: [
      ["thread.star", "Star"],
      ["thread.label", "Label"],
      ["thread.remind", "Remind me if nobody answers"],
      ["thread.toggleRead", "Mark as unread"],
      ["thread.forward", "Forward"],
      ["thread.spam", "Report as spam"],
      ["thread.trash", "Move to Trash"],
    ],
  },
  {
    title: "In All mail",
    rows: [
      ["nav.open", "Open"],
      ["select.toggle", "Select"],
      ["select.all", "Select all"],
      ["search.open", "Search"],
    ],
  },
  {
    title: "Anywhere",
    rows: [
      ["compose.new", "New message"],
      ["go.home", "Your run"],
      ["go.inbox", "Inbox"],
      ["go.drafts", "Drafts"],
      ["go.sent", "Sent"],
      ["settings.open", "Settings"],
      ["help.shortcuts", "This page"],
    ],
  },
];

function Line({ says, top, children }: { says: string; top?: boolean; children: React.ReactNode }) {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale > 1.35;
  return (
    <View
      accessible
      style={{
        flexDirection: stacked ? "column" : "row",
        alignItems: stacked || top ? "flex-start" : "center",
        gap: stacked ? 2 : 16,
        minHeight: 40,
        paddingVertical: 6,
        paddingHorizontal: SPACE.edge,
      }}
    >
      <Txt style={{ flex: stacked ? undefined : 1 }}>{says}</Txt>
      {children}
    </View>
  );
}

export function HelpScreen() {
  const { c } = useFocus();
  const { platform, keymap } = useKeyboard();
  const keyOf = (id: string): string | null => {
    if (id.startsWith("=")) return formatKeys(id.slice(1), platform);
    const key = MOBILE_SHORTCUTS.has(id) ? keysFor(id, platform, keymap)[0] : undefined;
    return key ? formatKeys(key, platform) : null;
  };
  return (
    <Page
      testID="help"
      title="Gestures and keys"
      lead="Everything here also has a button. Nothing is ever sent by a swipe."
    >
      {TOUCH.map((g) => (
        <Group key={g.title} title={g.title}>
          {g.rows.map(([what, does]) => (
            <Line key={what} says={what} top>
              <Txt tone="soft" style={{ flex: 1 }}>
                {does}
              </Txt>
            </Line>
          ))}
        </Group>
      ))}
      <Txt
        size="ask"
        medium
        accessibilityRole="header"
        style={{ paddingHorizontal: SPACE.edge, marginTop: 8 }}
      >
        With a keyboard
      </Txt>
      <View style={{ height: 20 }} />
      {KEYS.map((g) => (
        <Group key={g.title} title={g.title}>
          {g.rows.map(([id, says]) => {
            const key = keyOf(id);
            return key ? (
              <Line key={id} says={says}>
                <View
                  style={{
                    backgroundColor: c.well,
                    borderRadius: RADIUS.thumb,
                    paddingHorizontal: 9,
                    minWidth: 30,
                    height: 28,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Txt chrome size="small" medium>
                    {key}
                  </Txt>
                </View>
              </Line>
            ) : null;
          })}
        </Group>
      ))}
    </Page>
  );
}
