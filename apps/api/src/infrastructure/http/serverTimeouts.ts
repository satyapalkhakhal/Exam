// infrastructure/http/serverTimeouts.ts
// Why: nginx streams project uploads straight through (proxy_request_buffering
// off), so the API receives a 100 MB zip at the candidate's own speed. Node's
// default 300 s requestTimeout would cut anything slower than ~2.8 Mbps; allow
// 20 minutes for the whole request while headers must still arrive quickly.

import type { Server } from 'node:http';

export const REQUEST_TIMEOUT_MS = 20 * 60_000;
const HEADERS_TIMEOUT_MS = 60_000;

export function applyServerTimeouts(server: Server): void {
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
}
