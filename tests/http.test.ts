import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiBaseUrl } from '../src/services/api/http.ts';

test('normalizes a deployed base and preserves the versioned prefix', () => {
  assert.equal(apiBaseUrl('https://api.example.com/'), 'https://api.example.com/api/v1');
  assert.equal(apiBaseUrl('https://api.example.com/gateway/api/v1/'), 'https://api.example.com/gateway/api/v1');
});

test('requires a server URL and restricts plain HTTP to development', () => {
  assert.throws(() => apiBaseUrl('https://github.com/emresates/time-tracker-backend'));
  assert.throws(() => apiBaseUrl('http://localhost:8080'));
  assert.throws(() => apiBaseUrl('https://user:pass@example.com'));
  assert.equal(apiBaseUrl('http://10.0.2.2:8080', true), 'http://10.0.2.2:8080/api/v1');
});
