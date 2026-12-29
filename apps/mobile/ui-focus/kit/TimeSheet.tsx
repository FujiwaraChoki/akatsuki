// When? A few likely moments, one tap each, and a field that understands how people say it ("Monday at nine").
import { onPhrase, parseWhen, snoozePresets } from "@akatsuki/pilot";
import { useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import { useMail } from "../../src/state/mail";
import { sendLaterPresets } from "../../src/vm/snooze";
import { exactTime } from "../logic/words";
import { useFocus } from "../theme";
import { fieldStyle, GoButton, Row } from "./Button";
import { Sheet } from "./Sheet";
import { Txt } from "./Txt";

export type TimeUse = "later" | "remind" | "send";

export function TimeSheet({
  use,
  onClose,
  onPick,
  who,
}: {
  use: TimeUse | null;
  onClose: () => void;
  onPick: (at: number, use: TimeUse) => void;
  who: string;
}) {
  // The words stay while the sheet slides out.
  const [last, setLast] = useState<TimeUse>("later");
  if (use && use !== last) setLast(use);
  return (
    <Sheet
      open={use !== null}
      onClose={onClose}
      title={
        last === "send"
          ? "When should it go out?"
          : last === "remind"
            ? `Remind you if ${who} is silent?`
            : "When should it come back?"
      }
    >
      <Times
        use={last}
        onPick={(at) => {
          onClose();
          onPick(at, last);
        }}
      />
    </Sheet>
  );
}

function Times({ use, onPick }: { use: TimeUse; onPick: (at: number) => void }) {
  const { c } = useFocus();
  const { timeZone } = useMail();
  const [text, setText] = useState("");
  const [now] = useState(() => Date.now());
  const presets = useMemo(
    () => (use === "send" ? sendLaterPresets(now, timeZone) : snoozePresets(now, timeZone)),
    [use, now, timeZone],
  );
  const at = text.trim() ? parseWhen(text, now, timeZone) : null;
  return (
    <View>
      {text
        ? null
        : presets.map((p, i) => (
            <Row
              key={p.id}
              testID={`time-${p.id}`}
              title={p.label}
              detail={exactTime(p.at, now, timeZone)
                .replace(/^(Today|Tomorrow), /, "")
                .replace(/([A-Z][a-z]{2})[a-z]+,/, "$1,")}
              onPress={() => onPick(p.at)}
              last={i === presets.length - 1}
            />
          ))}
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 12 }}>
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
            testID="time-field"
            accessibilityLabel="Another time"
            placeholder="Another time, like Monday at nine"
            placeholderTextColor={c.faint}
            selectionColor={c.ink}
            value={text}
            onChangeText={setText}
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => at !== null && onPick(at)}
            style={[fieldStyle(c.ink), { height: 52 }]}
          />
        </View>
        {text.trim() ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 16,
              paddingLeft: 20,
              minHeight: 52,
            }}
          >
            <Txt style={{ flex: 1 }} tone={at === null ? "faint" : "ink"} accessibilityLiveRegion="polite">
              {at === null
                ? "Try a day, a date or a time that is still to come."
                : exactTime(at, now, timeZone)}
            </Txt>
            <GoButton
              label={use === "send" ? "Schedule" : "Set"}
              spoken={
                at === null
                  ? undefined
                  : `${use === "send" ? "Send" : "Bring back"} ${onPhrase(at, now, timeZone)}`
              }
              disabled={at === null}
              onPress={() => at !== null && onPick(at)}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}
