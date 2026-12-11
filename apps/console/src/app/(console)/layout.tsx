import { getI18n } from '@/i18n/server';
import { LanguageSwitch } from '@/components/language-switch';
import type { ReactNode } from 'react';
import { AllowlistIcon, AuditIcon, BlocksIcon, IncidentsIcon, OverviewIcon, PoliciesIcon, ShieldIcon, SignOutIcon } from '@/components/icons';
import { NavLink } from '@/components/nav-link';
import { ThemeToggle } from '@/components/theme-toggle';
import { logoutAction } from '@/app/login/actions';
import { verifySession } from '@/server/auth/dal';

const SECTIONS = [
  ['overview', OverviewIcon],
  ['incidents', IncidentsIcon],
  ['blocks', BlocksIcon],
  ['allowlist', AllowlistIcon],
  ['policies', PoliciesIcon],
  ['audit', AuditIcon],
] as const;

function Brand() {
  return (
    <p className="flex items-center gap-2.5 text-[0.9375rem] font-semibold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-brand-soft text-brand">
        <ShieldIcon width={18} height={18} />
      </span>
      Zero-Trust Guard
    </p>
  );
}

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const session = await verifySession();
  const { t } = await getI18n();

  const nav = (
    <>
      {SECTIONS.map(([section, Icon]) => (
        <NavLink key={section} href={`/${section}`} icon={<Icon />}>
          {t.nav[section]}
        </NavLink>
      ))}
    </>
  );

  const signOut = (
    <form action={logoutAction}>
      <input type="hidden" name="csrf" value={session.csrfToken} />
      <button
        type="submit"
        aria-label={t.nav.signOut}
        title={t.nav.signOut}
        className="inline-flex size-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger-soft hover:text-danger"
      >
        <SignOutIcon />
      </button>
    </form>
  );

  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      {/* Wide screens: a fixed column that never scrolls away. */}
      <aside className="sticky top-0 hidden h-svh flex-col border-r border-line bg-sidebar lg:flex">
        <div className="px-5 pb-4 pt-6">
          <Brand />
        </div>
        <nav aria-label={t.nav.sections} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-2">
          {nav}
        </nav>
        <div className="border-t border-line p-3">
          <p className="mb-2 flex min-w-0 items-center gap-2.5 px-2 text-sm">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-raised text-xs font-semibold uppercase text-brand">
              {session.username.slice(0, 1)}
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-muted">{t.nav.signedInAs}</span>
              <span className="block truncate font-medium">{session.username}</span>
            </span>
          </p>
          <div className="flex items-center justify-between">
            <LanguageSwitch />
            <div className="flex">
              <ThemeToggle />
              {signOut}
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Narrow screens: a slim bar, and the sections slide sideways instead of wrapping into rows. */}
        <header className="sticky top-0 z-10 border-b border-line bg-sidebar/95 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between gap-2 px-4 pt-2">
            <Brand />
            <div className="flex items-center">
              <LanguageSwitch />
              <ThemeToggle />
              {signOut}
            </div>
          </div>
          <nav aria-label={t.nav.sections} className="flex gap-1 overflow-x-auto px-3 pb-2 pt-1">
            {nav}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-[length:var(--spacing-section-y)] sm:px-6 lg:px-10">{children}</main>
      </div>
    </div>
  );
}
