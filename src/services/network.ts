import * as Network from 'expo-network';
import { create } from 'zustand';

type NetworkState = {
  /** null until the first reading arrives. */
  online: boolean | null;
  /** Last time the API itself could not be reached although the device reported connectivity. */
  serverUnreachableAt: number | null;
};

export const useNetwork = create<NetworkState>(() => ({ online: null, serverUnreachableAt: null }));

const reconnectListeners = new Set<() => void>();
export function onReconnect(listener: () => void) {
  reconnectListeners.add(listener);
  return () => { reconnectListeners.delete(listener); };
}

function apply(state: Network.NetworkState) {
  const online = !!state.isConnected && state.isInternetReachable !== false;
  const previous = useNetwork.getState().online;
  useNetwork.setState({ online });
  if (online && previous === false) reconnectListeners.forEach(listener => listener());
}

let started = false;
export function startNetworkMonitoring() {
  if (started) return;
  started = true;
  void Network.getNetworkStateAsync().then(apply).catch(() => useNetwork.setState({ online: true }));
  Network.addNetworkStateListener(apply);
}

export const markServerUnreachable = () => useNetwork.setState({ serverUnreachableAt: Date.now() });
export const markServerReachable = () => {
  if (useNetwork.getState().serverUnreachableAt !== null) useNetwork.setState({ serverUnreachableAt: null });
};
