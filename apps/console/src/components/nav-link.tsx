'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** A navigation entry that marks itself when its section is the current one. */
export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const current = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className="inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium text-bar-ink/70 transition-colors hover:bg-white/10 hover:text-bar-ink aria-[current=page]:bg-white/15 aria-[current=page]:text-bar-ink"
    >
      {children}
    </Link>
  );
}
