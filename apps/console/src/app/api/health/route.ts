import { pool } from '@/server/db';

// Always evaluated at request time: it reports on the database, not on the build.
export const dynamic = 'force-dynamic';

/** Answers 200 only while the console's own database answers. It says nothing about the engine, which the console does not require to be up. */
export async function GET(): Promise<Response> {
  try {
    await pool().query('SELECT 1');
    return Response.json({ status: 'ok' });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
