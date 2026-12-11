import { getI18n } from '@/i18n/server';
import { translateError } from '@/i18n';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EngineError } from '@/server/engine/client';
import { shorten } from '@/lib/format';
import { FIELD } from '@/components/field-class';
import { ArrowLeftIcon, ArrowRightIcon, ChevronRightIcon, ShieldIcon } from '@/components/icons';

const TONES = {
  neutral: 'bg-raised text-muted ring-line-strong',
  danger: 'bg-danger-soft text-danger ring-danger/25',
  warn: 'bg-warn-soft text-warn ring-warn/25',
  ok: 'bg-ok-soft text-ok ring-ok/25',
} as const;

/** The same surface for every block of content, so depth means the same thing everywhere. */
export const CARD = 'rounded-xl border border-line bg-surface shadow-card';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`${CARD} ${className}`}>{children}</div>;
}

export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${TONES[tone]}`}>
      {tone !== 'neutral' ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

/**
 * Text that came from outside: a path, an address, a user agent. React escapes it; this also cuts it,
 * lets it wrap anywhere, and keeps it in monospace so it cannot pass for the console's own words.
 */
export function Untrusted({ children, max = 120 }: { children: string; max?: number }) {
  return (
    <code className="min-w-0 break-all font-mono text-[0.8125rem] text-ink/90" title={children.length > max ? shorten(children, 400) : undefined}>
      {shorten(children, max)}
    </code>
  );
}

/** How much trust a session has left, out of 100: red below the block threshold, amber above it. */
export function TrustBar({ score, blockBelow }: { score: number; blockBelow: number }) {
  const blocked = score < blockBelow;
  return (
    <span className="flex items-center gap-3">
      <svg aria-hidden="true" className="block h-1.5 w-28 shrink-0 overflow-hidden rounded-full">
        <rect width="100%" height="100%" className="fill-raised" />
        <rect width={`${Math.min(100, Math.max(0, score))}%`} height="100%" className={blocked ? 'fill-danger-bar' : 'fill-warn-bar'} />
      </svg>
      <strong className={`tabular-nums ${blocked ? 'text-danger' : 'text-warn'}`}>{score}</strong>
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong bg-surface/50 px-6 py-12 text-center text-sm text-muted">
      <span className="grid size-10 place-items-center rounded-full bg-raised text-muted">
        <ShieldIcon />
      </span>
      <p className="max-w-prose">{children}</p>
    </div>
  );
}

export async function ErrorState({ error }: { error: unknown }) {
  const { lang, t } = await getI18n();
  const message = error instanceof EngineError ? translateError(error.message, lang) : t.common.readError;
  return (
    <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
      {message}
    </div>
  );
}

/** Runs a read from the engine and shows its error in place instead of breaking the whole page. */
export async function Loaded<T>({ load, children }: { load: () => Promise<T>; children: (data: T) => ReactNode }) {
  let data: T;
  try {
    data = await load();
  } catch (error) {
    return <ErrorState error={error} />;
  }
  return <>{children(data)}</>;
}

export async function Pager({ older, newest }: { older?: string; newest?: string }) {
  const { t } = await getI18n();
  if (!older && !newest) return null;
  const link = 'inline-flex min-h-11 items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-sm font-medium transition-colors hover:border-brand hover:text-brand';
  return (
    <nav aria-label={t.common.pages} className="mt-5 flex flex-wrap gap-2">
      {newest ? (
        <Link href={newest} className={link}>
          <ArrowLeftIcon width={16} height={16} />
          {t.common.newest}
        </Link>
      ) : null}
      {older ? (
        <Link href={older} className={link}>
          {t.common.older}
          <ArrowRightIcon width={16} height={16} />
        </Link>
      ) : null}
    </nav>
  );
}

export { FIELD };

export function Field({ label, name, defaultValue, placeholder, type = 'text' }: { label: string; name: string; defaultValue?: string | undefined; placeholder?: string; type?: string }) {
  return (
    <div className="min-w-0 lg:flex-1">
      <label htmlFor={name} className="text-xs font-medium text-muted">
        {label}
      </label>
      <input id={name} name={name} type={type} defaultValue={defaultValue} placeholder={placeholder} maxLength={200} className={`${FIELD} h-11 py-0`} />
    </div>
  );
}

export function SelectField({ label, name, value, options }: { label: string; name: string; value?: string | undefined; options: readonly (readonly [string, string])[] }) {
  return (
    <div className="min-w-0 lg:flex-1">
      <label htmlFor={name} className="text-xs font-medium text-muted">
        {label}
      </label>
      <div className="relative mt-1.5">
        <select id={name} name={name} defaultValue={value ?? ''} className={`${FIELD} mt-0! h-11 appearance-none py-0 pr-9`}>
          {options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
        <ChevronRightIcon aria-hidden="true" width={16} height={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rotate-90 text-muted" />
      </div>
    </div>
  );
}

/** A filter form that reloads the page with the filters in the address, so a view can be shared and bookmarked. */
export async function FilterForm({ children, clear }: { children: ReactNode; clear: string }) {
  const { t } = await getI18n();
  return (
    <form method="get" className={`mb-5 grid gap-3 p-4 sm:grid-cols-2 lg:flex lg:items-end lg:gap-3 ${CARD}`}>
      {children}
      <div className="flex items-end gap-3 sm:col-span-2 lg:col-span-1">
        <button type="submit" className="h-11 w-28 rounded-lg bg-brand text-sm font-semibold text-on-brand transition-colors hover:bg-brand-strong">
          {t.common.filter}
        </button>
        <Link href={clear} className="inline-flex h-11 w-28 items-center justify-center rounded-lg border border-line-strong text-sm font-medium text-muted transition-colors hover:bg-raised hover:text-ink">
          {t.common.clear}
        </Link>
      </div>
    </form>
  );
}
