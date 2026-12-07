import type { Metadata } from 'next';
import Link from 'next/link';
import { ACTION_LABELS, ACTION_TONES, RULE_LABELS } from '@/components/rule-label';
import { Badge, EmptyState, Field, FilterForm, Loaded, Pager, SelectField, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { first, formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import { INCIDENT_ACTIONS, type IncidentAction } from '@/server/engine/types';

export const metadata: Metadata = { title: 'Incidents' };

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function IncidentsPage({ searchParams }: { searchParams: Params }) {
  await verifySession();
  const raw = await searchParams;
  const action = INCIDENT_ACTIONS.find((a) => a === first(raw.action));
  const filter = { sid: first(raw.sid), ip: first(raw.ip), action, from: first(raw.from), to: first(raw.to) };
  const before = positiveInt(raw.before);

  return (
    <>
      <PageHeader title="Incidents">Sessions the engine penalized or blocked, newest first, with the rules that took points.</PageHeader>
      <FilterForm clear="/incidents">
        <Field label="Session" name="sid" defaultValue={filter.sid} />
        <Field label="Address" name="ip" defaultValue={filter.ip} />
        <SelectField label="Outcome" name="action" value={action} options={[['', 'Any'], ...INCIDENT_ACTIONS.map((a) => [a, ACTION_LABELS[a]] as const)]} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" name="from" type="date" defaultValue={filter.from} />
          <Field label="To" name="to" type="date" defaultValue={filter.to} />
        </div>
      </FilterForm>
      <Loaded load={() => engine.incidents({ ...filter, ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>No incidents match. When the engine penalizes a session, it shows up here.</EmptyState>
          ) : (
            <>
              <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                {page.items.map((incident) => (
                  <li key={incident.id}>
                    <Link href={`/incidents/${incident.id}`} className="grid min-h-11 gap-x-6 gap-y-1 px-4 py-3 hover:bg-canvas md:grid-cols-[11rem_1fr_auto] md:items-center">
                      <span className="text-sm text-muted">{formatTime(incident.createdAt)}</span>
                      <span className="grid min-w-0 gap-1">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          {incident.sid ? <Untrusted max={40}>{incident.sid}</Untrusted> : <span className="text-muted">no session</span>}
                          {incident.ip ? <Untrusted max={45}>{incident.ip}</Untrusted> : null}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {incident.rules.map((hit, i) => (
                            <Badge key={`${hit.rule}-${i}`}>
                              {RULE_LABELS[hit.rule] ?? hit.rule} {hit.points > 0 ? `−${hit.points}` : ''}
                            </Badge>
                          ))}
                        </span>
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="text-sm tabular-nums text-muted">score {incident.score}</span>
                        <Badge tone={ACTION_TONES[incident.action as IncidentAction] ?? 'neutral'}>{ACTION_LABELS[incident.action as IncidentAction] ?? incident.action}</Badge>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pager
                {...(page.nextBefore !== undefined && { older: `/incidents${query({ ...filter, before: page.nextBefore })}` })}
                {...(before !== undefined && { newest: `/incidents${query(filter)}` })}
              />
            </>
          )
        }
      </Loaded>
    </>
  );
}
