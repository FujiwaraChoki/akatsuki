// When: said in words, picked from the few that are nearly always meant, or taken from a month. Used to put a
// conversation off, to be reminded, and to send later.
import { useState } from "react";
import { Pressable, View } from "react-native";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { sameDay, stepMonth, timesOf, weeksOf } from "../logic/month";
import {
  capitalize,
  type Day,
  MONTH_NAMES,
  onPhrase,
  parseWhen,
  snoozePresets,
  untilPhrase,
  zonedParts,
} from "../logic/pilot";
import { HIT, usePage } from "../theme";
import { unread } from "./a11y";
import { Button } from "./Button";
import { Field } from "./Field";
import { Glyph } from "./Glyph";
import { LeafBody, LeafLine, useLeaf } from "./Leaf";
import { Type, Word } from "./Type";

export type TimeFor = "later" | "remind" | "send";
const WORDS: Record<
  TimeFor,
  { title: string; say: string; button: (at: number, now: number, tz: string) => string }
> = {
  later: {
    title: "Until when?",
    say: "Monday morning, the 5th, in two weeks",
    button: (at, now, tz) => `Put off until ${untilPhrase(at, now, tz)}`,
  },
  remind: {
    title: "Remind you when?",
    say: "Friday at 9, in three days",
    button: (at, now, tz) => `Remind me ${onPhrase(at, now, tz)}`,
  },
  send: {
    title: "When should it leave?",
    say: "Tomorrow at 8, Monday morning",
    button: (at, now, tz) => `Send ${onPhrase(at, now, tz)}`,
  },
};

export function TimeLeaf({
  purpose,
  note,
  initial = null,
  onPick,
}: {
  purpose: TimeFor;
  /** What it is about: a name, a subject. */
  note?: string;
  initial?: number | null;
  onPick: (at: number) => void;
}) {
  const p = usePage();
  const mail = useMail();
  const leaf = useLeaf();
  const tz = mail.timeZone;
  const [now] = useState(() => Date.now());
  const today = zonedParts(now, tz);
  const [said, setSaid] = useState("");
  const [calendar, setCalendar] = useState(false);
  const [month, setMonth] = useState({ y: today.y, m: today.m });
  const [day, setDay] = useState<Day | null>(null);
  const [picked, setPicked] = useState<number | null>(initial);
  const w = WORDS[purpose];
  const spoken = said.trim() ? parseWhen(said, now, tz) : null;
  const at = said.trim() ? spoken : picked;

  const pick = (time: number) => {
    haptics.success();
    leaf.close();
    onPick(time);
  };
  const times = day ? timesOf(day, now, tz) : [];

  return (
    <LeafBody
      title={w.title}
      footer={at !== null ? <Button title={w.button(at, now, tz)} onPress={() => pick(at)} /> : null}
    >
      {note ? (
        <Type as="note" ink="faint" numberOfLines={1} style={{ marginTop: -8, marginBottom: 12 }}>
          {note}
        </Type>
      ) : null}
      <Field
        label="Say when"
        bare
        value={said}
        onChangeText={setSaid}
        placeholder={w.say}
        returnKeyType="done"
        onSubmitEditing={() => at !== null && pick(at)}
      />
      {said.trim() ? (
        <Type
          as="note"
          ink="faint"
          accessibilityLiveRegion="polite"
          style={{ minHeight: 40, paddingTop: 10 }}
        >
          {spoken === null
            ? "That is not a time ahead that I understand."
            : `${capitalize(onPhrase(spoken, now, tz))}.`}
        </Type>
      ) : calendar ? (
        <View style={{ marginTop: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
            <Type as="word" style={{ flex: 1 }} accessibilityLiveRegion="polite">
              {`${MONTH_NAMES[month.m - 1]}${month.y === today.y ? "" : ` ${month.y}`}`}
            </Type>
            {(["back", "forward"] as const).map((dir) => {
              const off = dir === "back" && month.y === today.y && month.m === today.m;
              return (
                <Pressable
                  key={dir}
                  accessibilityRole="button"
                  accessibilityLabel={dir === "back" ? "Previous month" : "Next month"}
                  disabled={off}
                  onPress={() => setMonth((x) => stepMonth(x, dir === "back" ? -1 : 1))}
                  style={({ pressed }) => ({
                    width: HIT,
                    height: HIT,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: off ? 0.25 : pressed ? 0.4 : 1,
                  })}
                >
                  <Glyph name={dir} size={16} color={p.ink.full} />
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: "row" }} {...unread()}>
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the seven days never move
              <Type key={i} as="note" ink="faint" style={{ flex: 1, textAlign: "center" }}>
                {d}
              </Type>
            ))}
          </View>
          {weeksOf(month.y, month.m, today).map((week, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: weeks of one month never move
            <View key={i} style={{ flexDirection: "row" }}>
              {week.map((d, j) => {
                const chosen = sameDay(d, day);
                return d ? (
                  <Pressable
                    key={d.d}
                    accessibilityRole="button"
                    accessibilityLabel={`${d.d} ${MONTH_NAMES[d.m - 1]}`}
                    accessibilityState={{ selected: chosen, disabled: d.gone }}
                    disabled={d.gone}
                    onPress={() => {
                      haptics.tick();
                      setDay(d);
                      setPicked(timesOf(d, now, tz)[0]?.at ?? null);
                    }}
                    style={{ flex: 1, height: HIT, alignItems: "center", justifyContent: "center" }}
                  >
                    <View
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 19,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: chosen ? p.ink.full : "transparent",
                      }}
                    >
                      <Type
                        as="word"
                        ink={d.gone ? "faint" : "full"}
                        maxFontSizeMultiplier={1.2}
                        style={{
                          fontVariant: ["tabular-nums"],
                          opacity: d.gone ? 0.5 : 1,
                          ...(chosen && { color: p.leaf }),
                          ...(sameDay(d, today) && !chosen && { textDecorationLine: "underline" as const }),
                        }}
                      >
                        {d.d}
                      </Type>
                    </View>
                  </Pressable>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: an empty place has nothing else
                  <View key={`empty${j}`} style={{ flex: 1 }} />
                );
              })}
            </View>
          ))}
          {day ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 20, marginTop: 4 }}>
              {times.map((t) => (
                <Word
                  key={t.label}
                  ink={picked === t.at ? "full" : "faint"}
                  accessibilityState={{ selected: picked === t.at }}
                  onPress={() => {
                    haptics.tick();
                    setPicked(t.at);
                  }}
                >
                  {t.label}
                </Word>
              ))}
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ marginTop: 8 }}>
          {snoozePresets(now, tz)
            .filter((x) => purpose !== "later" || x.id !== "later" || x.at > now)
            .map((x) => (
              <LeafLine
                key={x.id}
                title={x.label}
                detail={capitalize(shortWhen(x.at, now, tz))}
                onPress={() => pick(x.at)}
              />
            ))}
          <LeafLine title="Another day" onPress={() => setCalendar(true)} />
        </View>
      )}
    </LeafBody>
  );
}

/** "Sat 26 Dec, 08:00" */
function shortWhen(at: number, now: number, timeZone: string): string {
  const today = zonedParts(now, timeZone);
  const then = zonedParts(at, timeZone);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(at);
  if (sameDay(today, then)) return time;
  const day = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short" })
    .format(at)
    .replace(",", "");
  return `${day}, ${time}`;
}
