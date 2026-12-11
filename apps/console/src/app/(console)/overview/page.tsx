import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { hasLab, LabLink } from '@/components/explain';
import { ChevronRightIcon } from '@/components/icons';
import { PageHeader } from '@/components/page-header';
import { ACTION_TONES } from '@/components/rule-label';
import { Badge, Card, CARD, EmptyState, Loaded, Untrusted } from '@/components/ui';
import { headline } from '@/lib/explain';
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
  await verifySession();
  const { lang, t } = await getI18n();
  const k = t.overview.kpi;
  return (
    <>
      <PageHeader title={t.overview.heading}>{t.overview.headingSubtitle}</PageHeader>

      <Loaded load={() => Promise.all([engine.incidents({ limit: WINDOW }), engine.blocks({ limit: WINDOW }), engine.policies({ limit: 1 })])}>
        {([incidents, blocks, policies]) => {
          const policy = policies.items[0];
          const since = Date.now() - DAY_MS;
          const recent = incidents.items.filter((i) => new Date(i.createdAt).getTime() >= since);
          const penalized = recent.filter((i) => i.action === 'penalize').length;
          // A full window means there may be more than we counted: say so with a plus.
          const dayCount = incidents.nextBefore !== undefined && recent.length === incidents.items.length ? k.atLeast(String(recent.length)) : String(recent.length);
          const blockCount = blocks.nextBefore !== undefined ? k.atLeast(String(blocks.items.length)) : String(blocks.items.length);
          const by = (kind: string) => blocks.items.filter((b) => b.kind === kind).length;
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

              <div className="mb-10 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <section aria-labelledby="recent-incidents" className={`min-w-0 ${CARD}`}>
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

                <section aria-labelledby="latest-blocks" className={`min-w-0 ${CARD}`}>
                  <div className="flex items-center justify-between border-b border-line px-5 py-4">
                    <h2 id="latest-blocks" className="font-semibold">
                      {t.overview.latestBlocks}
                    </h2>
                    <Link href="/blocks" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand hover:text-brand-strong">
                      {t.overview.viewAll}
                      <ChevronRightIcon width={16} height={16} />
                    </Link>
                  </div>
                  {blocks.items.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-muted">{t.overview.blocksEmpty}</p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {blocks.items.slice(0, 6).map((block) => (
                        <li key={block.id} className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm">
                          <span className="min-w-0">
                            <Untrusted max={40}>{block.value}</Untrusted>
                            <span className="mt-0.5 block text-xs text-muted">{t.blocks.endsIn(formatRemaining(block.expiresAt, Date.now(), lang))}</span>
                          </span>
                          <Badge tone={block.kind === 'ip' ? 'danger' : 'warn'}>{block.kind === 'session' ? t.common.session : block.kind === 'ip' ? t.common.address : t.blocks.restrictedUser}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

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
