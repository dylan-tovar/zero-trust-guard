// Browser DPoP signing with WebCrypto. The SDK's client needs node:crypto, so the lab has its own.

const encoder = new TextEncoder();
const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const encode = (value) => base64url(encoder.encode(JSON.stringify(value)));

/** Changes one character of the signature, so the proof no longer verifies. */
export function tamper(proof) {
  const at = proof.lastIndexOf('.') + 10;
  return proof.slice(0, at) + (proof[at] === 'A' ? 'B' : 'A') + proof.slice(at + 1);
}

/** A client with its own non-extractable key pair. */
export async function createLabClient({ origin, send = (url, init) => fetch(url, init) }) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey);

  async function proof(method, path, token) {
    const claims = { jti: crypto.randomUUID(), htm: method, htu: `${origin}${path}`, iat: Math.floor(Date.now() / 1000) };
    if (token) claims.ath = base64url(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
    const input = `${encode({ typ: 'dpop+jwt', alg: 'ES256', jwk: { kty, crv, x, y } })}.${encode(claims)}`;
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, encoder.encode(input));
    return `${input}.${base64url(signature)}`;
  }

  /** `proof: null` sends none; leaving it out signs a fresh one. */
  async function request(method, path, options = {}) {
    const { token, scheme = 'DPoP', body } = options;
    const dpop = options.proof === undefined ? await proof(method, path, token) : options.proof;
    const headers = {};
    if (dpop) headers.dpop = dpop;
    if (token) headers.authorization = `${scheme} ${token}`;
    if (body) headers['content-type'] = 'application/json';
    const res = await send(`${origin}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }

  return { proof, request };
}
