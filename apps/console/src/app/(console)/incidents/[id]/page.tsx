import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ScoreMeter } from '@/components/explain';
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

  return (
    <>
      <Link href="/incidents" className="mb-3 inline-flex min-h-11 items-center text-sm font-medium text-brand hover:underline">
        {t.incidents.back}
      </Link>
      <PageHeader title={headline(incident, t)}>
        {t.incidents.number(incident.id, formatTime(incident.createdAt))}
      </PageHeader>

      <div className="mb-6 max-w-xl rounded-lg border border-line bg-surface p-4">
        <p className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={ACTION_TONES[incident.action] ?? 'neutral'}>{t.actions[incident.action] ?? incident.action}</Badge>
          <span>{t.incidents.outcomes[incident.action]}</span>
        </p>
        {incident.userId && <p className="mb-3 break-all font-mono text-sm">{incident.userId}</p>}
        <ScoreMeter score={incident.score} />
      </div>

      {incident.rules.length > 0 ? (
        <>
          <h2 className="mb-1 text-lg font-semibold">{t.incidents.story}</h2>
          <p className="mb-3 text-sm text-muted">{t.incidents.storyIntro}</p>
          <ol className="mb-6 space-y-3 border-l-2 border-line-strong pl-4">
            {incident.rules.map((hit, i) => (
              <li key={`${hit.rule}-${hit.at}-${i}`} className="rounded-lg border border-line bg-surface p-4 text-sm">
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
