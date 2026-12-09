import 'server-only';
import { cookies } from 'next/headers';
import { dictionaries, LANG_COOKIE, parseLang } from './index';

/** The language of this request, from its cookie, and its words. */
export async function getI18n() {
  const lang = parseLang((await cookies()).get(LANG_COOKIE)?.value);
  return { lang, t: dictionaries[lang] };
}
