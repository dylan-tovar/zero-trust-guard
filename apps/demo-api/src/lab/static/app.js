import { createLabClient, tamper } from '/lab/dpop.js';

const $ = (id) => document.getElementById(id);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let session;

function log(label, response, note) {
  const item = document.createElement('li');
  item.className = response.status < 400 ? 'ok' : 'refused';
  const status = document.createElement('strong');
  status.textContent = `${response.status} ${response.body.reason ?? ''}`;
  const what = document.createElement('span');
  what.textContent = label;
  const why = document.createElement('small');
  why.textContent = note ?? '';
  item.append(status, what, why);
  $('log').prepend(item);
}

const WHY = {
  replay: 'This proof was already used. Proofs are single use.',
  dpop_mismatch: 'The proof was signed with a key the token is not bound to.',
  invalid_dpop: 'The proof is missing or its signature does not verify.',
  invalid_token: 'A bound token cannot be used as a plain Bearer token.',
  low_score: 'The session score is below what this route needs.',
  rate_limited: 'Too many requests.',
};

async function call(client, label, method, path, options, note) {
  const response = await client.request(method, path, options);
  const reason = String(response.body.reason ?? '');
  log(`${label}: ${method} ${path}`, response, note ?? WHY[reason] ?? (reason.includes('block') ? 'The risk engine blocked this session or address.' : ''));
  return response;
}

const actions = {
  async signin() {
    const client = await createLabClient({ origin: location.origin });
    const response = await call(client, 'Sign in', 'POST', '/auth/login', { body: { email: $('user').value, password: 'demo-password-1' } });
    if (response.status !== 200) return;
    session = { client, token: response.body.access_token };
    $('session').textContent = `Signed in as ${$('user').value}. The private key stays in this tab.`;
    for (const button of document.querySelectorAll('[data-needs-session]')) button.disabled = false;
  },
  async products() {
    await call(session.client, 'Normal request', 'GET', '/products', { token: session.token });
  },
  async steal() {
    const { token } = session;
    const thief = await createLabClient({ origin: location.origin });
    await call(thief, 'Stolen token sent as Bearer', 'GET', '/products', { token, scheme: 'Bearer', proof: null });
    await call(thief, "Stolen token with the thief's key", 'GET', '/products', { token });
  },
  async replay() {
    const { client, token } = session;
    const proof = await client.proof('GET', '/products', token);
    await call(client, 'Original request', 'GET', '/products', { token, proof });
    await call(client, 'Same request captured and resent', 'GET', '/products', { token, proof });
  },
  async tamper() {
    const { client, token } = session;
    const proof = tamper(await client.proof('GET', '/products', token));
    await call(client, 'Altered signature', 'GET', '/products', { token, proof });
  },
  async enumerate() {
    for (let id = 1; id <= 40; id++) {
      const response = await call(session.client, 'Enumeration', 'GET', `/orders/${id}`, { token: session.token });
      if (response.status === 403 || response.status === 429) return;
      await pause(200);
    }
  },
  async transfer() {
    const body = { fromAccountId: crypto.randomUUID(), toAccountId: crypto.randomUUID(), amountCents: 100 };
    const response = await session.client.request('POST', '/transfers', { token: session.token, body });
    const stopped = [401, 403, 429, 503].includes(response.status);
    const note = stopped ? (WHY[response.body.reason] ?? 'The guard stopped it.') : 'The guard let it through; the app rejected the made-up accounts.';
    log('Sensitive route: POST /transfers', response, note);
  },
};

for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await actions[button.dataset.action]();
    } catch (error) {
      log(button.textContent, { status: 0, body: { reason: 'network_error' } }, String(error));
    } finally {
      button.disabled = false;
    }
  });
}
$('clear').addEventListener('click', () => $('log').replaceChildren());
