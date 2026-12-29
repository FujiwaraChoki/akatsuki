// One line that offers to turn Akatsuki on, and the page that says what that means before anyone agrees.
import { useState } from "react";
import { STATUS_COPY } from "../../ai/useAi.ts";
import { navigate } from "../../app/router.tsx";
import { Sheet } from "../kit/Sheet.tsx";
import { Button, Word } from "../kit/Word.tsx";
import { turnOn } from "../state/consent.ts";
import { useMail } from "../state/mail.tsx";

export function Offer({ what }: { what: string }) {
  const { ai, m } = useMail();
  const status = ai.status("write");
  const chosen = ai.settings.profiles[0];
  const [asking, setAsking] = useState(false);
  if (status === "ready" || status === "loading") return null;
  if (status === "unreachable") return <>{STATUS_COPY.unreachable}</>;
  if (status !== "consent" && status !== "off")
    return (
      <>
        {STATUS_COPY[status]}{" "}
        <Word inline onClick={() => navigate("/settings/ai")}>
          Settings
        </Word>
      </>
    );
  return (
    <>
      {what}{" "}
      <Word inline onClick={() => setAsking(true)}>
        Turn it on
      </Word>
      {asking && (
        <Sheet
          title="Let Akatsuki read ahead?"
          onClose={() => setAsking(false)}
          foot={
            <>
              <Button
                data-autofocus
                onClick={() => {
                  setAsking(false);
                  void turnOn(ai, m);
                }}
              >
                Turn it on
              </Button>
              <Word onClick={() => setAsking(false)}>Not now</Word>
            </>
          }
        >
          <ConsentWords provider={chosen && chosen.kind !== "akatsuki" ? chosen.label : null} />
        </Sheet>
      )}
    </>
  );
}

/** What turning Akatsuki on means. The same words wherever it is asked. */
export function ConsentWords({ provider }: { provider: string | null }) {
  return (
    <div className="pa-words">
      <p>
        Akatsuki sorts new mail by its sender, subject and preview, reads the mail people send you, writes
        your page from it, and has an answer ready when you open a conversation.
      </p>
      <p>
        {provider
          ? `For that, the text of those conversations goes to ${provider}, which you set up in Settings.`
          : "For that, the text of those conversations goes to Akatsuki AI, which does not store it and never uses it for training. What you dictate goes to OpenAI, which may keep the sound for up to 30 days."}
      </p>
      <p>
        From the letters you send it learns how you write and who you write to. That is encrypted on your
        devices, so our servers cannot read it, and you can change or erase it in Settings.
      </p>
      <p>
        Nothing is ever sent, archived or deleted unless you press for it. You can turn this off at any time.
      </p>
    </div>
  );
}
