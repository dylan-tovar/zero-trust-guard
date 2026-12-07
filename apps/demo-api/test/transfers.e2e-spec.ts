import { DEMO_PASSWORD, json, ORIGIN, bootTestApp, type TestApp } from './support/test-app.js';

type Client = Awaited<ReturnType<TestApp['newClient']>>;

describe('API-02: POST /transfers', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t.close());

  const signedIn = async (email: string): Promise<Client> => {
    const client = await t.newClient();
    const res = await client.fetch(`${ORIGIN}/auth/login`, json({ email, password: DEMO_PASSWORD }));
    client.setAccessToken(((await res.json()) as { access_token: string }).access_token);
    return client;
  };
  const accountOf = async (email: string) =>
    (await t.db.pool.query<{ id: string }>('SELECT a.id FROM demo.accounts a JOIN demo.users u ON u.id = a.user_id WHERE u.email = $1', [email])).rows[0]!.id;
  const balance = async (id: string) => Number((await t.db.pool.query('SELECT balance_cents FROM demo.accounts WHERE id = $1', [id])).rows[0].balance_cents);
  const setBalance = (id: string, cents: number) => t.db.pool.query('UPDATE demo.accounts SET balance_cents = $2 WHERE id = $1', [id, cents]);
  const send = (client: Client, body: unknown) => client.fetch(`${ORIGIN}/transfers`, json(body));

  it('moves money from the caller’s own account and records the transfer', async () => {
    const [from, to] = [await accountOf('user01@demo.test'), await accountOf('user02@demo.test')];
    await setBalance(from, 100_000);
    await setBalance(to, 5_000);
    const res = await send(await signedIn('user01@demo.test'), { fromAccountId: from, toAccountId: to, amountCents: 2_500 });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ fromAccountId: from, toAccountId: to, amountCents: 2_500 });
    expect([await balance(from), await balance(to)]).toEqual([97_500, 7_500]);
    expect((await t.db.pool.query('SELECT 1 FROM demo.transfers WHERE from_account_id = $1', [from])).rowCount).toBe(1);
  });

  it('refuses to move money out of somebody else’s account and changes nothing', async () => {
    const [victim, own] = [await accountOf('user03@demo.test'), await accountOf('attacker@demo.test')];
    await setBalance(victim, 90_000);
    const before = await balance(own);
    const res = await send(await signedIn('attacker@demo.test'), { fromAccountId: victim, toAccountId: own, amountCents: 50_000 });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', reason: 'account_not_found' });
    expect([await balance(victim), await balance(own)]).toEqual([90_000, before]);
  });

  it('answers a missing source account the same as a foreign one', async () => {
    const own = await accountOf('user01@demo.test');
    const res = await send(await signedIn('user01@demo.test'), { fromAccountId: crypto.randomUUID(), toAccountId: own, amountCents: 1 });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', reason: 'account_not_found' });
  });

  it('rejects an unknown destination, the same account, and not enough money', async () => {
    const own = await accountOf('user04@demo.test');
    const other = await accountOf('user05@demo.test');
    const client = await signedIn('user04@demo.test');
    await setBalance(own, 1_000);

    const ghost = await send(client, { fromAccountId: own, toAccountId: crypto.randomUUID(), amountCents: 1 });
    expect([ghost.status, await ghost.json()]).toEqual([404, { error: 'not_found', reason: 'destination_not_found' }]);

    const same = await send(client, { fromAccountId: own, toAccountId: own, amountCents: 1 });
    expect([same.status, await same.json()]).toEqual([400, { error: 'bad_request', reason: 'same_account' }]);

    const broke = await send(client, { fromAccountId: own, toAccountId: other, amountCents: 1_001 });
    expect([broke.status, await broke.json()]).toEqual([422, { error: 'unprocessable', reason: 'insufficient_funds' }]);
    expect(await balance(own)).toBe(1_000);
  });

  it('validates the body: ids, whole positive cents, no extra fields', async () => {
    const own = await accountOf('user06@demo.test');
    const client = await signedIn('user06@demo.test');
    for (const body of [
      { fromAccountId: 'x', toAccountId: own, amountCents: 1 },
      { fromAccountId: own, toAccountId: own, amountCents: 0 },
      { fromAccountId: own, toAccountId: own, amountCents: 1.5 },
      { fromAccountId: own, toAccountId: own, amountCents: -3 },
      { fromAccountId: own, toAccountId: own, amountCents: 1, userId: 'someone' },
    ]) {
      expect((await send(client, body)).status).toBe(400);
    }
  });

  it('needs a token', async () => {
    const res = await fetch(`${t.baseUrl}/transfers`, json({}));
    expect(res.status).toBe(401);
  });

  describe('under concurrency', () => {
    it('two opposite directions at once never deadlock and conserve the total', async () => {
      const [a, b] = [await accountOf('user07@demo.test'), await accountOf('user08@demo.test')];
      await setBalance(a, 1_000_000);
      await setBalance(b, 1_000_000);
      const [alice, bob] = [await signedIn('user07@demo.test'), await signedIn('user08@demo.test')];
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          i % 2 === 0
            ? send(alice, { fromAccountId: a, toAccountId: b, amountCents: 100 })
            : send(bob, { fromAccountId: b, toAccountId: a, amountCents: 100 }),
        ),
      );
      expect(results.map((r) => r.status)).toEqual(Array(20).fill(201));
      expect((await balance(a)) + (await balance(b))).toBe(2_000_000);
    });

    it('a burst that together exceeds the balance lets exactly the affordable ones through', async () => {
      const [from, to] = [await accountOf('user09@demo.test'), await accountOf('user10@demo.test')];
      await setBalance(from, 1_000);
      const client = await signedIn('user09@demo.test');
      const results = await Promise.all(
        Array.from({ length: 6 }, () => send(client, { fromAccountId: from, toAccountId: to, amountCents: 400 })),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(2);
      expect(results.filter((r) => r.status === 422)).toHaveLength(4);
      expect(await balance(from)).toBe(200);
    });
  });
});
