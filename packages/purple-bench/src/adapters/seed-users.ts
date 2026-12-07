import pg from 'pg';

/** Public, synthetic password of every seeded user (see the demo's seed). */
export const DEMO_PASSWORD = 'demo-password-1';
export const ATTACKER_EMAIL = 'attacker@demo.test';

export interface DemoData {
  /** Legitimate users' emails, in a stable order. */
  readonly users: readonly string[];
  readonly ordersByEmail: ReadonlyMap<string, readonly number[]>;
}

/** No endpoint lists a user's orders, so legitimate traffic reads them from the bench's own database. */
export async function loadDemoData(databaseUrl: string): Promise<DemoData> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ email: string; id: string }>(
      'SELECT u.email, o.id FROM demo.orders o JOIN demo.users u ON u.id = o.user_id ORDER BY u.email, o.id',
    );
    const ordersByEmail = new Map<string, number[]>();
    for (const { email, id } of rows) ordersByEmail.set(email, [...(ordersByEmail.get(email) ?? []), Number(id)]);
    return { users: [...ordersByEmail.keys()].filter((email) => email !== ATTACKER_EMAIL), ordersByEmail };
  } finally {
    await client.end();
  }
}
