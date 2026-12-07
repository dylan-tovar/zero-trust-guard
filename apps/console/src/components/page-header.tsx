import type { ReactNode } from 'react';

/** Title and one line of context at the top of every screen. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-6 max-w-prose">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
      {children ? <p className="mt-1 text-sm text-muted">{children}</p> : null}
    </header>
  );
}
