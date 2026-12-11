import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { unblockAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { hasLab, LabLink } from '@/components/explain';
import { IncidentsChart, type HeatView } from '@/components/incidents-chart';
import { ChevronRightIcon } from '@/components/icons';
import { PageHeader } from '@/components/page-header';
import { ACTION_TONES } from '@/components/rule-label';
import { Badge, Card, CARD, EmptyState, Loaded, Untrusted } from '@/components/ui';
import { blockReason, headline, unblockText } from '@/lib/explain';
import { hourlyCounts, weekdayHourGrid } from '@/lib/incident-stats';
import { formatRemaining, formatTime } from '@/lib/format';
import { formatDuration } from '@/i18n';
import { getI18n } from '@/i18n/server';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import { RULE_NAMES } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.nav.overview };
}

const STEPS = ['request', 'guard', 'score', 'block'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
/** What the dashboard reads in one go: enough to count, small enough to stay quick. */
const WINDOW = 100;
/** The engine's largest page of incidents: the chart is drawn from it. */
const INCIDENT_WINDOW = 200;
const HOUR_MS = 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, '0');

function Kpi({ label, value, detail, tone }: { label: string; value: ReactNode; detail: ReactNode; tone?: 'danger' | 'warn' }) {
  return (
    <Card className="min-w-0 p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-2 text-4xl font-semibold leading-none tracking-tight tabular-nums ${tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : ''}`}>{value}</p>
      <p className="mt-3 text-xs leading-relaxed text-muted">{detail}</p>
    </Card>
  );
}

export default async function OverviewPage() {
  const session = await verifySession();
  const { lang, t } = await getI18n();
  const k = t.overview.kpi;
  const c = t.overview.chart;
  return (
    <>
      <PageHeader title={t.overview.heading}>{t.overview.headingSubtitle}</PageHeader>

      <Loaded load={() => Promise.all([engine.incidents({ limit: INCIDENT_WINDOW }), engine.blocks({ limit: WINDOW }), engine.policies({ limit: 1 })])}>
        {([incidents, blocks, policies]) => {
          const policy = policies.items[0];
          const since = Date.now() - DAY_MS;
          const recent = incidents.items.filter((i) => new Date(i.createdAt).getTime() >= since);
          const penalized = recent.filter((i) => i.action === 'penalize').length;
          // A full window means there may be more than we counted: say so with a plus.
          const dayCount = incidents.nextBefore !== undefined && recent.length === incidents.items.length ? k.atLeast(String(recent.length)) : String(recent.length);
          const blockCount = blocks.nextBefore !== undefined ? k.atLeast(String(blocks.items.length)) : String(blocks.items.length);
          const by = (kind: string) => blocks.items.filter((b) => b.kind === kind).length;

          const now = Date.now();
          const hourly = hourlyCounts(incidents.items, now);
          const windowStart = Math.floor(now / HOUR_MS) * HOUR_MS + HOUR_MS - 24 * HOUR_MS;
          const hourLabels = hourly.map((_, i) => pad(new Date(windowStart + i * HOUR_MS).getUTCHours()));
          const hourlyTitles = hourly.map((n, i) => c.cell('', hourLabels[i]!, n).trim());
          const heatView = (days: number): HeatView => {
            const { grid, max, total } = weekdayHourGrid(incidents.items, now, days);
            let busiest = '';
            grid.forEach((row, d) =>
              row.forEach((n, h) => {
                if (n === max && busiest === '' && max > 0) busiest = c.busiest(`${c.days[d]} ${pad(h)}:00`);
              }),
            );
            return { grid, max, total, busiest, titles: grid.map((row, d) => row.map((n, h) => c.cell(c.days[d]!, pad(h), n))) };
          };
          const outcomes = (['block_session', 'penalize', 'block_ip', 'restrict_user'] as const).map((action) => ({ action, count: recent.filter((i) => i.action === action).length }));
          const outcomeMax = Math.max(1, ...outcomes.map((o) => o.count));
          const review = blocks.items.filter((b) => b.source === 'engine' && new Date(b.createdAt).getTime() >= since);
          return (
            <>
              <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label={k.blocks} value={blockCount} tone={blocks.items.length > 0 ? 'danger' : undefined} detail={k.blocksDetail(by('session'), by('ip'), by('user'))} />
                <Kpi label={k.incidents} value={dayCount} tone={recent.length > penalized ? 'danger' : recent.length > 0 ? 'warn' : undefined} detail={k.incidentsDetail(penalized, recent.length - penalized)} />
                {policy ? (
                  <>
                    <Kpi
                      label={k.threshold}
                      value={`< ${policy.thresholds.blockBelow}`}
                      detail={k.thresholdDetail(policy.thresholds.recoveryPoints, formatDuration(policy.thresholds.recoveryIntervalSeconds, lang))}
                    />
                    <Kpi label={k.rules} value={`v${policy.version}`} detail={k.rulesDetail(policy.author)} />
                  </>
                ) : null}
              </div>

              <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <Card className="min-w-0 p-5">
                  <IncidentsChart
                    hourly={hourly}
                    hourLabels={hourLabels}
                    hourlyTitles={hourlyTitles}
                    heat={{ 7: heatView(7), 30: heatView(30) }}
                    labels={{
                      title: c.title,
                      hourlySub: c.hourlySub,
                      heatSub: c.heatSub,
                      hourly: c.hourly,
                      heatmap: c.heatmap,
                      range7: c.range7,
                      range30: c.range30,
                      view: c.view,
                      range: c.range,
                      fewer: c.fewer,
                      more: c.more,
                      empty: c.empty,
                      basedOn: c.basedOn(incidents.items.length),
                      days: [...c.days],
                    }}
                  />
                </Card>
                <Card className="min-w-0 p-5">
                  <h2 className="font-semibold">{t.overview.outcomes.title}</h2>
                  <p className="mt-0.5 text-sm text-muted">{t.overview.outcomes.subtitle}</p>
                  <ul className="mt-5 space-y-4">
                    {outcomes.map(({ action, count }) => (
                      <li key={action}>
                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                          <span>{t.actions[action]}</span>
                          <strong className="tabular-nums">{count}</strong>
                        </div>
                        <svg aria-hidden="true" className="block h-1.5 w-full overflow-hidden rounded-full">
                          <rect width="100%" height="100%" className="fill-raised" />
                          <rect width={`${(count / outcomeMax) * 100}%`} height="100%" className={ACTION_TONES[action] === 'warn' ? 'fill-warn-bar' : 'fill-danger-bar'} />
                        </svg>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>

              <section aria-labelledby="needs-review" className={`mb-6 min-w-0 ${CARD}`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div className="min-w-0">
                    <h2 id="needs-review" className="font-semibold">
                      {t.overview.review.title}
                    </h2>
                    <p className="mt-0.5 text-sm text-muted">{t.overview.review.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {review.length > 0 ? <Badge tone="warn">{t.overview.review.count(review.length)}</Badge> : null}
                    <Link href="/blocks" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand hover:text-brand-strong">
                      {t.overview.review.allBlocks}
                      <ChevronRightIcon width={16} height={16} />
                    </Link>
                  </div>
                </div>
                {review.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-muted">{t.overview.review.empty}</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {review.slice(0, 3).map((block) => {
                      const text = unblockText(block.kind, t);
                      return (
                        <li key={block.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
                          <div className="grid min-w-0 gap-1.5 text-sm">
                            <span className="flex flex-wrap items-center gap-2">
                              <Badge tone={block.kind === 'ip' ? 'danger' : 'warn'}>{text.badge}</Badge>
                              <Untrusted max={45}>{block.value}</Untrusted>
                            </span>
                            <span>{blockReason(block.reason, t) ?? <Untrusted max={80}>{block.reason}</Untrusted>}</span>
                            <span className="text-xs text-muted">{t.blocks.endsIn(formatRemaining(block.expiresAt, Date.now(), lang))}</span>
                          </div>
                          <ActionForm
                            action={unblockAction}
                            csrf={session.csrfToken}
                            hidden={{ kind: block.kind, value: block.value }}
                            trigger={text.trigger}
                            confirm={text.confirm}
                            summary={
                              <p>
                                {text.summary} <Untrusted max={60}>{block.value}</Untrusted>
                              </p>
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section aria-labelledby="recent-incidents" className={`mb-10 min-w-0 ${CARD}`}>
                  <div className="flex items-center justify-between border-b border-line px-5 py-4">
                    <h2 id="recent-incidents" className="font-semibold">
                      {t.overview.recent}
                    </h2>
                    <Link href="/incidents" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand hover:text-brand-strong">
                      {t.overview.viewAll}
                      <ChevronRightIcon width={16} height={16} />
                    </Link>
                  </div>
                  {incidents.items.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-muted">{t.overview.recentEmpty}</p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {incidents.items.slice(0, 6).map((incident) => (
                        <li key={incident.id}>
                          <Link href={`/incidents/${incident.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-5 py-3.5 transition-colors hover:bg-raised">
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium">{headline(incident, t)}</span>
                              <span className="mt-0.5 block text-xs text-muted">
                                {formatTime(incident.createdAt)}
                                {incident.sid ? (
                                  <>
                                    {' · '}
                                    <Untrusted max={13}>{incident.sid}</Untrusted>
                                  </>
                                ) : null}
                              </span>
                            </span>
                            <Badge tone={ACTION_TONES[incident.action] ?? 'neutral'}>{t.actions[incident.action] ?? incident.action}</Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
              </section>

              <section aria-labelledby="how-it-works" className="mb-10">
                <h2 id="how-it-works" className="text-lg font-semibold">
                  {t.overview.howTitle}
                </h2>
                <p className="mb-5 mt-1 max-w-prose text-sm leading-relaxed text-muted">{t.overview.subtitle}</p>
                {/* A real sequence: each step hands over to the next, so they are numbered and joined by a line. */}
                <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0">
                  {STEPS.map((step, i) => (
                    <li key={step} className="relative min-w-0 lg:pr-6">
                      <span className="relative z-10 grid size-8 place-items-center rounded-full border border-line-strong bg-raised text-sm font-semibold text-brand">{i + 1}</span>
                      {i < STEPS.length - 1 ? <span aria-hidden="true" className="absolute left-10 right-2 top-4 hidden h-px bg-line-strong lg:block" /> : null}
                      <h3 className="mt-3 text-sm font-semibold">{t.overview.steps[step].title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-muted">{t.overview.steps[step].text}</p>
                    </li>
                  ))}
                </ol>
              </section>

              <section aria-labelledby="rule-costs">
                <h2 id="rule-costs" className="text-lg font-semibold">
                  {t.overview.costs}
                </h2>
                {policy ? (
                  <>
                    <p className="mb-4 mt-1 max-w-prose text-sm leading-relaxed text-muted">
                      {t.overview.costsIntro(policy.thresholds.blockBelow, policy.thresholds.recoveryPoints, formatDuration(policy.thresholds.recoveryIntervalSeconds, lang))}
                    </p>
                    <ul className={`divide-y divide-line overflow-hidden ${CARD}`}>
                      {RULE_NAMES.map((name) => {
                        const rule = policy.rules[name];
                        if (!rule?.enabled) return null;
                        return (
                          <li key={name} className="grid gap-x-6 gap-y-2 px-5 py-4 text-sm md:grid-cols-[minmax(0,1fr)_9rem] md:items-center">
                            <div className="min-w-0">
                              <h3 className="font-semibold">{t.rules[name]}</h3>
                              <p className="mt-0.5">{t.stories[name].happened}.</p>
                              <p className="mt-0.5 leading-relaxed text-muted">{t.stories[name].why}</p>
                            </div>
                            <p className="md:text-right">
                              <strong className="text-xl font-semibold tabular-nums text-danger">−{rule.points}</strong> <span className="text-muted">{t.overview.points}</span>
                              <span className="mt-0.5 block text-xs text-muted">{t.overview.atMost(formatDuration(rule.windowSeconds, lang))}</span>
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ) : (
                  <div className="mt-3">
                    <EmptyState>{t.overview.noRules}</EmptyState>
                  </div>
                )}
              </section>

              {hasLab() && (
                <p className="mt-8 text-sm text-muted">
                  <LabLink>{t.overview.lab}</LabLink>
                  {t.overview.then}{' '}
                  <Link href="/incidents" className="font-medium text-brand underline underline-offset-4 hover:text-brand-strong">
                    {t.nav.incidents}
                  </Link>
                  .
                </p>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}
