// `src/lib/secure.ts` of a demo build: in memory, so that every launch starts the same and a simulator without a
// keychain works.
export { resetSecureFailure, secureDelete, secureGet, secureSet, secureSync } from "../lib/secure.web";

export const SECURE_STORE_NAME = "this device's secure storage";
export const useSecureFailure = (): null => null;
