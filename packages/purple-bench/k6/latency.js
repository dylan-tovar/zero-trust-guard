// Run by purple-bench, which validates ORIGIN against its allowlist first.
// Same requests with and without the SDK: only the server configuration changes.
import { check, fail } from 'k6';
import { sha256 } from 'k6/crypto';
import { b64encode } from 'k6/encoding';
import exec from 'k6/execution';
import http from 'k6/http';
import { Trend } from 'k6/metrics';

const ORIGIN = __ENV.ORIGIN;
const RATE = Number(__ENV.RATE || 100);
const route = new Trend('route_ms', true);

const scenario = (extra) => ({ executor: 'constant-arrival-rate', rate: RATE, timeUnit: '1s', preAllocatedVUs: 20, maxVUs: 50, ...extra });

export const options = {
  scenarios: {
    warmup: scenario({ duration: '5s', tags: { phase: 'warmup' } }),
    measure: scenario({ duration: '30s', startTime: '5s', tags: { phase: 'measure' } }),
  },
  summaryTrendStats: ['count', 'med', 'p(95)', 'max'],
  thresholds: { checks: ['rate==1'] },
};

// JWT parts here are ASCII only.
const bytes = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const segment = (value) => b64encode(JSON.stringify(value), 'rawurl');

let session;

async function proof(method, url, token) {
  const claims = { jti: crypto.randomUUID(), htm: method, htu: url, iat: Math.floor(Date.now() / 1000) };
  if (token) claims.ath = sha256(token, 'base64rawurl');
  const input = `${segment({ typ: 'dpop+jwt', alg: 'ES256', jwk: session.jwk })}.${segment(claims)}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, session.key, bytes(input));
  return `${input}.${b64encode(signature, 'rawurl')}`;
}

async function login() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey);
  session = { key: pair.privateKey, jwk: { kty, crv, x, y } };
  const url = `${ORIGIN}/auth/login`;
  const email = `user${String(((exec.vu.idInTest - 1) % 30) + 1).padStart(2, '0')}@demo.test`;
  const response = http.post(url, JSON.stringify({ email, password: 'demo-password-1' }), {
    headers: { 'content-type': 'application/json', DPoP: await proof('POST', url) },
    redirects: 0,
  });
  // A check, not only fail(): an aborted iteration alone would not fail the run.
  if (!check(response, { 'login is 200': (r) => r.status === 200 })) {
    session = undefined;
    fail(`login answered ${response.status}`);
  }
  session.token = response.json('access_token');
}

export default async function () {
  if (!session || !session.token) await login();
  const url = `${ORIGIN}/products`;
  const response = http.get(url, {
    headers: { Authorization: `DPoP ${session.token}`, DPoP: await proof('GET', url, session.token) },
    redirects: 0,
  });
  check(response, { 'status is 200': (r) => r.status === 200 });
  if (exec.scenario.name === 'measure') route.add(response.timings.duration);
}

export function handleSummary(data) {
  return { [__ENV.OUT]: JSON.stringify(data) };
}
