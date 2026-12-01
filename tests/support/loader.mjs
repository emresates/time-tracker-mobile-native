// Node module resolution hooks for tests: the `@/` alias, extensionless TS imports and native-module stubs.
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolvePath(dirname(fileURLToPath(import.meta.url)), '../..');
const stubs = join(root, 'tests/support/stubs');
const stubbed = {
  'react-native': 'react-native.ts',
  'expo-sqlite': 'expo-sqlite.ts',
  'expo-crypto': 'expo-crypto.ts',
  'expo-secure-store': 'expo-secure-store.ts',
  'expo-constants': 'expo-constants.ts',
  'expo-network': 'expo-network.ts',
  'expo-haptics': 'expo-haptics.ts',
  'expo-device': 'expo-device.ts',
  'expo-file-system': 'expo-file-system.ts',
  'expo-notifications': 'expo-notifications.ts',
  'expo-localization': 'expo-localization.ts',
};

function withExtension(path) {
  for (const candidate of [path, path + '.ts', path + '.tsx', join(path, 'index.ts')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

export async function resolve(specifier, context, next) {
  if (stubbed[specifier]) return { url: pathToFileURL(join(stubs, stubbed[specifier])).href, shortCircuit: true };
  if (specifier.startsWith('@/')) {
    const file = withExtension(join(root, 'src', specifier.slice(2)));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const file = withExtension(resolvePath(dirname(fileURLToPath(context.parentURL)), specifier));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return next(specifier, context);
}
