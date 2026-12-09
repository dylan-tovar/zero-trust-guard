// Signs in to the local demo as the seeded attacker and walks through other users' orders until the
// risk engine blocks the session, so there is an incident to look at in the console.
// Needs the Compose stack running and the SDK built: node apps/demo-api/scripts/demo-attack.mjs
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

// Fixed on purpose: this must only ever hit your own demo.
const API = 'http://localhost:3000';

const client = await DpopClient.create();
const login = await client.fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'attacker@demo.test', password: 'demo-password-1' }),
});
if (!login.ok) throw new Error(`login failed: ${login.status} ${await login.text()}`);
client.setAccessToken((await login.json()).access_token);

for (let id = 1; id <= 60; id++) {
  const response = await client.fetch(`${API}/orders/${id}`);
  const body = await response.json().catch(() => ({}));
  console.log(`GET /orders/${id} -> ${response.status} ${body.reason ?? ''}`);
  if (response.status === 403) {
    console.log('\nBlocked. Open http://localhost:3001/incidents');
    process.exit(0);
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
}
console.log('\nNot blocked. Look for the incident at http://localhost:3001/incidents: the active policy may only penalize.');
process.exit(1);
