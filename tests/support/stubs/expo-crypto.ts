import { randomBytes } from 'node:crypto';
export { randomUUID } from 'node:crypto';
export const getRandomBytes = (count: number) => new Uint8Array(randomBytes(count));
