import type { ReactNode } from 'react';

/** Title and one line of context at the top of every screen. */
export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-prose">
        <h1 className="text-[length:clamp(1.5rem,1.2rem+1vw,2rem)] font-semibold leading-tight tracking-tight text-balance">{title}</h1>
        {children ? <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-muted">{children}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
