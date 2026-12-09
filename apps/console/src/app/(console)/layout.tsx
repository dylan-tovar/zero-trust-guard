import { getI18n } from '@/i18n/server';
import { LanguageSwitch } from '@/components/language-switch';
import type { ReactNode } from 'react';
import { NavLink } from '@/components/nav-link';
import { logoutAction } from '@/app/login/actions';
import { verifySession } from '@/server/auth/dal';

const SECTIONS = ['overview', 'incidents', 'blocks', 'allowlist', 'policies', 'audit'] as const;

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const session = await verifySession();
  const { t } = await getI18n();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="bg-bar text-bar-ink">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-2 sm:flex-row sm:items-center sm:gap-6 sm:px-6">
          <p className="py-1 text-sm font-semibold tracking-tight">Zero-Trust Guard</p>
          {/* Scrolls sideways on a narrow screen instead of wrapping the bar into several rows. */}
          <nav aria-label={t.nav.sections} className="-mx-2 flex min-w-0 flex-1 gap-1 overflow-x-auto px-2 sm:mx-0 sm:px-0">
            {SECTIONS.map((s) => (
              <NavLink key={s} href={`/${s}`}>
                {t.nav[s]}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center sm:ml-auto">
            <LanguageSwitch />
          </div>
          <form action={logoutAction} className="flex items-center gap-2 py-1 text-sm">
            <input type="hidden" name="csrf" value={session.csrfToken} />
            <span className="truncate text-bar-ink/70">{session.username}</span>
            <button type="submit" className="min-h-11 rounded-md px-3 font-medium text-bar-ink/80 transition-colors hover:bg-white/10 hover:text-bar-ink">
              {t.nav.signOut}
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-[length:var(--spacing-section-y)] sm:px-6">{children}</main>
    </div>
  );
}
