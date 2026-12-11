'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** A navigation entry that marks itself when its section is the current one. `badge` is a count or any small status. */
export function NavLink({ href, icon, children, badge }: { href: string; icon: ReactNode; children: ReactNode; badge?: ReactNode }) {
  const pathname = usePathname();
  const current = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className="group relative inline-flex min-h-11 shrink-0 items-center gap-3 rounded-md px-3 text-sm font-medium text-muted transition-colors hover:bg-raised hover:text-ink aria-[current=page]:bg-raised aria-[current=page]:text-ink"
    >
      <span className="text-muted transition-colors group-hover:text-ink group-aria-[current=page]:text-brand">{icon}</span>
      {children}
      {badge ? <span className="ml-auto">{badge}</span> : null}
      {/* Marks the current section by shape as well as by colour. */}
      <span aria-hidden="true" className="absolute inset-y-2 left-0 hidden w-0.5 rounded-full bg-brand group-aria-[current=page]:block" />
    </Link>
  );
}
