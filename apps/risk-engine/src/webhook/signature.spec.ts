import { sign, verifySignature } from './signature.js';

const body = '{"type":"block","sid":"s_81"}';

describe('webhook signature', () => {
  it('is HMAC-SHA256 over timestamp and body, in the form sha256=<hex>', () => {
    expect(sign('secret', 1_800_000_000, body)).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(sign('secret', 1_800_000_000, body)).toBe(sign('secret', 1_800_000_000, body));
  });

  it('changes with the secret, the timestamp and the body', () => {
    const base = sign('secret', 1_800_000_000, body);
    expect(sign('other', 1_800_000_000, body)).not.toBe(base);
    expect(sign('secret', 1_800_000_001, body)).not.toBe(base);
    expect(sign('secret', 1_800_000_000, `${body} `)).not.toBe(base);
  });

  describe('verifySignature', () => {
    const t = 1_800_000_000;
    const header = sign('secret', t, body);

    it('accepts a good, recent signature', () => {
      expect(verifySignature('secret', header, t, body, t + 10)).toBe(true);
    });
    it('refuses a wrong secret, a changed body, or a missing header', () => {
      expect(verifySignature('other', header, t, body, t)).toBe(false);
      expect(verifySignature('secret', header, t, `${body}x`, t)).toBe(false);
      expect(verifySignature('secret', undefined, t, body, t)).toBe(false);
      expect(verifySignature('secret', 'sha256=short', t, body, t)).toBe(false);
    });
    it('refuses an old alert: a captured one cannot be replayed later', () => {
      expect(verifySignature('secret', header, t, body, t + 301)).toBe(false);
      expect(verifySignature('secret', header, t, body, t - 301)).toBe(false);
    });
  });
});
