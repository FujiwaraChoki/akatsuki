// The words of a letter, editable where they stand. What is missing ("[time]") stands on a wash; a tap into it takes
// the whole of it, so that typing replaces it.
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { type HostInstance, Platform, Text, TextInput, type TextInputInstance, View } from "react-native";
import { findBlanks, nextBlank, splitBlanks } from "../logic/pilot";
import { MAX_SCALE, TYPE, usePage } from "../theme";
import { unread } from "./a11y";
import { Type } from "./Type";

export interface EditorHandle {
  focus(): void;
  blur(): void;
  /** Selects the next thing that is missing. */
  fill(): void;
}

export function Editor({
  ref,
  text,
  onChange,
  onFocusChange,
  placeholder,
  label,
  autoFocus = false,
  held = true,
  minHeight,
  onCaret,
}: {
  ref?: Ref<EditorHandle>;
  text: string;
  onChange: (text: string) => void;
  onFocusChange?: (focused: boolean) => void;
  placeholder?: string;
  label: string;
  autoFocus?: boolean;
  /** Whether "[time]" is something missing: in a letter written by hand brackets are only brackets. */
  held?: boolean;
  minHeight?: number;
  /** Where the line being written ends, in the window: the page keeps it above the keyboard. */
  onCaret?: (bottom: number) => void;
}) {
  const p = usePage();
  const input = useRef<TextInputInstance>(null);
  const caret = useRef(0);
  const [at, setAt] = useState<number | null>(null);
  const frame = useRef<HostInstance>(null);
  const latest = useRef(text);
  latest.current = text;

  // iOS keeps the height of a field whose words are taken back from outside (undo, another stance): it starts anew.
  const typed = useRef(text);
  const turn = useRef(0);
  if (typed.current !== text) {
    typed.current = text;
    turn.current++;
  }

  const select = (start: number, end: number) => {
    const node = input.current as unknown as {
      setSelection?: (a: number, b: number) => void;
      setSelectionRange?: (a: number, b: number) => void;
    } | null;
    if (node?.setSelectionRange) node.setSelectionRange(start, end);
    else node?.setSelection?.(start, end);
  };

  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
    fill() {
      const blank = nextBlank(latest.current, caret.current);
      input.current?.focus();
      if (!blank) return;
      setAt(blank.end);
      setTimeout(() => select(blank.start, blank.end), Platform.OS === "web" ? 0 : 60);
    },
  }));
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  const styled = Platform.OS !== "web";
  return (
    <View ref={frame} collapsable={false}>
      {/* The words up to the caret, laid out unseen: the only way to know the height it stands at. */}
      {at !== null && onCaret ? (
        <View
          {...unread()}
          pointerEvents="none"
          style={{ position: "absolute", left: 0, right: 0, top: 0, opacity: 0 }}
          onLayout={(e) => {
            const { height } = e.nativeEvent.layout;
            frame.current?.measureInWindow((_x, y) => onCaret(y + height));
          }}
        >
          <Type>{`${text.slice(0, at)}\u200b`}</Type>
        </View>
      ) : null}
      <TextInput
        key={styled ? turn.current : "field"}
        autoFocus={styled && at !== null}
        ref={input}
        // On iOS the words are children, so that a blank can look like one; browsers only take a value.
        {...(styled ? {} : { value: text })}
        onChangeText={(t) => {
          typed.current = t;
          onChange(t);
        }}
        onFocus={() => {
          setAt((x) => x ?? latest.current.length);
          onFocusChange?.(true);
        }}
        onBlur={() => {
          setAt(null);
          onFocusChange?.(false);
        }}
        onSelectionChange={(e) => {
          const { start, end } = e.nativeEvent.selection;
          caret.current = end;
          setAt(end);
          if (start !== end || !held) return;
          const inside = findBlanks(latest.current).find((b) => start > b.start && start < b.end);
          if (inside) select(inside.start, inside.end);
        }}
        multiline
        scrollEnabled={false}
        placeholder={placeholder}
        placeholderTextColor={p.ink.faint}
        selectionColor={p.ink.full}
        keyboardAppearance={p.mode}
        accessibilityLabel={label}
        maxFontSizeMultiplier={MAX_SCALE.text}
        {...(Platform.OS === "web" && { rows: 1 })}
        style={[
          TYPE.text,
          {
            color: p.ink.full,
            padding: 0,
            paddingTop: 0,
            paddingBottom: 0,
            margin: 0,
            minHeight,
            textAlignVertical: "top",
          },
          Platform.OS === "web" &&
            ({ outlineStyle: "none", fieldSizing: "content", resize: "none", overflow: "hidden" } as object),
        ]}
      >
        {styled ? held ? <Blanks text={text} /> : text : undefined}
      </TextInput>
    </View>
  );
}

/** Text with what is missing on a wash; also for letters that are only read. */
export function Blanks({ text }: { text: string }) {
  const p = usePage();
  return splitBlanks(text).map((part, i) =>
    part.blank ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one text have no other name
      <Text key={i} style={{ backgroundColor: p.missing, color: p.ink.full }}>
        {part.text}
      </Text>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one text have no other name
      <Text key={i}>{part.text}</Text>
    ),
  );
}
