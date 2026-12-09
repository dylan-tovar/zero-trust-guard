import { getI18n } from '@/i18n/server';
import type { ReactNode } from 'react';

const LAB_URL = 'http://localhost:3000/lab';

/** The trust left in a session, from 0 to 100, with the line below which it is blocked. */
export async function ScoreMeter({ score, blockBelow }: { score: number; blockBelow?: number | undefined }) {
  const { t } = await getI18n();
  const value = Math.min(100, Math.max(0, score));
  const blocked = blockBelow !== undefined && value < blockBelow;
  return (
    <div className="min-w-0">
      <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-xs text-muted">
        <span>
          {t.common.trustScore} <strong className="text-sm tabular-nums text-ink">{value}</strong> {t.common.of100}
        </span>
        {blockBelow !== undefined ? <span>{t.common.blockedBelow(blockBelow)}</span> : null}
      </div>
      {/* SVG attributes, not inline styles: the Content-Security-Policy refuses those. */}
      <svg aria-hidden="true" className="block h-3 w-full overflow-hidden rounded-full">
        <rect width="100%" height="100%" className="fill-line" />
        <rect width={`${value}%`} height="100%" className={blocked ? 'fill-danger' : value < 100 ? 'fill-warn' : 'fill-ok'} />
        {blockBelow !== undefined ? <rect x={`${blockBelow}%`} width="2" height="100%" className="fill-ink" /> : null}
      </svg>
    </div>
  );
}

/** What a screen is for, in three answers, before any data. */
export async function Explainer({ what, why, how }: { what: ReactNode; why: ReactNode; how: ReactNode }) {
  const { t } = await getI18n();
  return (
    <dl className="mb-6 grid gap-4 border-l-4 border-brand bg-surface p-4 text-sm md:grid-cols-3">
      {(
        [
          [t.common.what, what],
          [t.common.why, why],
          [t.common.tryIt, how],
        ] as const
      ).map(([term, text]) => (
        <div key={term} className="min-w-0">
          <dt className="font-semibold">{term}</dt>
          <dd className="mt-1 text-muted">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export async function LabLink({ children }: { children?: ReactNode }) {
  const { t } = await getI18n();
  return (
    <a href={LAB_URL} target="_blank" rel="noreferrer" className="font-medium text-brand underline">
      {children ?? t.common.openLab}
    </a>
  );
}
