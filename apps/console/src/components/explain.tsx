import { getI18n } from '@/i18n/server';
import { env } from '@/server/env';
import type { ReactNode } from 'react';

const scoreTone = (value: number, blockBelow?: number) => (blockBelow !== undefined && value < blockBelow ? 'danger' : value < 100 ? 'warn' : 'ok') as 'danger' | 'warn' | 'ok';
const FILL = { danger: 'fill-danger-bar', warn: 'fill-warn-bar', ok: 'fill-ok-bar' } as const;
const STROKE = { danger: 'stroke-danger-bar', warn: 'stroke-warn-bar', ok: 'stroke-ok-bar' } as const;

/** The trust left in a session, from 0 to 100, with the line below which it is blocked. */
export async function ScoreMeter({ score, blockBelow }: { score: number; blockBelow?: number | undefined }) {
  const { t } = await getI18n();
  const value = Math.min(100, Math.max(0, score));
  const tone = scoreTone(value, blockBelow);
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted">
        <span>
          {t.common.trustScore} <strong className="text-sm font-semibold tabular-nums text-ink">{value}</strong> {t.common.of100}
        </span>
        {blockBelow !== undefined ? <span>{t.common.blockedBelow(blockBelow)}</span> : null}
      </div>
      {/* SVG attributes, not inline styles: the Content-Security-Policy refuses those. */}
      <svg aria-hidden="true" className="block h-2 w-full overflow-hidden rounded-full">
        <rect width="100%" height="100%" className="fill-raised" />
        <rect width={`${value}%`} height="100%" rx="4" className={FILL[tone]} />
        {blockBelow !== undefined ? <rect x={`${blockBelow}%`} width="2" height="100%" className="fill-ink" /> : null}
      </svg>
    </div>
  );
}

const RING = 52;
const CIRCUMFERENCE = 2 * Math.PI * RING;

/** The same score as a ring, for the one place where it is the headline. */
export async function ScoreGauge({ score, blockBelow }: { score: number; blockBelow?: number | undefined }) {
  const { t } = await getI18n();
  const value = Math.min(100, Math.max(0, score));
  const tone = scoreTone(value, blockBelow);
  return (
    <div className="relative size-36 shrink-0" role="img" aria-label={`${t.common.trustScore} ${value} ${t.common.of100}`}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={RING} fill="none" strokeWidth="9" className="stroke-raised" />
        <circle
          cx="60"
          cy="60"
          r={RING}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${(CIRCUMFERENCE * value) / 100} ${CIRCUMFERENCE}`}
          className={STROKE[tone]}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center" aria-hidden="true">
        <span className="text-4xl font-semibold leading-none tabular-nums">{value}</span>
        <span className="mt-1 text-xs text-muted">{t.common.of100}</span>
      </div>
    </div>
  );
}

/** Whether there is a lab to send people to: only where the demo runs. */
export const hasLab = (): boolean => env().LAB_URL !== undefined;

/** What a screen is for, in up to three answers, before any data. Without `how` there is nothing to try. */
export async function Explainer({ what, why, how }: { what: ReactNode; why: ReactNode; how?: ReactNode }) {
  const { t } = await getI18n();
  return (
    <dl className={`mb-6 grid gap-x-8 gap-y-4 rounded-xl border border-line bg-surface/60 p-5 text-sm ${how ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
      {(
        [
          [t.common.what, what],
          [t.common.why, why],
          [t.common.tryIt, how],
        ] as const
      )
        .filter(([, text]) => Boolean(text))
        .map(([term, text]) => (
        <div key={term} className="min-w-0">
          <dt className="font-semibold text-brand">{term}</dt>
          <dd className="mt-1 leading-relaxed text-muted">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export async function LabLink({ children, className }: { children?: ReactNode; className?: string }) {
  const { t } = await getI18n();
  const url = env().LAB_URL;
  if (url === undefined) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={className ?? 'font-medium text-brand underline underline-offset-4 hover:text-brand-strong'}>
      {children ?? t.common.openLab}
    </a>
  );
}
