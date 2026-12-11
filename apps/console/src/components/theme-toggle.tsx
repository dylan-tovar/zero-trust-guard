import { MoonIcon, SunIcon } from '@/components/icons';
import { getI18n } from '@/i18n/server';
import { setThemeAction } from '@/theme/actions';
import { getTheme } from '@/theme/server';

/** One button that switches to the other theme. Works without scripts: it posts a form. */
export async function ThemeToggle() {
  const [theme, { t }] = await Promise.all([getTheme(), getI18n()]);
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <form action={setThemeAction}>
      <input type="hidden" name="theme" value={next} />
      <button
        type="submit"
        aria-label={next === 'light' ? t.nav.toLight : t.nav.toDark}
        title={next === 'light' ? t.nav.toLight : t.nav.toDark}
        className="inline-flex size-11 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-raised hover:text-ink"
      >
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>
    </form>
  );
}
