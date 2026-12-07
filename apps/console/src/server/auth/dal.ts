import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { pool } from '../db.ts';
import { env } from '../env.ts';
import { sessionCookieName } from './cookie.ts';
import { csrfValid, resolveSession, type Session } from './service.ts';

const settings = () => ({ idleMinutes: env().SESSION_IDLE_MINUTES, maxHours: env().SESSION_MAX_HOURS });

/** The signed-in operator, if any. Looked up once per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(sessionCookieName())?.value;
  return resolveSession(pool(), settings(), token);
});

/**
 * Every page and every action that shows or changes anything starts here. The proxy only checks that a
 * cookie exists, to redirect early; this is the check that counts, because it asks the database.
 */
export async function verifySession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect('/login');
  return session;
}

/** A form that carried a CSRF token that is not the session's. */
export class CsrfError extends Error {}

/**
 * For Server Actions: the signed-in operator, after checking the form's CSRF token. An action must call it
 * before doing anything, and use the operator it returns, never one named in the form.
 */
export async function authorizeAction(formData: FormData): Promise<Session> {
  const session = await verifySession();
  if (!csrfValid(session, formData.get('csrf'))) throw new CsrfError('invalid form');
  return session;
}
