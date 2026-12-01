import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { users } from '../src/services/api/index.ts';
import { ApiError } from '../src/services/api/http.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { FakeApi } from './support/fake-api.ts';

let api: FakeApi;
async function signedIn(expiredAccess = false) {
  api = new FakeApi();
  api.install();
  const tokens = api.issueTokens();
  if (expiredAccess) api.validAccessTokens.delete(tokens.accessToken);
  await clearSession();
  useSession.setState({ status: 'signedIn', tokens, ownerId: ownerFromToken(tokens.accessToken), expired: false });
  return tokens;
}

beforeEach(async () => { await clearSession(); });

test('the account id comes from the access token subject', async () => {
  await signedIn();
  assert.equal(useSession.getState().ownerId, api.sub);
});

test('concurrent 401 responses share a single refresh and every request succeeds', async () => {
  const before = await signedIn(true);
  const results = await Promise.all(Array.from({ length: 5 }, () => users.me()));
  assert.equal(results.length, 5);
  assert.equal(api.refreshCalls, 1);
  assert.notEqual(useSession.getState().tokens?.refreshToken, before.refreshToken, 'rotated refresh token is stored');
});

test('a network failure while refreshing keeps the user signed in', async () => {
  await signedIn(true);
  api.failNextRefreshWithNetwork = true;
  await assert.rejects(users.me(), (error: unknown) => error instanceof ApiError && error.kind === 'network');
  assert.equal(useSession.getState().status, 'signedIn');
});

test('a rejected refresh token ends the session and flags it as expired', async () => {
  const tokens = await signedIn(true);
  api.refreshTokens.set(tokens.refreshToken, 'redeemed');
  await assert.rejects(users.me(), (error: unknown) => error instanceof ApiError && error.status === 401);
  assert.equal(useSession.getState().status, 'signedOut');
  assert.equal(useSession.getState().expired, true);
});
