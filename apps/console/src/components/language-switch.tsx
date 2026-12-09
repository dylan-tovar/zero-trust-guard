import { setLanguageAction } from '@/i18n/actions';
import { LANGS } from '@/i18n';
import { getI18n } from '@/i18n/server';

export async function LanguageSwitch() {
  const { lang, t } = await getI18n();
  return (
    <form action={setLanguageAction} aria-label={t.nav.language} className="flex gap-1">
      {LANGS.map((option) => (
        <button
          key={option}
          type="submit"
          name="lang"
          value={option}
          aria-pressed={option === lang}
          className="min-h-11 min-w-11 rounded-md px-2 text-sm font-medium uppercase opacity-60 hover:opacity-100 aria-pressed:opacity-100 aria-pressed:underline"
        >
          {option}
        </button>
      ))}
    </form>
  );
}
