import { en, type Dictionary } from './en';
import { ERRORS_ES } from './errors.es';
import { es } from './es';

export type { Dictionary };
export const LANGS = ['en', 'es'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_COOKIE = 'ztg_lang';

export const dictionaries: Record<Lang, Dictionary> = { en, es };

export const parseLang = (value: string | undefined): Lang => LANGS.find((lang) => lang === value) ?? 'en';

/** Messages from the engine that are not in the table stay as they came. */
export function translateError(message: string, lang: Lang): string {
  if (lang === 'en') return message;
  return ERRORS_ES.reduce((text, [pattern, spanish]) => text.replace(pattern, spanish), message);
}

const UNITS = {
  en: { day: ['day', 'days'], hour: ['hour', 'hours'], minute: ['minute', 'minutes'], second: ['second', 'seconds'] },
  es: { day: ['día', 'días'], hour: ['hora', 'horas'], minute: ['minuto', 'minutos'], second: ['segundo', 'segundos'] },
} as const;

export function formatDuration(seconds: number, lang: Lang): string {
  const sizes = [
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
  ] as const;
  const [unit, size] = sizes.find(([, s]) => seconds >= s && seconds % s === 0) ?? ['second', 1];
  const count = seconds / size;
  return `${count} ${UNITS[lang][unit][count === 1 ? 0 : 1]}`;
}
