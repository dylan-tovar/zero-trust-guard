import { parseEventLine } from './event.js';

const valid = {
  eventId: 'e_7f3a',
  ts: '2026-12-05T15:00:01Z',
  sid: 's_81',
  ip: '203.0.113.7',
  method: 'GET',
  route: '/orders/:id',
  path: '/orders/42',
  status: 403,
  reason: 'not_owner',
  latencyMs: 12,
};
const line = (o: object) => JSON.stringify(o);

describe('parseEventLine', () => {
  it('accepts the documented example', () => {
    expect(parseEventLine(line(valid))).toEqual({ ok: true, event: valid });
  });

  it('keeps the resource hash, and refuses one that is not an identifier', () => {
    expect(parseEventLine(line({ ...valid, resource: '0123456789abcdef' }))).toEqual({ ok: true, event: { ...valid, resource: '0123456789abcdef' } });
    expect(parseEventLine(line({ ...valid, resource: '/orders?id=1' }))).toEqual({ ok: false, error: 'resource is invalid' });
  });

  it('keeps the login marker and the account hash, and refuses what is not one', () => {
    const login = { ...valid, login: true, account: '0123456789abcdef' };
    expect(parseEventLine(line(login))).toEqual({ ok: true, event: login });
    expect(parseEventLine(line({ ...valid, login: 'yes' }))).toEqual({ ok: false, error: 'login is invalid' });
    expect(parseEventLine(line({ ...valid, account: 'ana@example.com' }))).toEqual({ ok: false, error: 'account is invalid' });
  });

  it('keeps the sensitive-route marker, and refuses what is not one', () => {
    const sensitive = { ...valid, sensitive: true };
    expect(parseEventLine(line(sensitive))).toEqual({ ok: true, event: sensitive });
    expect(parseEventLine(line({ ...valid, sensitive: 'yes' }))).toEqual({ ok: false, error: 'sensitive is invalid' });
  });

  it('accepts an event without session, the way unauthenticated requests arrive', () => {
    const { sid: _sid, ...anonymous } = valid;
    const parsed = parseEventLine(line(anonymous));
    expect(parsed.ok && parsed.event.sid).toBeUndefined();
  });

  it.each([
    ['eventId', { ...valid, eventId: undefined }, 'eventId is required'],
    ['eventId charset', { ...valid, eventId: 'a b' }, 'eventId is invalid'],
    ['ts', { ...valid, ts: 'yesterday' }, 'ts is invalid'],
    ['ip', { ...valid, ip: '999.1.1.1' }, 'ip is invalid'],
    ['method', { ...valid, method: 'get' }, 'method is invalid'],
    ['path', { ...valid, path: 'orders' }, 'path is invalid'],
    ['status type', { ...valid, status: '403' }, 'status is invalid'],
    ['status range', { ...valid, status: 99 }, 'status is invalid'],
    ['latency', { ...valid, latencyMs: -1 }, 'latencyMs is invalid'],
    ['mode', { ...valid, mode: 'turbo' }, 'mode is invalid'],
    ['sid type', { ...valid, sid: 42 }, 'sid is invalid'],
  ])('rejects a bad %s and names the field only', (_name, event, error) => {
    expect(parseEventLine(line(event))).toEqual({ ok: false, error });
  });

  it('rejects text that is not a JSON object', () => {
    expect(parseEventLine('{oops')).toEqual({ ok: false, error: 'not valid JSON' });
    expect(parseEventLine('[1,2]')).toEqual({ ok: false, error: 'not a JSON object' });
    expect(parseEventLine('"x"')).toEqual({ ok: false, error: 'not a JSON object' });
  });

  it('rejects an oversized line', () => {
    expect(parseEventLine(line({ ...valid, userAgent: 'a'.repeat(20_000) }))).toEqual({ ok: false, error: 'line is too long' });
  });

  it('keeps only known fields, so nothing sensitive can ride along', () => {
    const parsed = parseEventLine(line({ ...valid, authorization: 'Bearer secret', dpop: 'proof', password: 'x' }));
    expect(parsed.ok && Object.keys(parsed.event).sort()).toEqual(Object.keys(valid).sort());
  });

  it('truncates a long user agent instead of rejecting the event', () => {
    const parsed = parseEventLine(line({ ...valid, userAgent: 'a'.repeat(1000) }));
    expect(parsed.ok && parsed.event.userAgent).toHaveLength(512);
  });
});

describe('the user of an event', () => {
  const line = (sub: string) => JSON.stringify({ eventId: 'e_1', ts: '2026-12-09T00:00:00Z', method: 'GET', path: '/a', status: 200, sub });

  it.each(['auth0|42', 'José Pérez', 'CN=Ana Díaz,OU=Ventas'])('accepts %s', (sub) => {
    expect(parseEventLine(line(sub))).toMatchObject({ ok: true, event: { sub } });
  });

  it.each(['', 'x'.repeat(257), 'line\nbreak', 'broken\ud800'])('refuses an empty, oversized, multi-line or malformed one', (sub) => {
    expect(parseEventLine(line(sub))).toEqual({ ok: false, error: 'sub is invalid' });
  });
});
