// What of the morning is on screen: the run, or the rest of it, and which note is being read there.
import { createStore } from "@akatsuki/pilot";

export const view = createStore<{ rest: boolean; reading: string | null }>({ rest: false, reading: null });
