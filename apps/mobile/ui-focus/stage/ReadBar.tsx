// Under a message that asks for nothing: one button that says you have read it, and a reply for whoever wants one.
import { View } from "react-native";
import { GoButton, TextAction } from "../kit/Button";
import { VEIL, Veil } from "../kit/Fade";
import { RADIUS, SPACE, useFocus } from "../theme";

export const READ_BAR = 68;

export function ReadBar({
  bottom,
  ready,
  inInbox,
  onReply,
  onLater,
  onDone,
}: {
  bottom: number;
  ready: boolean;
  /** Something is only done once. */
  inInbox: boolean;
  onReply: () => void;
  onLater: () => void;
  onDone: () => void;
}) {
  const { c } = useFocus();
  return (
    <>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: bottom + READ_BAR + VEIL,
        }}
      >
        <Veil />
      </View>
      <View
        testID="read-bar"
        style={{
          position: "absolute",
          left: SPACE.inset,
          right: SPACE.inset,
          bottom,
          height: READ_BAR,
          borderRadius: RADIUS.paper,
          backgroundColor: c.paper,
          borderWidth: 0.5,
          borderColor: c.paperLine,
          boxShadow: c.shadow,
          flexDirection: "row",
          alignItems: "center",
          paddingLeft: SPACE.paper,
          paddingRight: 8,
          gap: 20,
        }}
      >
        <TextAction testID="reply" label="Reply" tone="ink" disabled={!ready} onPress={onReply} />
        <View style={{ flex: 1 }} />
        <TextAction testID="later" label="Later" tone="ink" disabled={!ready} onPress={onLater} />
        {inInbox ? <GoButton testID="done" label="Done" disabled={!ready} onPress={onDone} /> : null}
      </View>
    </>
  );
}
