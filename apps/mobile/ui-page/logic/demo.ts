// Demo builds only: states that no path reaches, for screenshots (README.md, "Photographing a state"). In a real build
// these are always empty: a link must never be able to run a command.
import { useLocalSearchParams } from "expo-router";

export interface Staged {
  /** Today: opens this conversation as a tap on its sentence does; the other parameters go to it. */
  open?: string;
  /** `1`: the letter is sent, as soon as it is written. */
  send?: string;
  /** Types this on the command line and runs it. */
  line?: string;
  /** Opens a leaf: later, more, label, people, person, consent. */
  leaf?: string;
  /** `mine`: "Write it myself". */
  write?: string;
  /** `1`: the reply is being edited. `line`: the command line has the keyboard. */
  focus?: string;
  /** The index: how many entries are chosen. */
  choose?: string;
  /** Points to scroll to. */
  scroll?: string;
  /** `1`: the pictures of the letter are fetched, as after "Show them". */
  images?: string;
  /** Sign in: `code`, `link`. Welcome: `ai`, `ready`. Connecting: `server`. */
  step?: string;
  /** `all`: the whole letter and the earlier ones. */
  read?: string;
}
const NONE: Staged = {};

/** Of this route only: the page under a letter must not run the line that was meant for the letter. */
export function useStaged(): Staged {
  const params = useLocalSearchParams<Staged & Record<string, string>>();
  return process.env.EXPO_PUBLIC_DEMO === "1" ? params : NONE;
}

/** Who is signing in on a photograph of a later step. Folded away in a real build. */
export const STAGED_EMAIL = process.env.EXPO_PUBLIC_DEMO === "1" ? "sami@northlight.example.com" : "";
