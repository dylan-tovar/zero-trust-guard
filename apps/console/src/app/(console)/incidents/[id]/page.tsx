import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ScoreGauge } from '@/components/explain';
import { ArrowLeftIcon } from '@/components/icons';
import { ACTION_TONES } from '@/components/rule-label';
import { Badge, ErrorState, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { headline, pointsLabel } from '@/lib/explain';
import { formatTime } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine, EngineError } from '@/server/engine/client';
import type { Incident } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.incidents.tab };
}

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  await verifySession();
  const { t } = await getI18n();
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  let incident: Incident;
  try {
    incident = await engine.incident(Number(id));
  } catch (error) {
    if (error instanceof EngineError && error.kind === 'not_found') notFound();
    return <ErrorState error={error} />;
  }
  // Only for the line on the gauge: without it the incident still shows.
  const blockBelow = await engine.policies({ limit: 1 }).then(
    (page) => page.items[0]?.thresholds.blockBelow,
    () => undefined,
  );

  return (
    <>
      <Link href="/incidents" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-brand">
        <ArrowLeftIcon width={16} height={16} />
        {t.incidents.back.replace(/^←\s*/, '')}
      </Link>
      <PageHeader title={headline(incident, t)}>
        {t.incidents.number(incident.id, formatTime(incident.createdAt))}
      </PageHeader>

      <div className="mb-8 flex flex-wrap items-center gap-x-8 gap-y-5 rounded-xl border border-line bg-surface p-5 shadow-card">
        <ScoreGauge score={incident.score} blockBelow={blockBelow} />
        <div className="min-w-0 flex-1 basis-64">
          <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={ACTION_TONES[incident.action] ?? 'neutral'}>{t.actions[incident.action] ?? incident.action}</Badge>
          </p>
          <p className="max-w-prose leading-relaxed">{t.incidents.outcomes[incident.action]}</p>
          {incident.userId && <p className="mt-3 break-all font-mono text-sm text-muted">{incident.userId}</p>}
          {blockBelow !== undefined ? <p className="mt-3 text-xs text-muted">{t.common.blockedBelow(blockBelow)}</p> : null}
        </div>
      </div>

      {incident.rules.length > 0 ? (
        <>
          <h2 className="mb-1 text-lg font-semibold">{t.incidents.story}</h2>
          <p className="mb-3 text-sm text-muted">{t.incidents.storyIntro}</p>
          <ol className="mb-6 space-y-3 border-l-2 border-line-strong pl-4">
            {incident.rules.map((hit, i) => (
              <li key={`${hit.rule}-${hit.at}-${i}`} className="rounded-xl border border-line bg-surface shadow-card p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t.stories[hit.rule]?.happened ?? hit.rule}</span>
                  <Badge tone="warn">{pointsLabel(hit.points, t)}</Badge>
                </div>
                <p className="mt-1 max-w-prose text-muted">{t.stories[hit.rule]?.why}</p>
                <p className="mt-1 text-xs text-muted">{formatTime(hit.at)}</p>
                {hit.detail ? (
                  <details className="text-xs">
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-brand">{t.common.technical}</summary>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-canvas p-3 font-mono">{JSON.stringify(hit.detail, null, 2).slice(0, 4000)}</pre>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        </>
      ) : null}

      <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
        <Item label={t.common.session}>{incident.sid ? <Untrusted max={80}>{incident.sid}</Untrusted> : '—'}</Item>
        <Item label={t.common.address}>{incident.ip ? <Untrusted max={45}>{incident.ip}</Untrusted> : '—'}</Item>
        <Item label={t.incidents.rulesVersion}>{incident.policyVersion}</Item>
      </dl>
    </>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
