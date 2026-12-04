import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareVersions, releaseFor, releaseToShow, type Release } from '../src/features/whatsNew/releases.ts';

const releases: Release[] = [
  { version: '1.2.0', items: [{ id: 'c', icon: 'sparkles' }] },
  { version: '1.1.0', items: [{ id: 'b', icon: 'sparkles' }] },
  { version: '1.0.0', items: [{ id: 'a', icon: 'sparkles' }] },
];

test('versions compare numerically', () => {
  assert.equal(compareVersions('1.10.0', '1.9.2'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('0.2.0', '1.0.0'), -1);
});

test("what's new: shown once after an update, never on a fresh install", () => {
  assert.equal(releaseToShow(null, '1.1.0', releases), null, 'fresh install');
  assert.equal(releaseToShow('1.1.0', '1.1.0', releases), null, 'already seen');
  assert.equal(releaseToShow('1.2.0', '1.1.0', releases), null, 'downgrade');
  assert.equal(releaseToShow('1.0.0', '1.1.0', releases)?.version, '1.1.0');
  assert.equal(releaseToShow('1.0.0', '1.2.3', releases)?.version, '1.2.0', 'skipped versions: the newest notes');
  assert.equal(releaseToShow('1.2.0', '1.2.5', releases), null, 'a patch without notes');
});

test("what's new from About: the notes of this version or the newest before it", () => {
  assert.equal(releaseFor('1.1.4', releases)?.version, '1.1.0');
  assert.equal(releaseFor('0.9.0', releases)?.version, '1.0.0', 'older than every release: the first notes');
});
