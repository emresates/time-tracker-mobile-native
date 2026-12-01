import { register } from 'node:module';

globalThis.__DEV__ = true;
process.env.EXPO_PUBLIC_API_URL ??= 'http://api.test';
register('./loader.mjs', import.meta.url);
