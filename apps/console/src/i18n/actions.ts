'use server';

import { cookies } from 'next/headers';
import { LANG_COOKIE, parseLang } from './index';

/** Only a display preference: nothing is protected by it, so it needs no session. */
export async function setLanguageAction(formData: FormData): Promise<void> {
  const value = formData.get('lang');
  (await cookies()).set(LANG_COOKIE, parseLang(typeof value === 'string' ? value : undefined), {
    // Readable on purpose: the attack lab on :3000 shares this cookie (cookies ignore ports).
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}
