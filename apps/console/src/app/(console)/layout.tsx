import type { ReactNode } from 'react';
import { NavLink } from '@/components/nav-link';

const SECTIONS = [
  { href: '/incidents', label: 'Incidents' },
  { href: '/blocks', label: 'Active blocks' },
  { href: '/allowlist', label: 'Allowlist' },
  { href: '/policies', label: 'Policies' },
  { href: '/audit', label: 'Audit' },
] as const;

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="bg-bar text-bar-ink">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-2 sm:flex-row sm:items-center sm:gap-6 sm:px-6">
          <p className="py-1 text-sm font-semibold tracking-tight">Zero-Trust Guard</p>
          {/* Scrolls sideways on a narrow screen instead of wrapping the bar into several rows. */}
          <nav aria-label="Sections" className="-mx-2 flex min-w-0 flex-1 gap-1 overflow-x-auto px-2 sm:mx-0 sm:px-0">
            {SECTIONS.map((s) => (
              <NavLink key={s.href} href={s.href}>
                {s.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-[length:var(--spacing-section-y)] sm:px-6">{children}</main>
    </div>
  );
}
