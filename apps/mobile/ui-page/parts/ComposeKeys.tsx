// The keys of a letter. In a conversation they are there while somebody writes in it: a text scope turns the single
// keys of the page off (E would archive in the middle of a word).
import { Platform, TextInput } from "react-native";
import { useShortcuts } from "../../src/state/keyboard";

/** Lets go of the field that is written in. False when there was none. */
function letGo(): boolean {
  const at = (
    Platform.OS === "web" ? TextInput.State.currentlyFocusedField() : TextInput.State.currentlyFocusedInput()
  ) as { blur?: () => void } | null;
  at?.blur?.();
  return at != null;
}

export function ComposeKeys({
  send,
  later,
  discard,
  out,
}: {
  send: () => void;
  later: () => void;
  discard?: () => void;
  /** Escape, when nothing is being written in. */
  out: () => void;
}) {
  useShortcuts("compose", {
    "compose.send": send,
    "compose.sendLater": later,
    ...(discard && { "compose.discard": discard }),
    "compose.close": () => {
      if (!letGo()) out();
    },
  });
  return null;
}
