// Shared by body dictation and Write with AI. The caller decides where to put the transcript.
import {
  type AudioRecorder,
  type RecordingOptions,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { type DictationEvent, dictationReducer, elapsedLabel, MAX_RECORDING_MS } from "../vm/dictation";
import type { AiEnv, AiStatus } from "./ai";
import { transcribeRecording } from "./dictation";
import { errorText } from "./errors";
import * as haptics from "./haptics";
import { deleteRecording } from "./recordingFile";

// Mono AAC at 64 kbit/s keeps ten minutes of speech under 5 MB.
const OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64_000,
  web: { mimeType: "audio/webm", bitsPerSecond: 64_000 },
};

/** Each tap owns a single recording, timer and abort signal. Cancel works while
 * waiting for permission, recording, stopping, or awaiting the transcript. */
export function startCapture({
  ai,
  recorder,
  dispatch,
  onText,
  onBlocked,
}: {
  ai: AiEnv;
  recorder: Pick<AudioRecorder, "prepareToRecordAsync" | "record" | "stop" | "uri">;
  dispatch: (event: DictationEvent) => void;
  onText: (text: string) => void;
  onBlocked: (status: AiStatus) => void;
}) {
  const controller = new AbortController();
  const { signal } = controller;
  let stop: (() => void) | undefined;
  async function capture() {
    dispatch({ type: "start" });
    let uri: string | null = null;
    try {
      // Load BYO credentials only on a mic tap. A permission prompt can outlive its sheet.
      const checked = await ai.check("dictation");
      if (signal.aborted) return;
      if (checked !== "ready") {
        onBlocked(checked);
        controller.abort();
        return;
      }
      const permission = await requestRecordingPermissionsAsync();
      if (signal.aborted) return;
      if (!permission.granted) {
        throw new Error("Allow microphone access in Settings to dictate.");
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      try {
        if (signal.aborted) return;
        await recorder.prepareToRecordAsync();
        uri = recorder.uri;
        try {
          if (signal.aborted) return;
          recorder.record();
          haptics.tick();
          dispatch({ type: "recording", at: Date.now() });
          // Stop, timeout, and dismissal share one path, so only one upload can run.
          await new Promise<void>((resolve) => {
            const finish = () => {
              stop = undefined;
              clearTimeout(timer);
              resolve();
            };
            const timer = setTimeout(finish, MAX_RECORDING_MS);
            stop = finish;
          });
          if (!signal.aborted) dispatch({ type: "stop" });
        } finally {
          await recorder.stop();
          // Native recorders have a URL at prepare time. Web gets one only after stop.
          uri = recorder.uri;
        }
      } finally {
        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
      if (signal.aborted) return;
      if (!uri) throw new Error("Nothing was recorded.");
      const text = (await transcribeRecording(ai, uri, signal)).trim();
      if (signal.aborted) return;
      if (!text) throw new Error("No speech detected. Try again.");
      dispatch({ type: "text" });
      dispatch({ type: "open" });
      haptics.success();
      onText(text);
    } catch (e) {
      if (!signal.aborted)
        dispatch({ type: "fail", message: e instanceof Error && e.message ? e.message : errorText(e) });
    } finally {
      deleteRecording(uri);
      if (signal.aborted) {
        dispatch({ type: "close" });
        dispatch({ type: "open" });
      }
    }
  }

  return {
    done: capture(),
    stop: () => stop?.(),
    cancel: () => {
      controller.abort();
      stop?.();
    },
  };
}

export function useDictation({ ai, onText }: { ai: AiEnv; onText: (text: string) => void }) {
  const recorder = useAudioRecorder(OPTIONS);
  const [phase, dispatch] = useReducer(dictationReducer, { kind: "ready" });
  const [blocked, setBlocked] = useState<{ check: AiEnv["check"]; status: AiStatus } | null>(null);
  const status = blocked?.check === ai.check ? blocked.status : ai.quickStatus("dictation");
  const [now, setNow] = useState(0);
  const current = useRef<ReturnType<typeof startCapture> | null>(null);
  const insert = useRef(onText);
  useLayoutEffect(() => {
    insert.current = onText;
  }, [onText]);

  useEffect(() => {
    if (phase.kind !== "recording") return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [phase.kind]);

  const stop = useCallback(async () => {
    const run = current.current;
    run?.stop();
    await run?.done;
  }, []);

  const cancel = useCallback(async () => {
    const run = current.current;
    run?.cancel();
    await run?.done;
  }, []);

  useLayoutEffect(() => () => void cancel(), [cancel]);

  const start = async () => {
    if (current.current || status !== "ready") return;
    current.current = startCapture({
      ai,
      recorder,
      dispatch,
      onBlocked: (status) => setBlocked({ check: ai.check, status }),
      onText: (text) => insert.current(text),
    });
    await current.current.done;
    current.current = null;
  };

  return {
    phase,
    status,
    start,
    stop,
    cancel,
    elapsed: elapsedLabel(phase.kind === "recording" ? now - phase.startedAt : 0),
  };
}
