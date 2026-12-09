// Gets a DPoP-bound token from Keycloak, then calls the guarded API as an honest client and as a thief.
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8080';
const API = process.env.API_URL ?? 'http://localhost:3100';
const TOKEN_URL = `${KEYCLOAK}/realms/ztg/protocol/openid-connect/token`;

const client = await DpopClient.create();
const login = await client.fetch(TOKEN_URL, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'password', client_id: 'demo-client', username: 'demo', password: 'demo-password-1' }),
});
const body = await login.json();
if (!login.ok) throw new Error(`Keycloak refused the login: ${JSON.stringify(body)}`);
console.log(`token type: ${body.token_type}`); // DPoP

const status = async (label, response) => console.log(`${label.padEnd(40)} ${response.status}`);

client.setAccessToken(body.access_token);
await status('honest client, /products', await client.fetch(`${API}/products`));

await status('thief with a Bearer header only', await fetch(`${API}/products`, {
  headers: { authorization: `Bearer ${body.access_token}` },
}));

const thief = await DpopClient.create(); // a different key pair
thief.setAccessToken(body.access_token);
await status('thief with the stolen token, own key', await thief.fetch(`${API}/products`));

const proof = await client.createProof('GET', `${API}/products`, body.access_token);
const replay = () => fetch(`${API}/products`, { headers: { authorization: `DPoP ${body.access_token}`, dpop: proof } });
await status('same request, first time', await replay());
await status('same request replayed', await replay());
