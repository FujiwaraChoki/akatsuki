// Dictation (§12.1 `dictation`): record with MediaRecorder (webm/opus where available), then transcribe with
// the user's route: Akatsuki managed through apps/api `POST /v1/ai/transcribe` (OpenAI, D-128),
// BYO OpenAI, or a local Whisper server with an OpenAI-compatible endpoint.
// Recordings stop at 10 minutes (§8 limit).

import { errorMessage } from "@akatsuki/ui";
import { WireError } from "@akatsuki/wire";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadAi } from "./module.ts";
import { STATUS_COPY, type UseAi } from "./useAi.ts";

export const MAX_RECORDING_MS = 10 * 60 * 1000;

export type DictationState =
  | { status: "idle" }
  | { status: "starting" }
  | { status: "recording"; startedAt: number }
  | { status: "transcribing" }
  | { status: "error"; error: unknown; message: string };

function pickMime(): string | undefined {
  const MR = (globalThis as { MediaRecorder?: { isTypeSupported?: (t: string) => boolean } }).MediaRecorder;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"])
    if (MR?.isTypeSupported?.(t)) return t;
  return undefined;
}

export function dictationSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof (globalThis as { MediaRecorder?: unknown }).MediaRecorder !== "undefined"
  );
}

/** Transcribes one recording with the user's dictation route. */
export async function transcribe(ai: UseAi, audio: Blob, signal?: AbortSignal): Promise<string> {
  const mod = await loadAi();
  signal?.throwIfAborted();
  if (!ai.settings.consent.grantedAt)
    throw new WireError({
      code: "consent_required",
      message: "Turn on AI features in Settings first.",
      retryable: false,
    });
  const r = mod.resolveFeature("dictation", ai.settings as never);
  if (r.status === "off")
    throw new WireError({ code: "ai_off", message: "Dictation is turned off.", retryable: false });
  if (r.status === "error")
    throw new WireError({ code: "ai_model_required", message: "Choose a model.", retryable: false });
  if (r.managed) {
    if (!ai.managedAi)
      throw new WireError({ code: "not_entitled", message: "Akatsuki AI is part of Pro.", retryable: false });
    return (await ai.env.api.transcribe({ audio }, signal)).text;
  }
  const bytes = new Uint8Array(await audio.arrayBuffer());
  signal?.throwIfAborted();
  const out = await mod.dictate(
    bytes,
    { settings: ai.settings as never, keyFor: (id) => ai.keys.get(id) },
    { abortSignal: signal },
  );
  return out.text;
}

interface Session {
  controller: AbortController;
  submitted?: boolean;
  recorder?: MediaRecorder;
  stream?: MediaStream;
  timer?: ReturnType<typeof setTimeout>;
}

function releaseMic(session: Session) {
  clearTimeout(session.timer);
  const recorder = session.recorder;
  if (recorder) {
    // Stopping the tracks can itself fire "stop". Never upload discarded audio.
    recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
    if (recorder.state === "recording") recorder.stop();
    session.recorder = undefined;
  }
  for (const track of session.stream?.getTracks() ?? []) track.stop();
  session.stream = undefined;
}

function micError(error: unknown) {
  switch ((error as { name?: string })?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Allow microphone access in your browser to dictate.";
    case "NotFoundError":
      return "Connect a microphone to dictate.";
    default:
      return "Couldn’t record audio. Check your microphone and try again.";
  }
}

/** One session spans permission, capture and transcription. Only Stop submits audio.
 * Closing the prompt or unmounting also invalidates in-flight permission and network callbacks. */
export function useDictation(ai: UseAi, onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>({ status: "idle" });
  const current = useRef<Session | null>(null);
  const cbRef = useRef(onText);
  cbRef.current = onText;
  const status = ai.status("dictation");

  const cleanup = useCallback(() => {
    const session = current.current;
    current.current = null;
    if (!session) return;
    session.controller.abort();
    releaseMic(session);
  }, []);
  const cancel = useCallback(() => {
    cleanup();
    setState({ status: "idle" });
  }, [cleanup]);
  useEffect(() => cleanup, [cleanup]);
  useEffect(() => {
    if (status !== "ready" && current.current) cancel();
  }, [status, cancel]);

  const stop = useCallback(() => {
    const session = current.current;
    if (session?.recorder?.state !== "recording" || session.submitted) return;
    session.submitted = true;
    setState({ status: "transcribing" });
    session.recorder.stop();
  }, []);

  const start = useCallback(async () => {
    if (current.current) return;
    if (status !== "ready") {
      const message =
        status === "loading" ? "Dictation is loading. Try again in a moment." : STATUS_COPY[status];
      setState({ status: "error", error: status, message });
      return;
    }

    const session: Session = { controller: new AbortController() };
    const { signal } = session.controller;
    current.current = session;
    setState({ status: "starting" });
    const fail = (error: unknown, message: string) => {
      if (signal.aborted) return;
      cleanup();
      setState({ status: "error", error, message });
    };
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) return releaseMic(session);
      const mimeType = pickMime();
      const recorder = new MediaRecorder(session.stream, mimeType ? { mimeType } : undefined);
      session.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = (e) => fail(e, micError(e));
      recorder.onstop = async () => {
        releaseMic(session);
        if (signal.aborted) return;
        if (!session.submitted) return fail(null, "Recording was interrupted. Try again.");
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
        if (!blob.size) return fail(null, "Nothing was recorded. Try again.");
        try {
          const text = (await transcribe(ai, blob, signal)).trim();
          if (signal.aborted) return;
          if (!text) return fail(null, "No speech detected. Try again.");
          current.current = null;
          setState({ status: "idle" });
          cbRef.current(text);
        } catch (error) {
          fail(error, errorMessage(error));
        }
      };
      recorder.start(1000);
      session.timer = setTimeout(stop, MAX_RECORDING_MS);
      setState({ status: "recording", startedAt: Date.now() });
    } catch (error) {
      fail(error, micError(error));
    }
  }, [ai, status, cleanup, stop]);

  const toggle = useCallback(() => {
    if (current.current) stop();
    else void start();
  }, [start, stop]);

  return { state, start, stop, toggle, cancel };
}
