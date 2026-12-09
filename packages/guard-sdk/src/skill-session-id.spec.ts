import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sessionIdFromHs256 } from '../../../skills/zero-trust-guard-setup/assets/session-id';

const SECRET = 's'.repeat(32);
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (claims: object, secret = SECRET, header: object = { alg: 'HS256', typ: 'JWT' }) => {
  const body = `${part(header)}.${part(claims)}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
};
const future = Math.floor(Date.now() / 1000) + 60;
const call = (authorization?: string) => sessionIdFromHs256(SECRET)({ headers: { authorization } });

describe('skill template: session id from an HS256 token', () => {
  it('uses sid, or a stable hash of sub that the engine accepts', () => {
    expect(call(`Bearer ${sign({ sid: 'abc-1', sub: 'u1', exp: future })}`)).toBe('abc-1');
    const fromSub = call(`Bearer ${sign({ sub: 'user@example.com', exp: future })}`);
    expect(fromSub).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(call(`DPoP ${sign({ sub: 'user@example.com', exp: future })}`)).toBe(fromSub);
  });

  it('gives no session to a token the client could have forged', () => {
    const claims = { sid: 'victim', exp: future };
    expect(call(`Bearer ${sign(claims, 'wrong'.repeat(8))}`)).toBeUndefined();
    expect(call(`Bearer ${part({ alg: 'none' })}.${part(claims)}.`)).toBeUndefined();
    expect(call(`Bearer ${sign(claims, SECRET, { alg: 'HS512' })}`)).toBeUndefined();
    expect(call(`Bearer ${sign({ sid: 'old', exp: 1 })}`)).toBeUndefined();
  });

  it('gives no session, without throwing, to anything else', () => {
    for (const value of [undefined, '', 'Bearer', 'Basic abc', 'Bearer a.b.c']) expect(call(value)).toBeUndefined();
    expect(sessionIdFromHs256('')({ headers: { authorization: `Bearer ${sign({ sid: 'x' }, '')}` } })).toBeUndefined();
  });
});
