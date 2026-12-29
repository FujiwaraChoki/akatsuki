// "Say what to change": one line that rewrites the sheet, typed or spoken.
import { type KeyboardEvent, type Ref, useImperativeHandle, useRef, useState } from "react";
import { dictationSupported, useDictation } from "../../ai/dictation.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { IconAction, TextAction } from "../kit/controls.tsx";
import { Key } from "../kit/keys.tsx";

export interface SayHandle {
  focus: () => void;
  dictate: () => void;
}

export function Say({
  ref,
  placeholder,
  label,
  running,
  onSay,
  onStop,
  onLeave,
}: {
  ref?: Ref<SayHandle>;
  placeholder: string;
  label: string;
  /** What is happening, while an instruction is carried out. */
  running: string | null;
  onSay: (instruction: string) => void;
  onStop: () => void;
  onLeave: () => void;
}) {
  const { ai } = useMailbox();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const say = (what: string) => {
    if (!what.trim()) return;
    setText("");
    onSay(what.trim());
  };
  // What was spoken is the instruction: no second press.
  const mic = useDictation(ai, (spoken) => say(text.trim() ? `${text.trim()} ${spoken}` : spoken));
  const status = mic.state.status;
  const listening = status === "recording" || status === "starting";
  const canSpeak = dictationSupported() && ai.status("dictation") === "ready";
  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus({ preventScroll: true }),
    dictate: () => canSpeak && mic.toggle(),
  }));
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      say(text);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (running) onStop();
      else if (listening) mic.cancel();
      else if (text) setText("");
      else onLeave();
    }
  };
  const busy = listening
    ? "Listening. Press the microphone when you are done."
    : status === "transcribing"
      ? "Writing down what you said"
      : null;
  return (
    <div className="fo-say" data-busy={running !== null || busy !== null || undefined}>
      <input
        ref={input}
        className="fo-field"
        type="text"
        aria-label={label}
        placeholder={busy ?? running ?? placeholder}
        value={text}
        readOnly={busy !== null}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        enterKeyHint="send"
      />
      {running !== null ? (
        <TextAction small ink onClick={onStop}>
          Stop
        </TextAction>
      ) : text ? (
        <IconAction icon="up" label="Change the text" onClick={() => say(text)} />
      ) : (
        <>
          {!busy && <Key id="compose.aiWrite" />}
          {canSpeak && (
            <IconAction
              icon={listening ? "stop" : "mic"}
              label={listening ? "Stop listening" : "Say it aloud"}
              pressed={listening}
              disabled={status === "transcribing"}
              onClick={mic.toggle}
            />
          )}
        </>
      )}
      <span className="fo-sr" role="status">
        {busy ?? (status === "error" ? mic.state.status === "error" && mic.state.message : "")}
      </span>
      {mic.state.status === "error" && (
        <p className="fo-say__error fo-small" aria-hidden="true">
          {mic.state.message}
        </p>
      )}
    </div>
  );
}
