// The person's settings: an answer shows at once and goes back when it could not be saved.
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { useCallback, useRef, useState } from "react";
import { errorText } from "../../src/lib/errors";
import { type Prefs, useMail } from "../../src/state/mail";
import { complain, say } from "./actions";

/** Waits for a change; says what was done, or why it was not. */
export async function tell(work: Promise<unknown>, done?: string): Promise<boolean> {
  try {
    await work;
    if (done) say(done);
    return true;
  } catch (e) {
    complain("settings", `That was not saved. ${errorText(e)}`);
    return false;
  }
}

export function usePrefs() {
  const mail = useMail();
  const update = useMutation(api.me.updatePrefs);
  const [ahead, setAhead] = useState<Partial<Prefs>>({});
  const turn = useRef(0);
  const set = useCallback(
    async (patch: Partial<Prefs>) => {
      const mine = ++turn.current;
      setAhead((a) => ({ ...a, ...patch }));
      const ok = await tell(update({ patch }));
      // The newest answer decides: an older one that arrives late must not make the row jump back.
      if (turn.current === mine) setAhead({});
      return ok;
    },
    [update],
  );
  return { prefs: mail.prefs ? { ...mail.prefs, ...ahead } : undefined, set };
}
