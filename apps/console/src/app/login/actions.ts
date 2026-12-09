'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { translateError } from '@/i18n';
import { getI18n } from '@/i18n/server';
import { authorizeAction } from '@/server/auth/dal';
import { sessionCookieName, sessionCookieOptions } from '@/server/auth/cookie';
import { login, logout } from '@/server/auth/service';
import { pool } from '@/server/db';
import { env } from '@/server/env';

export interface LoginState {
  readonly error?: string;
}

const MAX_FIELD = 1024;

const field = (data: FormData, name: string): string => {
  const value = data.get(name);
  return typeof value === 'string' ? value.slice(0, MAX_FIELD) : '';
};

/**
 * The address the request came from. Behind the private network's reverse proxy that is the first value of
 * `X-Forwarded-For`; the console is not reachable any other way, so the header is not attacker-chosen there.
 */
function clientIp(h: Headers): string {
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
}

export async function loginAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const h = await headers();
  const result = await login(
    pool(),
    { idleMinutes: env().SESSION_IDLE_MINUTES, maxHours: env().SESSION_MAX_HOURS },
    { username: field(formData, 'username'), password: field(formData, 'password'), ip: clientIp(h), userAgent: h.get('user-agent') ?? '' },
  );
  if (!result.ok) {
    const { lang } = await getI18n();
    return { error: translateError(result.reason === 'locked' ? 'Too many failed attempts. Wait a few minutes and try again.' : 'Wrong username or password.', lang) };
  }
  (await cookies()).set(sessionCookieName(), result.token, sessionCookieOptions(result.expiresAt));
  redirect('/overview');
}

export async function logoutAction(formData: FormData): Promise<void> {
  await authorizeAction(formData);
  const jar = await cookies();
  await logout(pool(), jar.get(sessionCookieName())?.value);
  jar.delete(sessionCookieName());
  redirect('/login');
}
