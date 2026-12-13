// Exercise capture through the real route resolver without opening a microphone or contacting a provider.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_RECORDING_MS, transcribe, useDictation } from "../src/ai/dictation.ts";
import { loadAi } from "../src/ai/module.ts";
import type { AiStatus, UseAi } from "../src/ai/useAi.ts";

class Recorder {
  static isTypeSupported = (type: string) => type === "audio/webm;codecs=opus";
  static last: Recorder;
  state = "inactive";
  mimeType: string | undefined;
  onstop?: () => void;
  ondataavailable?: (e: { data: Blob }) => void;

  constructor(_stream: unknown, options?: MediaRecorderOptions) {
    Recorder.last = this;
    this.mimeType = options?.mimeType;
  }

  start() {
    this.state = "recording";
  }

  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio"]) });
    this.onstop?.();
  }
}

function setup() {
  const stopTrack = vi.fn();
  const stream = { getTracks: () => [{ stop: stopTrack }] };
  const getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", Recorder);

  const onText = vi.fn();
  const transcribe = vi.fn(async (_req: { audio: Blob }, _signal: AbortSignal) => ({ text: "  Say yes  " }));
  const status = vi.fn((): AiStatus => "ready");
  const ai = {
    status,
    managedAi: true,
    settings: {
      consent: { grantedAt: 1 },
      routes: [{ feature: "dictation", enabled: true, profileId: "p" }],
      profiles: [{ profileId: "p", kind: "akatsuki", models: {} }],
    },
    env: { api: { transcribe } },
  } as unknown as UseAi;
  return {
    ...renderHook(() => useDictation(ai, onText)),
    getUserMedia,
    stream,
    status,
    stopTrack,
    onText,
    transcribe,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("dictation sessions", () => {
  it("posts the audio directly to OpenAI for a personal transcription key", async () => {
    const request = vi.fn(async (_url: unknown, _init?: RequestInit) =>
      Response.json({ text: "Reply with a thank you" }),
    );
    vi.stubGlobal("fetch", request);
    const ai = {
      settings: {
        consent: { grantedAt: 1 },
        routes: [{ feature: "dictation", enabled: true, profileId: "personal" }],
        profiles: [{ profileId: "personal", kind: "openai", models: { transcription: "gpt-4o-transcribe" } }],
      },
      keys: { get: () => "fixture-key" },
    } as unknown as UseAi;
    const blob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: "audio/webm" });
    expect(await transcribe(ai, blob)).toBe("Reply with a thank you");
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    const form = init?.body as FormData;
    expect(form.get("model")).toBe("gpt-4o-transcribe");
    expect(form.get("file")).toMatchObject({ name: "audio.webm", size: blob.size });
  });

  it("asks only on tap, records once, releases the mic before upload and supports a second take", async () => {
    const { result, getUserMedia, stopTrack, onText, transcribe } = setup();
    expect(getUserMedia).not.toHaveBeenCalled();
    await act(async () => {
      result.current.toggle();
      result.current.toggle();
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(result.current.state.status).toBe("recording");
    expect(transcribe).not.toHaveBeenCalled();
    act(() => result.current.toggle());
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(result.current.state.status).toBe("transcribing");
    await waitFor(() => expect(onText).toHaveBeenCalledWith("Say yes"));
    expect(transcribe).toHaveBeenCalledWith(
      { audio: expect.objectContaining({ type: "audio/webm;codecs=opus", size: 5 }) },
      expect.objectContaining({ aborted: false }),
    );
    expect(result.current.state.status).toBe("idle");
    await act(() => result.current.start());
    expect(result.current.state.status).toBe("recording");
    act(() => result.current.cancel());
    expect(stopTrack).toHaveBeenCalledTimes(2);
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it("never prompts for microphone access when dictation is disabled", async () => {
    const { result, status, rerender, getUserMedia } = setup();
    status.mockReturnValue("off");
    rerender();
    await act(() => result.current.start());
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(result.current.state).toMatchObject({
      status: "error",
      message: expect.stringMatching(/Settings/),
    });
  });

  it("handles denied permission and releases the stream if the recorder cannot start", async () => {
    const { result, getUserMedia, stopTrack, transcribe } = setup();
    getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    await act(() => result.current.start());
    expect(result.current.state).toMatchObject({
      status: "error",
      message: expect.stringMatching(/Allow microphone/),
    });
    vi.spyOn(Recorder.prototype, "start").mockImplementationOnce(() => {
      throw new Error("mic busy");
    });
    await act(() => result.current.start());
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(result.current.state.status).toBe("error");
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("releases a late permission grant after the composer closes", async () => {
    const { result, unmount, stream, getUserMedia, stopTrack, transcribe } = setup();
    let grant!: (s: typeof stream) => void;
    getUserMedia.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          grant = resolve;
        }),
    );
    act(() => result.current.toggle());
    expect(result.current.state.status).toBe("starting");
    unmount();
    grant(stream);
    await Promise.resolve();
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("ignores a late response after cancel even if a new recording has begun", async () => {
    const { result, transcribe, onText } = setup();
    let respond!: (s: { text: string }) => void;
    transcribe.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          respond = resolve;
        }),
    );
    await act(() => result.current.start());
    act(() => result.current.stop());
    await waitFor(() => expect(transcribe).toHaveBeenCalledOnce());
    act(() => result.current.cancel());
    expect(transcribe.mock.calls[0]?.[1].aborted).toBe(true);
    await act(() => result.current.start());
    await act(async () => respond({ text: "stale prompt" }));
    expect(result.current.state.status).toBe("recording");
    expect(onText).not.toHaveBeenCalled();
  });

  it("discards an interrupted recording or revoked consent without uploading", async () => {
    const { result, status, rerender, stopTrack, transcribe } = setup();
    await act(() => result.current.start());
    act(() => Recorder.last.stop());
    expect(result.current.state.status).toBe("error");
    await act(() => result.current.start());
    status.mockReturnValue("consent");
    rerender();
    expect(result.current.state.status).toBe("idle");
    expect(stopTrack).toHaveBeenCalledTimes(2);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("stops automatically at ten minutes and reports an empty transcript", async () => {
    await loadAi();
    vi.useFakeTimers();
    const { result, stopTrack, transcribe, onText } = setup();
    transcribe.mockResolvedValueOnce({ text: "  " });
    await act(() => result.current.start());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MAX_RECORDING_MS);
    });
    expect(result.current.state).toMatchObject({
      status: "error",
      message: "No speech detected. Try again.",
    });
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(transcribe).toHaveBeenCalledOnce();
    expect(onText).not.toHaveBeenCalled();
  });
});
