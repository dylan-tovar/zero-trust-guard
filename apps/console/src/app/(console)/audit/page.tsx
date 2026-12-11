import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { verifyAuditAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { ChevronRightIcon, ShieldCheckIcon } from '@/components/icons';
import { Badge, CARD, EmptyState, Field, FilterForm, Loaded, Pager, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { auditTone } from '@/lib/audit-tone';
import { first, formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.audit.title };
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await verifySession();
  const { t } = await getI18n();
  const raw = await searchParams;
  const filter = { action: first(raw.action), actor: first(raw.actor) };
  const before = positiveInt(raw.before);
  return (
    <>
      <PageHeader
        title={t.audit.title}
        actions={
          <ActionForm
            variant="header"
            action={verifyAuditAction}
            csrf={session.csrfToken}
            trigger={
              <>
                <ShieldCheckIcon width={18} height={18} />
                {t.audit.verify}
              </>
            }
            confirm={t.audit.verifyConfirm}
            summary={<p>{t.audit.verifySummary}</p>}
          />
        }
      >
        {t.audit.subtitle}
      </PageHeader>
      <FilterForm clear="/audit">
        <Field label={t.audit.action} name="action" defaultValue={filter.action} placeholder="block_manual" mono />
        <Field label={t.audit.who} name="actor" defaultValue={filter.actor} placeholder="operator:ana" mono />
      </FilterForm>
      <Loaded load={() => engine.audit({ ...filter, ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>{t.audit.empty}</EmptyState>
          ) : (
            <>
              <ul className={`divide-y divide-line ${CARD}`}>
                {page.items.map((record) => (
                  <li key={record.seq} className="grid gap-x-6 gap-y-1 px-6 py-5 text-sm md:grid-cols-[4.5rem_12rem_minmax(0,1fr)]">
                    <span className="font-mono text-muted">#{record.seq}</span>
                    <time dateTime={record.ts} className="font-mono text-muted">
                      {formatTime(record.ts)}
                    </time>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <Badge tone={auditTone(record.action)}>
                          <Untrusted max={60}>{record.action}</Untrusted>
                        </Badge>
                        <span className="text-muted">{t.audit.by}</span>
                        <Untrusted max={80}>{record.actor}</Untrusted>
                      </div>
                      <details className="group mt-2 text-xs">
                        <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1 text-brand [&::-webkit-details-marker]:hidden">
                          {t.audit.content}
                          <ChevronRightIcon aria-hidden="true" width={14} height={14} className="rotate-90 transition-transform group-open:-rotate-90" />
                        </summary>
                        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-canvas p-4 font-mono">
                          {JSON.stringify({ content: record.content, prevHash: record.prevHash, hash: record.hash }, null, 2).slice(0, 4000)}
                        </pre>
                      </details>
                    </div>
                  </li>
                ))}
              </ul>
              <Pager
                {...(page.nextBefore !== undefined && { older: `/audit${query({ ...filter, before: page.nextBefore })}` })}
                {...(before !== undefined && { newest: `/audit${query(filter)}` })}
              />
            </>
          )
        }
      </Loaded>
    </>
  );
}
