import { requireOptionalNativeModule, type EventSubscription } from 'expo';

type TimelanceShortcutsModule = {
  takeCommands(): string;
  publish(json: string): void;
  /** Sign-out: removes the published state and any queued commands from the App Group. */
  clear(): void;
  addListener(event: 'onCommand', listener: () => void): EventSubscription;
};

/** Null where the native module is missing (Android, Expo Go, a build made before it was added). */
export const TimelanceShortcuts = requireOptionalNativeModule<TimelanceShortcutsModule>('TimelanceShortcuts');
