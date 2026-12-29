// `src/lib/recordingFile.ts` of a demo build: there is no file (audio.ts).
export const readRecording = async (_uri: string): Promise<Uint8Array> => new Uint8Array(256);
export const deleteRecording = (_uri: string | null | undefined): void => {};
