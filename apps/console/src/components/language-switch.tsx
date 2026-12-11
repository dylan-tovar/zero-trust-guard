import { setLanguageAction } from '@/i18n/actions';
import { LANGS } from '@/i18n';
import { getI18n } from '@/i18n/server';

export async function LanguageSwitch() {
  const { lang, t } = await getI18n();
  return (
    <form action={setLanguageAction} aria-label={t.nav.language} className="flex rounded-md border border-line p-0.5">
      {LANGS.map((option) => (
        <button
          key={option}
          type="submit"
          name="lang"
          value={option}
          aria-pressed={option === lang}
          className="min-h-10 min-w-10 rounded text-xs font-semibold uppercase tracking-wide text-muted transition-colors hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink"
        >
          {option}
        </button>
      ))}
    </form>
  );
}
