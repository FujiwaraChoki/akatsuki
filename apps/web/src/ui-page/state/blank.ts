// Whether Write begins with a question ("What do you want to say, and to whom?") or with an empty letter. It belongs
// to this device: the server has no such setting.
import { createStore } from "@akatsuki/pilot";

const KEY = "ak:page-blank";
const read = (): boolean => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
export const startBlank = createStore<boolean>(read());
export function setStartBlank(on: boolean): void {
  startBlank.set(on);
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // It holds until the page is closed.
  }
}
