// The part of `expo-audio` that dictation uses, without a microphone: permission is given, and the recording is a
// name. What was "said" comes from the showcase (src/showcase/ai.ts in packages/demo, DICTATED).
import type { AudioRecorder, RecorderState, RecordingOptions } from "expo-audio";
import { useEffect, useMemo, useState } from "react";

export const RecordingPresets = { HIGH_QUALITY: {}, LOW_QUALITY: {} } as unknown as Record<
  string,
  RecordingOptions
>;

const GRANTED = { granted: true, status: "granted", canAskAgain: true, expires: "never" } as const;
export const requestRecordingPermissionsAsync = async () => GRANTED;
export const getRecordingPermissionsAsync = async () => GRANTED;
export const setAudioModeAsync = async () => {};

class DemoRecorder {
  uri: string | null = null;
  isRecording = false;
  startedAt = 0;
  async prepareToRecordAsync() {
    this.uri = "file:///demo/recording.m4a";
  }
  record() {
    this.isRecording = true;
    this.startedAt = Date.now();
  }
  async stop() {
    this.isRecording = false;
  }
  getStatus(): RecorderState {
    const ms = this.isRecording ? Date.now() - this.startedAt : 0;
    return {
      canRecord: true,
      isRecording: this.isRecording,
      durationMillis: ms,
      mediaServicesDidReset: false,
      // Someone talking: words, and a breath between them.
      metering: this.isRecording ? -34 + 16 * Math.sin(ms / 130) * Math.abs(Math.sin(ms / 900)) : -160,
      url: this.uri,
      fileSize: 0,
    };
  }
}

export function useAudioRecorder(_options?: RecordingOptions): AudioRecorder {
  return useMemo(() => new DemoRecorder() as unknown as AudioRecorder, []);
}

export function useAudioRecorderState(recorder: AudioRecorder, interval = 500): RecorderState {
  const [state, setState] = useState(() => recorder.getStatus());
  useEffect(() => {
    const id = setInterval(() => setState(recorder.getStatus()), interval);
    return () => clearInterval(id);
  }, [recorder, interval]);
  return state;
}
