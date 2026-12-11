import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Explainer, hasLab, LabLink, ScoreMeter } from '@/components/explain';
import { ACTION_TONES } from '@/components/rule-label';
import { Badge, EmptyState, Field, FilterForm, Loaded, Pager, SelectField, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { headline, latestHits, pointsLabel } from '@/lib/explain';
import { first, formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import { INCIDENT_ACTIONS } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.incidents.title };
}

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function IncidentsPage({ searchParams }: { searchParams: Params }) {
  await verifySession();
  const { t } = await getI18n();
  const raw = await searchParams;
  const action = INCIDENT_ACTIONS.find((a) => a === first(raw.action));
  const filter = { sid: first(raw.sid), ip: first(raw.ip), action, from: first(raw.from), to: first(raw.to) };
  const before = positiveInt(raw.before);
  // Only for drawing the line on the meter: without it the incidents still show.
  const blockBelow = await engine.policies({ limit: 1 }).then(
    (page) => page.items[0]?.thresholds.blockBelow,
    () => undefined,
  );

  return (
    <>
      <PageHeader title={t.incidents.title}>{t.incidents.subtitle}</PageHeader>
      <Explainer
        what={t.incidents.what}
        why={t.incidents.why}
        how={
          hasLab() && (
            <>
              <LabLink />
              {t.incidents.how}
            </>
          )
        }
      />
      <FilterForm clear="/incidents">
        <Field label={t.common.session} name="sid" defaultValue={filter.sid} />
        <Field label={t.common.address} name="ip" defaultValue={filter.ip} />
        <SelectField label={t.incidents.outcome} name="action" value={action} options={[['', t.common.any], ...INCIDENT_ACTIONS.map((a) => [a, t.actions[a]] as const)]} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t.incidents.from} name="from" type="date" defaultValue={filter.from} />
          <Field label={t.incidents.to} name="to" type="date" defaultValue={filter.to} />
        </div>
      </FilterForm>
      <Loaded load={() => engine.incidents({ ...filter, ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>{t.incidents.empty}</EmptyState>
          ) : (
            <>
              <ul className="space-y-3">
                {page.items.map((incident) => (
                  <li key={incident.id}>
                    <Link href={`/incidents/${incident.id}`} className="block rounded-xl border border-line bg-surface shadow-card p-5 transition-colors hover:border-brand/60 hover:bg-raised">
                      <span className="flex flex-wrap items-start justify-between gap-2">
                        <span className="min-w-0 font-semibold">{headline(incident, t)}</span>
                        <Badge tone={ACTION_TONES[incident.action] ?? 'neutral'}>{t.actions[incident.action] ?? incident.action}</Badge>
                      </span>
                      {latestHits(incident.rules).map((hit) => (
                        <span key={hit.rule} className="mt-1 block max-w-prose text-sm text-muted">
                          <strong className="text-danger">{pointsLabel(hit.points, t)}.</strong> {t.stories[hit.rule]?.why}
                        </span>
                      ))}
                      <span className="mt-3 block max-w-md">
                        <ScoreMeter score={incident.score} blockBelow={blockBelow} />
                      </span>
                      <span className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                        <span>{formatTime(incident.createdAt)}</span>
                        {incident.sid ? (
                          <span>
                            {t.common.session} <Untrusted max={13}>{incident.sid}</Untrusted>
                          </span>
                        ) : null}
                        {incident.ip ? (
                          <span>
                            {t.common.address} <Untrusted max={45}>{incident.ip}</Untrusted>
                          </span>
                        ) : null}
                        <span className="font-medium text-brand">{t.incidents.full}</span>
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
