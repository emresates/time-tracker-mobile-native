import { nativeApplicationVersion } from 'expo-application';
import { kvGetJson, kvSetJson } from '@/services/database/db';
import { initialReviewState, normalizeReviewState, shouldAskForReview, type ReviewMoment, type ReviewState } from './policy';

const stateKey = 'reviewPrompt';
let busy = false;

/** Remembers the first day of use (called at startup), so the prompt waits until the app has been used for a while. */
export async function noteAppUse(now = Date.now()) {
  const stored = await kvGetJson<Partial<ReviewState>>(stateKey);
  if (!stored) await kvSetJson(stateKey, initialReviewState(now));
}

/** Shows the system rating sheet if this is a good moment (see `shouldAskForReview`); otherwise does nothing. */
export async function maybeAskForReview(moment: ReviewMoment, now = Date.now()) {
  if (busy) return;
  busy = true;
  try {
    const version = nativeApplicationVersion ?? 'dev';
    const state = normalizeReviewState(await kvGetJson<Partial<ReviewState>>(stateKey), now);
    if (!shouldAskForReview(state, moment, now, version)) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const StoreReview = require('expo-store-review') as typeof import('expo-store-review');
    if (!(await StoreReview.isAvailableAsync())) return;
    await kvSetJson(stateKey, { ...state, lastAskedAt: now, lastAskedVersion: version } satisfies ReviewState);
    await StoreReview.requestReview();
  } catch {
    // A missing native module (older dev build) or a store error: never bother the user about it.
  } finally {
    busy = false;
  }
}
