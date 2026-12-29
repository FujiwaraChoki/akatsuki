// What the search understood: a sentence when Akatsuki read one, and under it every part, which can be changed or
// taken out. Nothing is hidden behind the sentence.
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { fieldStyle, GoButton, TextAction } from "../kit/Button";
import { Sheet } from "../kit/Sheet";
import { Txt } from "../kit/Txt";
import { type PartWords, partWords, type SearchPart } from "../logic/search";
import { MOTION, SPACE, useFocus } from "../theme";
import type { Search } from "./useSearch";

export function SearchHead({ search }: { search: Search }) {
  const { c } = useFocus();
  const [at, setAt] = useState<number | null>(null);
  const { reading, parts, problems } = search;
  const busy = reading.state === "busy";
  return (
    <View style={{ paddingHorizontal: SPACE.edge, paddingBottom: 12 }}>
      {reading.state === "done" ? (
        <Animated.View entering={FadeIn.duration(MOTION.base)}>
          <Txt
            testID="understood"
            size="ask"
            medium
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
          >
            {reading.explanation}
          </Txt>
        </Animated.View>
      ) : (
        <Txt size="title" medium accessibilityRole="header" style={{ opacity: busy ? 0.4 : 1 }}>
          Search
        </Txt>
      )}
      {busy ? (
        <Txt tone="soft" accessibilityLiveRegion="polite" style={{ marginTop: 12 }}>
          Reading your sentence
        </Txt>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          {parts.map((p, i) => {
            const w = partWords(p);
            return (
              <Pressable
                // biome-ignore lint/suspicious/noArrayIndexKey: a part is its place in the line
                key={i}
                testID={`part-${i}`}
                accessibilityRole="button"
                accessibilityLabel={`${w.before} ${w.value}`.trim()}
                accessibilityHint={
                  w.open ? "Changes this part of the search" : "Takes this out of the search"
                }
                onPress={() => setAt(i)}
                hitSlop={4}
                style={({ pressed }) => ({
                  minHeight: 36,
                  maxWidth: "100%",
                  borderRadius: 18,
                  paddingHorizontal: 14,
                  justifyContent: "center",
                  backgroundColor: pressed ? c.wellPressed : c.well,
                })}
              >
                <Txt numberOfLines={1} tone="soft">
                  {w.before ? `${w.before} ` : ""}
                  <Txt medium>{w.value}</Txt>
                </Txt>
              </Pressable>
            );
          })}
        </View>
      )}
      {reading.state === "error" ? (
        <Txt tone="soft" accessibilityLiveRegion="polite" style={{ marginTop: 12 }}>
          {reading.text}
        </Txt>
      ) : null}
      {problems.map((p) => (
        <Txt key={p} tone="alert" style={{ marginTop: 12 }}>
          {p.charAt(0).toUpperCase() + p.slice(1)}
        </Txt>
      ))}
      {reading.state === "done" && search.egress ? (
        <Txt size="small" tone="faint" style={{ marginTop: 12 }}>
          {`Only your sentence and the names of your labels were read. ${search.egress}.`}
        </Txt>
      ) : null}
      <PartSheet
        part={at === null ? null : (parts[at] ?? null)}
        onClose={() => setAt(null)}
        onChange={(value) => {
          const i = at;
          setAt(null);
          if (i !== null) search.change(i, value);
        }}
      />
    </View>
  );
}

function PartSheet({
  part,
  onClose,
  onChange,
}: {
  part: SearchPart | null;
  onClose: () => void;
  onChange: (value: string | null) => void;
}) {
  // What was open stays readable while the sheet slides away.
  const [last, setLast] = useState<{ part: SearchPart; words: PartWords } | null>(null);
  if (part && part !== last?.part) setLast({ part, words: partWords(part) });
  return (
    <Sheet
      open={part !== null}
      onClose={onClose}
      title={last ? (last.words.open ? last.words.before : last.words.value) : undefined}
    >
      {last ? (
        <PartForm key={last.part.raw} value={last.part.value} open={last.words.open} onChange={onChange} />
      ) : null}
    </Sheet>
  );
}

function PartForm({
  value,
  open,
  onChange,
}: {
  value: string;
  open: boolean;
  onChange: (value: string | null) => void;
}) {
  const { c } = useFocus();
  const [text, setText] = useState(value);
  const out = <TextAction testID="part-out" label="Take this out" onPress={() => onChange(null)} />;
  if (!open)
    return (
      <View style={{ paddingHorizontal: SPACE.paper, paddingBottom: 8 }}>
        <Txt size="body" tone="soft">
          Only mail like this is shown.
        </Txt>
        <View style={{ marginTop: 16 }}>
          <GoButton testID="part-out" wide label="Take this out" onPress={() => onChange(null)} />
        </View>
      </View>
    );
  return (
    <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
      <View
        style={{
          height: 52,
          borderRadius: 26,
          backgroundColor: c.well,
          paddingHorizontal: 20,
          justifyContent: "center",
        }}
      >
        <TextInput
          testID="part-field"
          autoFocus
          value={text}
          onChangeText={setText}
          selectTextOnFocus
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          selectionColor={c.ink}
          onSubmitEditing={() => onChange(text)}
          style={[fieldStyle(c.ink), { height: 52 }]}
        />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 8, paddingTop: 12 }}>
        {out}
        <View style={{ flex: 1 }} />
        <GoButton testID="part-use" label="Search" disabled={!text.trim()} onPress={() => onChange(text)} />
      </View>
    </View>
  );
}
