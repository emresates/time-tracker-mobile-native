import { requireOptionalNativeModule, type EventSubscription } from 'expo';

type TimelanceShortcutsModule = {
  takeCommands(): string;
  publish(json: string): void;
  addListener(event: 'onCommand', listener: () => void): EventSubscription;
};

/** Null where the native module is missing (Android, Expo Go, a build made before it was added). */
export const TimelanceShortcuts = requireOptionalNativeModule<TimelanceShortcutsModule>('TimelanceShortcuts');
