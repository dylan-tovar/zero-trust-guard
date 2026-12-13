import { createLabClient, tamper } from '/lab/dpop.js';
import { dictionaries, duration, LANG_COOKIE, parseLang } from '/lab/i18n.js';

const $ = (id) => document.getElementById(id);
const $$ = (selector) => document.querySelectorAll(selector);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let lang = parseLang(document.cookie);
let t = dictionaries[lang];
let session;
let state;
let busy = false;
/** Everything shown, as data, so changing the language redraws it. */
let story = [];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderResult({ status, reason, why, method, path, count }) {
  const row = element('div', 'result');
  const refused = why !== 'ok' && why !== 'app' && why !== 'notFound' && why !== 'wrongLogin';
  const label = refused ? t.refused : why === 'ok' ? t.allowed : t.passedGuard;
  const details = element('details');
  details.append(element('summary', '', t.details), element('code', '', `${method} ${path} → ${status} ${reason}${count > 1 ? ` (×${count})` : ''}`));
  row.append(element('span', refused ? 'badge refused' : 'badge', label), element('p', '', t.why[why] ?? t.why.unknown), details);
  return row;
}

function renderStep(step) {
  const item = element('li', 'step');
  item.append(element('h3', '', t.steps[step.id].name), element('p', '', t.steps[step.id].what));
  item.append(...step.results.map(renderResult));
  if (step.waiting) item.append(element('p', 'effect', t.waiting));
  if (step.drop) item.append(element('p', 'effect', t.scoreDropped(...step.drop)));
  if (step.noDrop) item.append(element('p', 'effect', t.noDrop));
  return item;
}

function renderStory() {
  $('log').replaceChildren(...story.map(renderStep));
  $('empty').hidden = story.length > 0;
}

function renderTrust() {
  const blocked = state?.sessionBlockedSeconds || state?.ipBlocked;
  const score = state ? (blocked ? 0 : state.score) : null;
  $('score').textContent = score ?? '–';
  $('fill').setAttribute('width', String(score ?? 0));
  document.querySelector('.trust').dataset.session = String(score !== null);
  document.querySelector('.trust').dataset.level = score === null || score >= 70 ? 'ok' : score >= 30 ? 'warn' : 'danger';
  for (const door of $$('[data-door]')) {
    const min = Number(door.dataset.min);
    const open = score !== null && score >= min;
    door.className = score === null ? '' : open ? 'open' : 'closed';
    const status = score === null ? t.noSession : open ? t.open : t.closed;
    door.replaceChildren(element('strong', '', t.doors[door.dataset.door]), element('span', '', status), element('small', '', t.needs(min)));
  }
  const banner = state?.ipBlocked ? t.blockedIp : state?.sessionBlockedSeconds ? t.blockedSession(duration(state.sessionBlockedSeconds, lang)) : '';
  $('banner').textContent = banner;
  $('banner').hidden = !banner;
}

function render() {
  t = dictionaries[lang];
  document.documentElement.lang = lang;
  for (const node of $$('[data-t]')) node.textContent = t[node.dataset.t];
  for (const button of $$('[data-step]')) button.textContent = t.steps[button.dataset.step].name;
  for (const button of $$('[data-lang]')) button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  renderTrust();
  renderStory();
}

async function refresh() {
  if (!session) return;
  const { sid } = session;
  const response = await fetch(`/lab/state/${sid}`).catch(() => null);
  if (!response || session?.sid !== sid) return;
  // An address block covers every route, this one included.
  if (response.status === 403) state = { score: 0, ipBlocked: true };
  else if (response.ok) state = await response.json();
  else return;
  renderTrust();
}

/** The engine reacts a few seconds after the request, so the step waits to show the effect. */
async function showDrop(step, from) {
  step.waiting = true;
  renderStory();
  for (let i = 0; i < 20 && state && state.score >= from && !state.sessionBlockedSeconds; i++) {
    await pause(500);
    await refresh();
  }
  step.waiting = false;
  const to = state?.sessionBlockedSeconds ? 0 : state?.score;
  if (to < from) step.drop = [from, to];
  else step.noDrop = true;
}

function record(step, method, path, response) {
  const reason = String(response.body.reason ?? '');
  let why = response.status < 400 ? 'ok' : reason in t.why ? reason : 'unknown';
  if (why === 'unknown' && path === '/auth/login' && response.status === 401) why = 'wrongLogin';
  if (why === 'unknown' && ![0, 401, 403, 429, 503].includes(response.status)) why = path.startsWith('/orders') ? 'notFound' : path === '/transfers' ? 'app' : 'unknown';
  const last = step.results.at(-1);
  // Forty similar order lookups, or a dozen guessed sign-ins, read as one line with a count.
  if (last && last.why === why && (path.startsWith('/orders') || path === '/auth/login')) Object.assign(last, { path, status: response.status, reason, count: last.count + 1 });
  else step.results.push({ method, path, status: response.status, reason, why, count: 1 });
  renderStory();
  return why;
}

async function send(step, client, method, path, options) {
  return record(step, method, path, await client.request(method, path, options));
}

const sidOf = (token) => JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sid;

const steps = {
  async signin(step) {
    session = undefined;
    state = undefined;
    const client = await createLabClient({ origin: location.origin });
    const response = await client.request('POST', '/auth/login', { body: { email: $('user').value, password: 'demo-password-1' } });
    record(step, 'POST', '/auth/login', response);
    if (response.status !== 200) {
      if (response.body.reason === 'blocked') state = { score: 0, ipBlocked: true };
      return renderTrust();
    }
    const token = response.body.access_token;
    session = { client, token, sid: sidOf(token) };
    await refresh();
  },
  async products(step) {
    await send(step, session.client, 'GET', '/products', { token: session.token });
  },
  async steal(step) {
    const { token } = session;
    const thief = await createLabClient({ origin: location.origin });
    await send(step, thief, 'GET', '/products', { token, scheme: 'Bearer', proof: null });
    await send(step, thief, 'GET', '/products', { token });
  },
  async replay(step) {
    const { client, token } = session;
    const from = state?.score ?? 100;
    const proof = await client.proof('GET', '/products', token);
    await send(step, client, 'GET', '/products', { token, proof });
    await send(step, client, 'GET', '/products', { token, proof });
    await showDrop(step, from);
  },
  async tamper(step) {
    const { client, token } = session;
    const proof = tamper(await client.proof('GET', '/products', token));
    await send(step, client, 'GET', '/products', { token, proof });
  },
  async transfer(step) {
    const body = { fromAccountId: crypto.randomUUID(), toAccountId: crypto.randomUUID(), amountCents: 100 };
    await send(step, session.client, 'POST', '/transfers', { token: session.token, body });
  },
  /** An attacker with no session: one address, one wrong password, many different accounts. */
  async spray(step) {
    const attacker = await createLabClient({ origin: location.origin });
    for (let i = 1; i <= 15; i++) {
      const email = `guess${String(i).padStart(2, '0')}@demo.test`;
      const why = await send(step, attacker, 'POST', '/auth/login', { body: { email, password: 'password123' } });
      if (why === 'blocked') state = { score: 0, ipBlocked: true };
      if (['blocked', 'rate_limited'].includes(why)) break;
      await pause(150);
    }
    renderTrust();
  },
  async enumerate(step) {
    const from = state?.score ?? 100;
    for (let id = 1; id <= 40; id++) {
      const why = await send(step, session.client, 'GET', `/orders/${id}`, { token: session.token });
      if (['blocked', 'low_score', 'rate_limited'].includes(why)) break;
      await pause(200);
    }
    await showDrop(step, from);
  },
};

async function play(id) {
  const step = { id, results: [] };
  story.push(step);
  renderStory();
  try {
    await steps[id](step);
  } catch {
    step.results.push({ method: '', path: '', status: 0, reason: 'network_error', why: 'network_error', count: 1 });
  }
  await refresh();
  renderStory();
  $('log').lastElementChild?.scrollIntoView({ block: 'nearest' });
}

async function exclusive(work) {
  if (busy) return;
  busy = true;
  const buttons = [...$$('.controls button')];
  for (const button of buttons) button.disabled = true;
  try {
    await work();
  } finally {
    busy = false;
    for (const button of buttons) button.disabled = button.hasAttribute('data-needs-session') && !session;
  }
}

function reset() {
  session = undefined;
  state = undefined;
  story = [];
  for (const button of $$('[data-needs-session]')) button.disabled = true;
  render();
}

for (const button of $$('[data-step]')) button.addEventListener('click', () => exclusive(() => play(button.dataset.step)));

$('run').addEventListener('click', () =>
  exclusive(async () => {
    reset();
    for (const id of ['signin', 'products', 'steal', 'replay', 'transfer', 'enumerate', 'products']) {
      await play(id);
      if (!session) return;
      await pause(900);
    }
  }),
);

$('restart').addEventListener('click', () => {
  if (!busy) reset();
});

for (const button of $$('[data-lang]'))
  button.addEventListener('click', () => {
    lang = button.dataset.lang;
    document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
    render();
  });

/** A listbox in place of the browser's own menu, which cannot wear the page's colours. */
function setupUserSelect() {
  const root = $('user-select');
  const button = $('user-button');
  const list = $('user-list');
  const options = [...list.querySelectorAll('[role=option]')];
  let active = 0;
  const mark = (index) => {
    active = (index + options.length) % options.length;
    options.forEach((option, i) => (i === active ? option.setAttribute('data-active', '') : option.removeAttribute('data-active')));
    // Focus stays on the list, so this is how a screen reader learns which option is active.
    list.setAttribute('aria-activedescendant', options[active].id);
  };
  const open = () => {
    list.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    mark(options.findIndex((option) => option.getAttribute('aria-selected') === 'true'));
    list.focus();
  };
  const close = (refocus) => {
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
  };
  const choose = (option) => {
    for (const other of options) other.setAttribute('aria-selected', String(other === option));
    $('user').value = option.dataset.value;
    $('user-current').textContent = option.dataset.value;
    close(true);
  };
  button.addEventListener('click', () => (list.hidden ? open() : close(false)));
  options.forEach((option, i) => {
    option.addEventListener('mouseenter', () => mark(i));
    option.addEventListener('click', () => choose(option));
  });
  list.addEventListener('keydown', (event) => {
    const moves = { ArrowDown: () => mark(active + 1), ArrowUp: () => mark(active - 1), Home: () => mark(0), End: () => mark(options.length - 1) };
    if (moves[event.key]) moves[event.key]();
    else if (event.key === 'Enter' || event.key === ' ') choose(options[active]);
    else if (event.key === 'Escape') close(true);
    else if (event.key === 'Tab') close(false);
    else return;
    event.preventDefault();
  });
  document.addEventListener('click', (event) => {
    if (!list.hidden && !root.contains(event.target)) close(false);
  });
}

setupUserSelect();
setInterval(refresh, 1500);
render();
