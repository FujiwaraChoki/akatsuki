// The words on the paper while nobody types in them: blanks as gaps to tap, the rest of the old text greyed while a new
// one is written over it, and after that the new words alone in ink for a moment, with everything that stayed in grey.
import { splitBlanks } from "@akatsuki/pilot";
import { useEffect, useRef, useState } from "react";
import { Platform, Text, type TextProps } from "react-native";
import { typeStyle } from "../kit/Txt";
import { changedPieces } from "../logic/words";
import { useShow } from "../state/show";
import { FONT, useFocus } from "../theme";

export type Pieces = readonly { text: string; changed: boolean }[];
/** Long enough to find the new words and read them. */
const SETTLE = 2600;

/** Marks for the words that differ from the version before, for a moment after a revision has finished. */
function useSettling(
  text: string,
  instruction: string | null,
  previous: string | null,
  onChanged?: (pieces: Pieces) => void,
) {
  const told = useRef(onChanged);
  told.current = onChanged;
  const before = useRef<string | null>(null);
  const [marks, setMarks] = useState<{ of: string; pieces: { text: string; changed: boolean }[] } | null>(
    null,
  );
  if (instruction !== null) before.current = previous;
  // The showcase keeps the marks, so that they can be photographed.
  const settle = useShow() === "changed" ? 60_000 : SETTLE;
  useEffect(() => {
    if (instruction !== null || before.current === null) return;
    const old = before.current;
    before.current = null;
    if (!old.trim() || old === text) return;
    const pieces = changedPieces(old, text);
    // Written anew from the first word to the last: there is nothing to point at.
    if (!pieces.some((p) => p.changed) || !pieces.some((p) => !p.changed)) return;
    setMarks({ of: text, pieces });
    told.current?.(pieces);
    const id = setTimeout(() => setMarks(null), settle);
    return () => clearTimeout(id);
  }, [instruction, text, settle]);
  return marks && marks.of === text ? marks.pieces : null;
}

export function ReplyText({
  text,
  instruction = null,
  previous = null,
  value = "",
  at = null,
  onBlank,
  onChanged,
  ...props
}: TextProps & {
  text: string;
  instruction?: string | null;
  previous?: string | null;
  /** Typed for the blank that starts at `at`. */
  value?: string;
  at?: number | null;
  onBlank?: (start: number) => void;
  /** A revision has finished: its text in pieces, new and kept. */
  onChanged?: (pieces: Pieces) => void;
}) {
  const { c } = useFocus();
  const settling = useSettling(text, instruction, previous, onChanged);
  const rest =
    instruction !== null && previous ? previous.slice(text === previous ? previous.length : text.length) : "";
  let offset = 0;
  return (
    <Text
      testID="reply-text"
      maxFontSizeMultiplier={2}
      {...props}
      style={[typeStyle("body"), { color: c.ink }, props.style]}
    >
      {settling
        ? settling.map((p, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one finished text, never reordered
            <Text key={i} style={p.changed ? null : { color: c.faint }}>
              {p.text}
            </Text>
          ))
        : splitBlanks(text).map((p) => {
            const start = offset;
            offset += p.text.length;
            if (!p.blank) return p.text;
            const typed = at === start && value.trim() ? value : null;
            return (
              <Text
                key={start}
                testID="blank"
                // The browser does not allow a button in a button; there the line below has the focus.
                accessibilityRole={Platform.OS === "web" ? undefined : "button"}
                accessibilityLabel={`Blank: ${p.blank.label}`}
                onPress={onBlank ? () => onBlank(start) : undefined}
                suppressHighlighting
                style={{ color: c.alert, fontFamily: FONT.medium, backgroundColor: c.alertWash }}
              >
                {`\u00A0${typed ?? p.blank.label}\u00A0`}
              </Text>
            );
          })}
      {rest ? <Text style={{ color: c.faint }}>{rest}</Text> : null}
    </Text>
  );
}
