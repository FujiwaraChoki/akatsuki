// A line to write one thing on: a name, an address, a password. It is a ruled line on the page, written on in the page's
// own type, and the rule takes full ink while it is written on. Its label stands over it and stays.
import { type Ref, useState } from "react";
import { Platform, TextInput, type TextInputInstance, type TextInputProps, View } from "react-native";
import { MAX_SCALE, TYPE, usePage } from "../theme";
import { Type } from "./Type";

export function Field({
  label,
  bare = false,
  big = false,
  note,
  problem,
  style,
  ref,
  lines,
  ...input
}: Omit<TextInputProps, "style" | "multiline"> & {
  label: string;
  /** The label is only spoken: what the field is for stands right above it already. */
  bare?: boolean;
  /** For a code: large, and spaced. */
  big?: boolean;
  /** Under the field. */
  note?: string | null;
  /** Under the field, in place of the note, and read out. */
  problem?: string | null;
  style?: object;
  /** Several lines: the height it starts with. */
  lines?: number;
  ref?: Ref<TextInputInstance>;
}) {
  const p = usePage();
  const [focused, setFocused] = useState(false);
  const { onFocus, onBlur } = input;
  return (
    <View style={style}>
      {bare ? null : (
        <Type as="note" ink="faint" style={{ marginBottom: lines === undefined ? 0 : 2 }}>
          {label}
        </Type>
      )}
      <TextInput
        ref={ref}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={p.ink.faint}
        selectionColor={p.ink.full}
        keyboardAppearance={p.mode}
        accessibilityLabel={label}
        accessibilityHint={problem ?? undefined}
        maxFontSizeMultiplier={MAX_SCALE.word}
        multiline={lines !== undefined}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          lines === undefined ? TYPE.past : TYPE.text,
          {
            paddingHorizontal: 0,
            borderBottomWidth: 1,
            borderColor: problem ? p.ink.accent : focused ? p.ink.full : p.thread,
            color: p.ink.full,
          },
          lines === undefined
            ? { lineHeight: undefined, height: 46 }
            : { minHeight: lines * 25 + 20, paddingTop: 8, paddingBottom: 12, textAlignVertical: "top" },
          big && [TYPE.title, { lineHeight: undefined, height: 64, letterSpacing: 10 }],
          Platform.OS === "web" && ({ outlineStyle: "none" } as object),
        ]}
      />
      {problem || note ? (
        <Type
          as="note"
          ink={problem ? "accent" : "faint"}
          accessibilityLiveRegion={problem ? "polite" : "none"}
          style={{ marginTop: 8 }}
        >
          {problem ?? note}
        </Type>
      ) : null}
    </View>
  );
}
