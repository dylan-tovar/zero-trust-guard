import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ACTION_LABELS, ACTION_TONES, RULE_LABELS } from '@/components/rule-label';
import { Badge, ErrorState, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { formatTime } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine, EngineError } from '@/server/engine/client';
import type { Incident } from '@/server/engine/types';

export const metadata: Metadata = { title: 'Incident' };

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  await verifySession();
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
        ← All incidents
      </Link>
      <PageHeader title={`Incident ${incident.id}`}>{formatTime(incident.createdAt)}</PageHeader>
      <dl className="mb-6 grid gap-x-8 gap-y-3 rounded-lg border border-line bg-surface p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Item label="Outcome">
          <Badge tone={ACTION_TONES[incident.action] ?? 'neutral'}>{ACTION_LABELS[incident.action] ?? incident.action}</Badge>
        </Item>
        <Item label="Score after">{incident.score}</Item>
        <Item label="Session">{incident.sid ? <Untrusted max={80}>{incident.sid}</Untrusted> : '—'}</Item>
        <Item label="Address">{incident.ip ? <Untrusted max={45}>{incident.ip}</Untrusted> : '—'}</Item>
        <Item label="Policy version">{incident.policyVersion}</Item>
      </dl>

      <h2 className="mb-2 text-sm font-semibold">Rules that took points</h2>
      <ol className="space-y-3">
        {incident.rules.map((hit, i) => (
          <li key={`${hit.rule}-${hit.at}-${i}`} className="rounded-lg border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{RULE_LABELS[hit.rule] ?? hit.rule}</span>
              <Badge tone="warn">{hit.points > 0 ? `−${hit.points} points` : 'no points'}</Badge>
              <span className="text-muted">{formatTime(hit.at)}</span>
            </div>
            {hit.detail ? (
              <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-canvas p-3 font-mono text-xs">
                {JSON.stringify(hit.detail, null, 2).slice(0, 4000)}
              </pre>
            ) : null}
          </li>
        ))}
      </ol>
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
