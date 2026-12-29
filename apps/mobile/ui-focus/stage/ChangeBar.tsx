// The line under a reply. Usually "Say what to change". While a blank holds Send it asks for that blank instead, and
// what is typed appears in the letter at once. While Akatsuki rewrites it shows the wish and a way to stop.
import { type Blank, fillBlank, type ReplyState } from "@akatsuki/pilot";
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { Pressable, TextInput, type TextInputInstance, View } from "react-native";
import * as haptics from "../../src/lib/haptics";
import { fieldStyle, IconButton } from "../kit/Button";
import { Glyph } from "../kit/Glyph";
import { type Listening, Mic } from "../kit/Mic";
import { Txt } from "../kit/Txt";
import { complain } from "../state/actions";
import { replies } from "../state/stores";
import type { Writer } from "../state/writer";
import { useFocus } from "../theme";

export interface ChangeBarHandle {
  focus(): void;
}

/** "Fill in the time", "Fill in your address". */
export const blankTitle = (label: string) =>
  `Fill in ${/^(?:your|my|our|the|their|his|her|a|an)\b/i.test(label) ? "" : "the "}${label}`;

export function ChangeBar({
  id,
  reply,
  writer,
  blank,
  value,
  onValue,
  active,
  empty,
  onFocusChange,
  ref,
}: {
  /** The key in the reply store. */
  id: string;
  reply: ReplyState;
  writer: Writer;
  /** The blank to fill, when there is one. */
  blank: Blank | null;
  /** What is typed for the blank so far; the letter shows it. */
  value: string;
  onValue: (v: string) => void;
  /** Only the card in front has a microphone. */
  active: boolean;
  /** Nothing is written yet: the line asks what to say. */
  empty: string;
  onFocusChange?: (focused: boolean) => void;
  ref?: Ref<ChangeBarHandle>;
}) {
  const { c } = useFocus();
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useState("");
  const [listening, setListening] = useState<Listening>({ kind: "off" });
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);

  const busy = reply.instruction !== null;
  const current = blank ? value : text;
  const change = (v: string) => (blank ? onValue(v) : setText(v));

  const ask = (instruction: string) => {
    const wish = instruction.trim();
    if (!wish) return;
    haptics.tick();
    input.current?.blur();
    setText("");
    void writer.revise(id, wish).then((r) => {
      if ("problem" in r) {
        setText(wish);
        complain("write", r.problem);
      } else if (r.result === "failed") setText(wish);
      else if (r.result === "done") haptics.impact();
    });
  };
  const submit = () => {
    if (!blank) return ask(text);
    if (!value.trim()) return;
    haptics.tick();
    replies.edit(id, fillBlank(reply.text, blank, value).text);
    onValue("");
    input.current?.blur();
  };

  const placeholder = blank ? blankTitle(blank.label) : reply.text.trim() ? "Say what to change" : empty;
  // Versions are worth a button only when the text is no longer one of the three it started as.
  const versions = !current && !blank && (reply.canRedo || (reply.canUndo && reply.stance === null));
  return (
    <View
      style={{
        minHeight: 48,
        borderRadius: 24,
        backgroundColor: c.well,
        flexDirection: "row",
        alignItems: "center",
        paddingLeft: 18,
        paddingRight: 2,
      }}
    >
      {listening.kind !== "off" ? (
        <Txt
          chrome
          size="body"
          tone="soft"
          numberOfLines={1}
          accessibilityLiveRegion="polite"
          style={{ flex: 1 }}
        >
          {listening.kind === "writing"
            ? "Writing down what you said"
            : `${listening.elapsed}   ${listening.held ? "Let go when you are done" : "Tap when you are done"}`}
        </Txt>
      ) : busy ? (
        <Txt chrome size="body" tone="faint" numberOfLines={1} style={{ flex: 1 }}>
          {reply.instruction}
        </Txt>
      ) : (
        <TextInput
          ref={input}
          testID="change-field"
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          placeholderTextColor={blank ? c.alert : c.faint}
          selectionColor={c.ink}
          value={current}
          onChangeText={change}
          onSubmitEditing={submit}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          returnKeyType={blank ? "done" : "send"}
          submitBehavior="submit"
          maxFontSizeMultiplier={1.3}
          style={[fieldStyle(c.ink), { flex: 1, minWidth: 0, height: 48 }]}
        />
      )}
      {busy ? (
        <IconButton
          testID="stop"
          name="stop"
          size={14}
          label="Stop and keep the text as it was"
          onPress={() => replies.stop(id)}
        />
      ) : current.trim() ? (
        <Pressable
          testID="change-go"
          accessibilityRole="button"
          accessibilityLabel={blank ? "Put it in" : "Change it"}
          onPress={submit}
          hitSlop={6}
          style={({ pressed }) => ({
            width: 34,
            height: 34,
            marginRight: 5,
            borderRadius: 17,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: c.ink,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Glyph name={blank ? "check" : "up"} size={15} color={c.page} strong />
        </Pressable>
      ) : (
        <>
          {versions && reply.canUndo ? (
            <IconButton
              testID="version-undo"
              name="undo"
              size={17}
              label="Back to the version before"
              onPress={() => replies.undo(id)}
            />
          ) : null}
          {versions && reply.canRedo ? (
            <IconButton
              testID="version-redo"
              name="redo"
              size={17}
              label="Forward to the newer version"
              onPress={() => replies.redo(id)}
            />
          ) : null}
          {active ? <Mic label="Say what to change" onText={ask} onListening={setListening} /> : null}
        </>
      )}
    </View>
  );
}
