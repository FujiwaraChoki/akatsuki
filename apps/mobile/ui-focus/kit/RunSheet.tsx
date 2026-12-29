// "2 of 5", opened: everyone in the run in order. A tap goes there; the last row is what was set aside.
import { countOf } from "@akatsuki/pilot";
import { ScrollView } from "react-native";
import { useMail } from "../../src/state/mail";
import { byDay } from "../logic/words";
import type { FocusRun } from "../state/run";
import { Row } from "./Button";
import { Sheet } from "./Sheet";

export function RunSheet({
  run,
  now,
  open,
  onClose,
  onJump,
  onRest,
}: {
  run: FocusRun;
  now: number;
  open: boolean;
  onClose: () => void;
  onJump: (threadId: string) => void;
  onRest: () => void;
}) {
  const { timeZone } = useMail();
  const rest = run.fyi.length + run.setAside.reduce((n, g) => n + g.count, 0);
  const title = `${countOf(run.decisions.length, "person needs", "people need")} you`;
  return (
    <Sheet open={open} onClose={onClose} title={title.charAt(0).toUpperCase() + title.slice(1)}>
      <ScrollView style={{ flexGrow: 0 }}>
        {run.decisions.map((d, i) => (
          <Row
            key={d.threadId}
            testID={`jump-${d.threadId}`}
            title={d.person.name}
            detail={(d.deadline && byDay(d.deadline.due, now, timeZone)) || undefined}
            selected={d.threadId === run.current?.threadId}
            onPress={() => onJump(d.threadId)}
            last={!rest && i === run.decisions.length - 1}
          />
        ))}
        {rest ? (
          <Row
            testID="jump-rest"
            title="Everything else"
            tone="soft"
            detail={`${rest} more`}
            onPress={onRest}
            last
          />
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
