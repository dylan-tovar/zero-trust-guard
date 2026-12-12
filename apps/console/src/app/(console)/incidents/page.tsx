import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ACTION_TONES } from '@/components/rule-label';
import { DateField } from '@/components/date-field';
import { Badge, CARD, EmptyState, Field, FilterForm, Loaded, Pager, SelectField, TrustBar, Untrusted } from '@/components/ui';
import { OwaspTags } from '@/components/owasp-tags';
import { PageHeader } from '@/components/page-header';
import { incidentTitle } from '@/lib/explain';
import { owaspOfIncident } from '@/lib/owasp';
import { first, formatAgo, formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import { INCIDENT_ACTIONS } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.incidents.title };
}

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function IncidentsPage({ searchParams }: { searchParams: Params }) {
  await verifySession();
  const { lang, t } = await getI18n();
  const raw = await searchParams;
  const action = INCIDENT_ACTIONS.find((a) => a === first(raw.action));
  const filter = { sid: first(raw.sid), ip: first(raw.ip), action, from: first(raw.from), to: first(raw.to) };
  const before = positiveInt(raw.before);
  // Only for colouring the trust bar: without the policy the incidents still show.
  const blockBelow = await engine.policies({ limit: 1 }).then(
    (page) => page.items[0]?.thresholds.blockBelow ?? 20,
    () => 20,
  );
  const now = Date.now();

  return (
    <>
      <PageHeader title={t.incidents.title}>{t.incidents.subtitle}</PageHeader>
      <FilterForm clear="/incidents">
        <Field label={t.common.session} name="sid" defaultValue={filter.sid} placeholder={t.common.sessionId} />
        <Field label={t.common.address} name="ip" defaultValue={filter.ip} placeholder={t.common.ipAddress} />
        <SelectField label={t.incidents.outcome} name="action" value={action} options={[['', t.common.any], ...INCIDENT_ACTIONS.map((a) => [a, t.actions[a]] as const)]} />
        <DateField label={t.incidents.from} name="from" defaultValue={filter.from} lang={lang} placeholder={t.common.datePlaceholder} chooseLabel={t.common.chooseDate} formatHint={t.common.dateHint} />
        <DateField label={t.incidents.to} name="to" defaultValue={filter.to} lang={lang} placeholder={t.common.datePlaceholder} chooseLabel={t.common.chooseDate} formatHint={t.common.dateHint} />
      </FilterForm>
      <Loaded load={() => engine.incidents({ ...filter, ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>{t.incidents.empty}</EmptyState>
          ) : (
            <>
              <section className={`min-w-0 ${CARD}`}>
                <table className="w-full text-left text-sm">
                  <thead className="bg-raised/60 text-xs text-muted [&_th:first-child]:rounded-tl-xl [&_th:last-child]:rounded-tr-xl">
                    <tr>
                      <th scope="col" className="px-5 py-3 font-medium">{t.overview.table.incident}</th>
                      <th scope="col" className="px-3 py-3 font-medium">{t.overview.table.outcome}</th>
                      <th scope="col" className="hidden px-3 py-3 font-medium md:table-cell">{t.overview.table.trust}</th>
                      <th scope="col" className="hidden px-3 py-3 font-medium xl:table-cell">{t.overview.table.session}</th>
                      <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">{t.common.address}</th>
                      <th scope="col" className="hidden px-5 py-3 font-medium sm:table-cell">{t.overview.table.when}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {page.items.map((incident) => {
                      const { title, detail } = incidentTitle(incident, t);
                      const ago = formatAgo(incident.createdAt, now, lang);
                      return (
                        <tr key={incident.id} className="align-top transition-colors hover:bg-raised">
                          <td className="min-w-0 px-5 py-4">
                            <Link href={`/incidents/${incident.id}`} className="block font-medium hover:text-brand">
                              {title}
                            </Link>
                            <span className="mt-0.5 block max-w-prose text-xs text-muted">{detail}</span>
                            <OwaspTags categories={owaspOfIncident(incident)} t={t} />
                            <time dateTime={incident.createdAt} className="mt-1 block text-xs text-muted sm:hidden">
                              {ago}
                            </time>
                          </td>
                          <td className="px-3 py-4">
                            <Badge tone={ACTION_TONES[incident.action] ?? 'neutral'}>{t.actions[incident.action] ?? incident.action}</Badge>
                          </td>
                          <td className="hidden px-3 py-4 md:table-cell">
                            <TrustBar score={incident.score} blockBelow={blockBelow} />
                          </td>
                          <td className="hidden px-3 py-4 xl:table-cell">{incident.sid ? <Untrusted max={13}>{incident.sid}</Untrusted> : '—'}</td>
                          <td className="hidden px-3 py-4 lg:table-cell">{incident.ip ? <Untrusted max={45}>{incident.ip}</Untrusted> : '—'}</td>
                          <td className="hidden whitespace-nowrap px-5 py-4 text-muted sm:table-cell">
                            <time dateTime={incident.createdAt} title={formatTime(incident.createdAt)}>
                              {ago}
                            </time>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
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
