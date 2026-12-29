import { useStore } from "@akatsuki/pilot/react";
import { useState } from "react";
import type { Prefs } from "../../../backend/types.ts";
import { type AppearancePatch, setAppearance } from "../../../lib/theme.ts";
import { Choice } from "../../kit/Inline.tsx";
import { Word } from "../../kit/Word.tsx";
import { setStartBlank, startBlank } from "../../state/blank.ts";
import { useMail } from "../../state/mail.tsx";
import { attempt, P, Sure } from "./parts.tsx";

export function General() {
  const { me, m } = useMail();
  const { prefs } = me.profile;
  const blank = useStore(startBlank);
  const [asking, setAsking] = useState(false);
  const set = (patch: Partial<Prefs>) => void attempt(() => m.updatePrefs({ patch }));
  const receipts = prefs.readReceipts;
  return (
    <>
      <P>
        The page is{" "}
        <Choice
          label="Light or dark"
          value={prefs.theme}
          options={[
            { value: "system", label: "light or dark with your system" },
            { value: "light", label: "always light" },
            { value: "dark", label: "always dark" },
          ]}
          // It changes at once, before the server has heard of it.
          onChange={(theme) =>
            void attempt(() =>
              setAppearance({ theme } as AppearancePatch, (patch) => m.updatePrefs({ patch })),
            )
          }
        />
        .
      </P>
      <P>
        A new letter starts with{" "}
        <Choice
          label="A new letter starts with"
          value={blank}
          options={[
            { value: false, label: "a question", hint: "Akatsuki writes" },
            { value: true, label: "an empty page", hint: "You write" },
          ]}
          onChange={setStartBlank}
        />
        . When you send, it waits{" "}
        <Choice
          label="Time to take a letter back"
          value={prefs.undoSendSeconds}
          options={[
            { value: 0, label: "not at all" },
            { value: 5, label: "5 seconds" },
            { value: 10, label: "10 seconds" },
            { value: 20, label: "20 seconds" },
            { value: 30, label: "30 seconds" },
          ]}
          onChange={(undoSendSeconds) => set({ undoSendSeconds })}
        />{" "}
        so that you can take it back.
      </P>
      <P>
        Pictures from the web{" "}
        <Choice
          label="Pictures from the web"
          value={prefs.remoteImages}
          options={[
            { value: "block", label: "wait until you ask for them", hint: "Senders learn nothing" },
            { value: "proxy", label: "are always shown", hint: "Through Akatsuki" },
          ]}
          onChange={(remoteImages) => set({ remoteImages })}
        />
        . Letters you have opened{" "}
        <Choice
          label="Letters you have opened"
          value={prefs.cacheBodiesOnDevice}
          options={[
            { value: true, label: "stay on this device", hint: "Up to 250 MB" },
            { value: false, label: "are fetched again each time" },
          ]}
          onChange={(cacheBodiesOnDevice) => set({ cacheBodiesOnDevice })}
        />
        .
      </P>
      <P>
        You{" "}
        <Choice
          label="Read receipts"
          value={receipts.enabled}
          options={[
            { value: false, label: "are not told" },
            { value: true, label: "can ask to be told" },
          ]}
          onChange={(on) => (on ? setAsking(true) : set({ readReceipts: { ...receipts, enabled: false } }))}
        />{" "}
        when a letter of yours is opened. Your phone shows{" "}
        <Choice
          label="What your phone shows"
          value={prefs.notifications}
          options={[
            { value: "full", label: "who wrote and what about", hint: "Apple or Google sees it too" },
            { value: "private", label: "how many letters came" },
            { value: "off", label: "nothing" },
          ]}
          onChange={(notifications) => set({ notifications })}
        />
        .
      </P>
      <P>
        Keys work{" "}
        <Choice
          label="Keys"
          value={prefs.keymap}
          options={[
            { value: "superhuman", label: "as in Superhuman" },
            { value: "gmail", label: "as in Gmail" },
          ]}
          onChange={(keymap) => set({ keymap })}
        />
        .{" "}
        <Word inline onClick={() => document.dispatchEvent(new CustomEvent("pa:help"))}>
          Show them
        </Word>
        .
      </P>
      {asking && (
        <Sure
          title="Ask to be told when a letter is opened?"
          button="I understand, turn it on"
          onClose={() => setAsking(false)}
          onYes={() => {
            set({ readReceipts: { enabled: true, warningAcknowledgedAt: Date.now() } });
            setAsking(false);
          }}
        >
          <p>
            Akatsuki adds a tiny picture to the letters you choose. Many mail apps block it, and Apple loads
            every picture in advance, so a letter can look opened when nobody read it, or never look opened at
            all.
          </p>
          <p>The people you write to are not told. Take it as a hint, never as proof.</p>
        </Sure>
      )}
    </>
  );
}
