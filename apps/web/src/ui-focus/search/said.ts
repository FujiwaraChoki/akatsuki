// The sentences behind the searches of this session, so that the field shows what you wrote and not what it became.
import { createStore } from "@akatsuki/pilot";

export interface Said {
  sentence: string;
  /** Why the search is not what the sentence asked for. */
  note?: string;
}
export const said = createStore<ReadonlyMap<string, Said>>(new Map());
export const remember = (query: string, s: Said) => said.set((m) => new Map(m).set(query, s));
