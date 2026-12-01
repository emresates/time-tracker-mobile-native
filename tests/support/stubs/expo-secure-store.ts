export const store = new Map<string, string>();
export async function getItemAsync(key: string) { return store.get(key) ?? null; }
export async function setItemAsync(key: string, value: string) { store.set(key, value); }
export async function deleteItemAsync(key: string) { store.delete(key); }
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 5;
export type SecureStoreOptions = { keychainAccessible?: number };
