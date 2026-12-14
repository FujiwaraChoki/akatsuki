import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiEnv } from "../src/lib/ai.ts";
import { startCapture } from "../src/lib/useDictation.ts";
import {
  type DictationEvent,
  type DictationPhase,
  dictationReducer,
  MAX_RECORDING_MS,
} from "../src/vm/dictation.ts";

const { permission, audioMode, transcribe, remove } = vi.hoisted(() => ({
  permission: vi.fn(async () => ({ granted: true })),
  audioMode: vi.fn(async () => {}),
  transcribe: vi.fn(async (_ai: AiEnv, _uri: string, _signal: AbortSignal) => "  Suggest Friday  "),
  remove: vi.fn(),
}));

vi.mock("expo-audio", () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: permission,
  setAudioModeAsync: audioMode,
}));
vi.mock("../src/lib/dictation", () => ({ transcribeRecording: transcribe }));
vi.mock("../src/lib/recordingFile", () => ({ deleteRecording: remove }));
vi.mock("../src/lib/haptics", () => ({ tick() {}, success() {} }));

function microphone() {
  let phase: DictationPhase = { kind: "ready" };
  const check = vi.fn(async () => "ready");
  const recorder = {
    uri: "file:///voice.m4a",
    prepareToRecordAsync: vi.fn(async () => {}),
    record: vi.fn(),
    stop: vi.fn(async () => {}),
  };
  const onText = vi.fn();
  const onBlocked = vi.fn();
  const start = () =>
    startCapture({
      ai: { check } as unknown as AiEnv,
      recorder,
      dispatch: (event: DictationEvent) => {
        phase = dictationReducer(phase, event);
      },
      onText,
      onBlocked,
    });
  return {
    get phase() {
      return phase;
    },
    start,
    recorder,
    check,
    onText,
    onBlocked,
  };
}

describe("dictation in the composer and AI prompt", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for Stop, transcribes just once and resets for another recording", async () => {
    const mic = microphone();
    const capture = mic.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(mic.phase.kind).toBe("recording");
    expect(transcribe).not.toHaveBeenCalled();
    capture.stop();
    capture.stop();
    await capture.done;
    expect(mic.onText).toHaveBeenCalledWith("Suggest Friday");
    expect(mic.phase.kind).toBe("ready");
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(mic.recorder.uri);
    expect(vi.getTimerCount()).toBe(0);
    const again = mic.start();
    await vi.advanceTimersByTimeAsync(MAX_RECORDING_MS);
    await again.done;
    expect(mic.onText).toHaveBeenCalledTimes(2);
  });

  it("keeps credentials and microphone failures recoverable", async () => {
    const mic = microphone();
    mic.check.mockResolvedValueOnce("no_key");
    await mic.start().done;
    expect(permission).not.toHaveBeenCalled();
    expect(mic.onBlocked).toHaveBeenCalledWith("no_key");
    expect(mic.phase.kind).toBe("ready");
    permission.mockResolvedValueOnce({ granted: false });
    await mic.start().done;
    expect(mic.phase).toMatchObject({ kind: "error", message: expect.stringMatching(/microphone/) });
    expect(mic.recorder.record).not.toHaveBeenCalled();
  });

  it.each(["permission", "recording", "stop", "upload"])(
    "cancels during %s without inserting late text",
    async (step) => {
      const mic = microphone();
      let resume = () => {};
      const wait = new Promise<void>((resolve) => {
        resume = resolve;
      });
      if (step === "permission")
        permission.mockImplementationOnce(async () => {
          await wait;
          return { granted: true };
        });
      if (step === "stop") mic.recorder.stop.mockImplementationOnce(() => wait);
      if (step === "upload")
        transcribe.mockImplementationOnce(async () => {
          await wait;
          return "Ignore";
        });
      const capture = mic.start();
      await vi.advanceTimersByTimeAsync(0);
      if (step === "stop" || step === "upload") {
        capture.stop();
        await vi.advanceTimersByTimeAsync(0);
      }
      capture.cancel();
      resume();
      await capture.done;
      if (step === "permission") expect(mic.recorder.record).not.toHaveBeenCalled();
      else {
        expect(audioMode).toHaveBeenLastCalledWith({ allowsRecording: false });
        expect(remove).toHaveBeenCalledWith(mic.recorder.uri);
      }
      if (step === "upload") expect(transcribe.mock.calls[0]?.[2].aborted).toBe(true);
      else expect(transcribe).not.toHaveBeenCalled();
      expect(mic.onText).not.toHaveBeenCalled();
      expect(mic.phase.kind).toBe("ready");
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("cleans up silent audio and shows an error without replacing typed instructions", async () => {
    const mic = microphone();
    transcribe.mockResolvedValueOnce("   ");
    const capture = mic.start();
    await vi.advanceTimersByTimeAsync(0);
    capture.stop();
    await capture.done;
    expect(mic.onText).not.toHaveBeenCalled();
    expect(mic.phase.kind).toBe("error");
    expect(remove).toHaveBeenCalledWith(mic.recorder.uri);
  });
});
