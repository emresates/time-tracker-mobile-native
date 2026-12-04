import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialReviewState, normalizeReviewState, shouldAskForReview } from '../src/features/review/policy.ts';

const DAY = 86_400_000;
const start = Date.parse('2026-12-01T10:00:00Z');
const met = { goalMet: true, streak: 1 };

test('review prompt: only at a good moment, after a few days of use', () => {
  const state = initialReviewState(start);
  assert.equal(shouldAskForReview(state, met, start + 2 * DAY, '1.0.0'), false, 'too early');
  assert.equal(shouldAskForReview(state, { goalMet: false, streak: 2 }, start + 10 * DAY, '1.0.0'), false, 'no happy moment');
  assert.equal(shouldAskForReview(state, { goalMet: false, streak: 3 }, start + 10 * DAY, '1.0.0'), true, 'streak of 3');
  assert.equal(shouldAskForReview(state, met, start + 4 * DAY, '1.0.0'), true, 'goal reached');
});

test('review prompt: once per version, months apart', () => {
  const asked = { ...initialReviewState(start), lastAskedAt: start + 5 * DAY, lastAskedVersion: '1.0.0' };
  assert.equal(shouldAskForReview(asked, met, start + 300 * DAY, '1.0.0'), false, 'same version');
  assert.equal(shouldAskForReview(asked, met, start + 30 * DAY, '1.1.0'), false, 'too soon after the last one');
  assert.equal(shouldAskForReview(asked, met, start + 130 * DAY, '1.1.0'), true);
});

test('review prompt: stored state is normalized', () => {
  assert.deepEqual(normalizeReviewState(null, start), initialReviewState(start));
  assert.deepEqual(normalizeReviewState({ firstSeenAt: start + DAY, lastAskedAt: Number.NaN, lastAskedVersion: 3 as unknown as string }, start),
    { firstSeenAt: start, lastAskedAt: null, lastAskedVersion: null }, 'future first use is clamped, junk dropped');
});
