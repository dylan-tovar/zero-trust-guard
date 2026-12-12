import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { unblockAction } from '../../actions';
import { ActionForm } from '@/components/action-form';
import { ScoreGauge } from '@/components/explain';
import { ArrowLeftIcon, ChevronRightIcon } from '@/components/icons';
import { ACTION_TONES } from '@/components/rule-label';
import { Badge, Card, ErrorState, Untrusted } from '@/components/ui';
import { incidentTitle, pointsLabel, sessionJourney, unblockText } from '@/lib/explain';
import { owaspOfIncident } from '@/lib/owasp';
import { OwaspTags } from '@/components/owasp-tags';
import { formatClock, formatRemaining, formatTime } from '@/lib/format';
import { formatDuration } from '@/i18n';
import { verifySession } from '@/server/auth/dal';
import { engine, EngineError } from '@/server/engine/client';
import type { BlockKind, Incident } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.incidents.tab };
}

/** The block that an incident of this kind put in place, if it is still active. */
async function activeBlock(incident: Incident) {
  const target: { kind: BlockKind; value: string } | undefined =
    incident.action === 'block_session' && incident.sid
      ? { kind: 'session', value: incident.sid }
      : incident.action === 'block_ip' && incident.ip
        ? { kind: 'ip', value: incident.ip }
        : incident.action === 'restrict_user' && incident.userId
          ? { kind: 'user', value: incident.userId }
          : undefined;
  if (!target) return undefined;
  return engine.blocks({ limit: 100 }).then(
    (page) => page.items.find((b) => b.kind === target.kind && b.value === target.value),
    () => undefined,
  );
}

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await verifySession();
  const { lang, t } = await getI18n();
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  let incident: Incident;
  try {
    incident = await engine.incident(Number(id));
  } catch (error) {
    if (error instanceof EngineError && error.kind === 'not_found') notFound();
    return <ErrorState error={error} />;
  }
  // Only for the line on the gauge and the sentence under it: without it the incident still shows.
  const blockBelow = await engine.policies({ limit: 1 }).then(
    (page) => page.items[0]?.thresholds.blockBelow,
    () => undefined,
  );
  const block = await activeBlock(incident);
  const { title } = incidentTitle(incident, t);
  const { lost, spanSeconds } = sessionJourney(incident);
  const span = spanSeconds >= 60 ? formatDuration(Math.round(spanSeconds / 60) * 60, lang) : undefined;
  const fell = incident.action === 'block_session' && blockBelow !== undefined && incident.score < blockBelow ? blockBelow : undefined;
  const sessionLevel = incident.action === 'penalize' || incident.action === 'block_session';
  const text = block ? unblockText(block.kind, t) : undefined;

  return (
    <>
      <Link href="/incidents" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-brand">
        <ArrowLeftIcon width={16} height={16} />
        {t.incidents.back.replace(/^←\s*/, '')}
      </Link>
      <header className="mb-7">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-[length:clamp(1.5rem,1.2rem+1vw,2rem)] font-semibold leading-tight tracking-tight text-balance">{title}</h1>
          <Badge tone={ACTION_TONES[incident.action] ?? 'neutral'}>{t.actions[incident.action] ?? incident.action}</Badge>
        </div>
        <p className="mt-1.5 text-[0.9375rem] text-muted">{t.incidents.number(incident.id, formatTime(incident.createdAt))}</p>
        <OwaspTags categories={owaspOfIncident(incident)} t={t} />
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card className="flex flex-wrap items-center gap-x-8 gap-y-5 p-6">
            <ScoreGauge score={incident.score} blockBelow={blockBelow} />
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="text-lg font-semibold">{t.incidents.verdict[incident.action]}</h2>
              <p className="mt-1.5 max-w-prose leading-relaxed text-muted">
                {t.incidents.effect[incident.action]}
                {sessionLevel ? ` ${t.incidents.journey(lost, span, fell)}` : null}
              </p>
            </div>
          </Card>

          {incident.rules.length > 0 ? (
            <Card className="p-6">
              <h2 className="font-semibold">{t.incidents.story}</h2>
              <p className="mt-0.5 text-sm text-muted">{t.incidents.storyIntro}</p>
              <ol className="mt-5">
                {incident.rules.map((hit, i) => (
                  <li key={`${hit.rule}-${hit.at}-${i}`} className={`flex gap-4 ${i < incident.rules.length - 1 ? 'pb-3' : ''}`}>
                    {/* The dot and the line to the next event: the order is part of the story. */}
                    <div aria-hidden="true" className="flex flex-col items-center pt-6">
                      <span className="size-2.5 shrink-0 rounded-full bg-warn-bar" />
                      {i < incident.rules.length - 1 ? <span className="mt-1.5 w-px flex-1 bg-line-strong" /> : null}
                    </div>
                    <div className="min-w-0 flex-1 rounded-xl bg-raised p-4 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{t.stories[hit.rule]?.happened ?? hit.rule}</span>
                          <Badge tone="warn">{pointsLabel(hit.points, t)}</Badge>
                        </div>
                        <time dateTime={hit.at} title={formatTime(hit.at)} className="font-mono text-xs text-muted">
                          {formatClock(hit.at)}
                        </time>
                      </div>
                      <p className="mt-1.5 max-w-prose text-muted">{t.stories[hit.rule]?.why}</p>
                      {hit.detail ? (
                        <details className="group mt-1 text-xs">
                          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-brand [&::-webkit-details-marker]:hidden">
                            {t.common.technical}
                            <ChevronRightIcon width={14} height={14} className="rotate-90 transition-transform group-open:-rotate-90" />
                          </summary>
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-canvas p-3 font-mono">{JSON.stringify(hit.detail, null, 2).slice(0, 4000)}</pre>
                        </details>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          ) : null}
        </div>

        <aside className="min-w-0 space-y-6">
          <Card className="p-5">
            <h2 className="font-semibold">{t.incidents.details}</h2>
            <dl className="mt-4 space-y-4 text-sm">
              <Item label={t.common.session}>{incident.sid ? <Untrusted max={80}>{incident.sid}</Untrusted> : '—'}</Item>
              <Item label={t.common.address}>{incident.ip ? <Untrusted max={45}>{incident.ip}</Untrusted> : '—'}</Item>
              <Item label={t.incidents.user}>{incident.userId ? <Untrusted max={80}>{incident.userId}</Untrusted> : '—'}</Item>
              <Item label={t.incidents.rulesVersion}>v{incident.policyVersion}</Item>
            </dl>
          </Card>

          {block && text ? (
            <Card className="p-5">
              <h2 className="font-semibold">{t.incidents.actionsTitle}</h2>
              <p className="mt-0.5 text-sm text-muted">{t.incidents.blockEnds(formatRemaining(block.expiresAt, Date.now(), lang))}</p>
              <div className="mt-4 space-y-3">
                <ActionForm
                  variant="primary"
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
                <Link
                  href="/blocks"
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-line-strong text-sm font-medium transition-colors hover:border-brand hover:text-brand"
                >
                  {t.incidents.seeBlocks}
                </Link>
              </div>
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}
