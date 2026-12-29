// `expo-network` of a demo build: on Wi-Fi, or without a connection in the state `offline`.
import { type NetworkState, NetworkStateType } from "expo-network";
import { useSyncExternalStore } from "react";
import { store } from "./start";

export { NetworkStateType };

const ON: NetworkState = { type: NetworkStateType.WIFI, isConnected: true, isInternetReachable: true };
const OFF: NetworkState = { type: NetworkStateType.NONE, isConnected: false, isInternetReachable: false };
const state = () => (store.connected ? ON : OFF);

export const getNetworkStateAsync = async (): Promise<NetworkState> => state();
export const useNetworkState = (): NetworkState => useSyncExternalStore(store.subscribe, state, state);
export function addNetworkStateListener(listener: (event: NetworkState) => void): { remove(): void } {
  let last = state();
  const stop = store.subscribe(() => {
    if (state() === last) return;
    last = state();
    listener(last);
  });
  return { remove: stop };
}
