// A 100 MB project upload on a slow campus link must not hit Node's default
// 300 s total-request timeout (final review, Important 2).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { REQUEST_TIMEOUT_MS, applyServerTimeouts } from '../src/infrastructure/http/serverTimeouts.js';

test('applyServerTimeouts allows 20 minutes per request and keeps headers bounded', () => {
  const server = createServer();
  assert.equal(server.requestTimeout, 300_000, 'node default');
  applyServerTimeouts(server);
  assert.equal(REQUEST_TIMEOUT_MS, 20 * 60_000);
  assert.equal(server.requestTimeout, REQUEST_TIMEOUT_MS);
  assert.ok(server.headersTimeout <= 60_000, 'slow-header (slowloris) bound stays short');
});
