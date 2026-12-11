'use server';

import { cookies } from 'next/headers';
import { parseTheme, THEME_COOKIE } from './index';

/** Only a display preference: nothing is protected by it, so it needs no session. */
export async function setThemeAction(formData: FormData): Promise<void> {
  const value = formData.get('theme');
  (await cookies()).set(THEME_COOKIE, parseTheme(typeof value === 'string' ? value : undefined), {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}
