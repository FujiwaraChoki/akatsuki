// What a sentence on the command line found, for the page that shows it. The address holds only the query, so a
// reload runs it again; the words that were asked come from here.
import { createStore } from "@akatsuki/pilot";

export interface Found {
  query: string;
  /** What the person asked. */
  sentence: string;
  /** How it was understood ("Mail from Mara with a file"). */
  explanation: string | null;
  /** The line was not understood as anything else. */
  guess: boolean;
}
export const found = createStore<Found | null>(null);
