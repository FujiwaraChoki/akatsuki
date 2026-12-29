// Where the person is signed in, and which browsers and phones Akatsuki knows.
import { errorMessage } from "@akatsuki/ui";
import { useCallback, useEffect, useState } from "react";
import { useBackend } from "../../../backend/context.tsx";
import type { SessionInfo } from "../../../backend/types.ts";
import { deviceId } from "../../../lib/ids.ts";
import { fullDay, stamp, typeset } from "../../kit/text.ts";
import { Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { attempt, Line, Note, Part, Sure } from "./parts.tsx";

const NAMES: readonly [RegExp, string][] = [
  [/Firefox\//, "Firefox"],
  [/Edg\//, "Edge"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone/, "an iPhone"],
  [/iPad/, "an iPad"],
  [/Android/, "Android"],
  [/Mac OS X/, "a Mac"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];
const find = (list: typeof NAMES, ua: string) => list.find(([re]) => re.test(ua))?.[1];
export function browserName(ua: string | null): string {
  if (!ua) return "An unknown browser";
  const name = find(NAMES, ua);
  const system = find(SYSTEMS, ua);
  return name && system ? `${name} on ${system}` : (name ?? system ?? ua.slice(0, 60));
}

export function Devices() {
  const { auth, useDevices } = useBackend();
  const { m, now, tz } = useMail();
  const devices = useDevices();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const load = useCallback(
    () =>
      auth.listSessions().then(
        (list) => {
          setError(null);
          setSessions(
            [...list].sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt - a.createdAt),
          );
        },
        (e) => setError(errorMessage(e)),
      ),
    [auth],
  );
  useEffect(() => void load(), [load]);
  const mine = deviceId();
  const others = (devices ?? [])
    .filter((d) => d.deviceId !== mine)
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  const away = (sessions ?? []).filter((s) => !s.current);
  return (
    <>
      <Part>
        {error && (
          <p className="pa-set__error" role="alert">
            {error}{" "}
            <Word inline onClick={() => void load()}>
              Try again
            </Word>
          </p>
        )}
        <ul className="pa-set__list" aria-label="Where you are signed in">
          {(sessions ?? []).map((s) => (
            <Line
              key={s.id}
              acts={
                <Word
                  aria-label={`Sign out ${browserName(s.userAgent)}`}
                  onClick={() =>
                    s.current
                      ? setLeaving(true)
                      : void attempt(
                          () => auth.revokeSession(s.token),
                          "It is signed out within 15 minutes.",
                        ).then(load)
                  }
                >
                  Sign out
                </Word>
              }
            >
              {browserName(s.userAgent)}
              <Note>
                {s.current ? "The one you are using, since" : "Since"} {fullDay(s.createdAt, tz)}
              </Note>
            </Line>
          ))}
        </ul>
        {away.length > 1 && (
          <div className="pa-acts pa-set__foot">
            <Word
              full
              onClick={() =>
                void attempt(async () => {
                  for (const s of away) await auth.revokeSession(s.token);
                }, "Every other place is signed out within 15 minutes.").then(load)
              }
            >
              Sign out everywhere else
            </Word>
          </div>
        )}
      </Part>
      {others.length > 0 && (
        <Part title="Told about new mail">
          <ul className="pa-set__list" aria-label="Told about new mail">
            {others.map((d) => (
              <Line
                key={d._id}
                acts={
                  <Word
                    aria-label={`Remove ${d.name}`}
                    onClick={() =>
                      void attempt(
                        () => m.removeDevice({ deviceId: d.deviceId }),
                        `${d.name} is not told about new mail any more. To lock it out, sign it out above.`,
                      )
                    }
                  >
                    Remove
                  </Word>
                }
              >
                {typeset(d.name)}
                <Note>Last used {lower(stamp(d.lastSeenAt, now, tz))}</Note>
              </Line>
            ))}
          </ul>
        </Part>
      )}
      {leaving && <SignOut onClose={() => setLeaving(false)} />}
    </>
  );
}
const lower = (s: string) => (s.startsWith("Yesterday") ? `yesterday${s.slice(9)}` : s);

/** Signing out takes what this device keeps with it. */
export function SignOut({ onClose }: { onClose: () => void }) {
  const { auth } = useBackend();
  return (
    <Sure
      title="Sign out here?"
      button="Sign out"
      onClose={onClose}
      onYes={() => attempt(() => auth.signOut())}
    >
      <p>
        Letters kept on this device, and AI keys you typed in here, are deleted from it. Drafts that were
        saved come back when you sign in.
      </p>
    </Sure>
  );
}
