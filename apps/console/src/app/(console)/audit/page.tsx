import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { verifyAuditAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { EmptyState, Field, FilterForm, Loaded, Pager, Untrusted } from '@/components/ui';
import { Explainer } from '@/components/explain';
import { PageHeader } from '@/components/page-header';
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
      <PageHeader title={t.audit.title}>{t.audit.subtitle}</PageHeader>
      <Explainer what={t.audit.what} why={t.audit.why} how={t.audit.how} />
      <div className="mb-5">
        <ActionForm
          action={verifyAuditAction}
          csrf={session.csrfToken}
          trigger={t.audit.verify}
          confirm={t.audit.verifyConfirm}
          summary={<p>{t.audit.verifySummary}</p>}
        />
      </div>
      <FilterForm clear="/audit">
        <Field label={t.audit.action} name="action" defaultValue={filter.action} placeholder="block_manual" />
        <Field label={t.audit.who} name="actor" defaultValue={filter.actor} placeholder="operator:ana" />
      </FilterForm>
      <Loaded load={() => engine.audit({ ...filter, ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>{t.audit.empty}</EmptyState>
          ) : (
            <>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                {page.items.map((record) => (
                  <li key={record.seq} className="grid gap-x-6 gap-y-1 px-4 py-3 text-sm md:grid-cols-[4.5rem_11rem_1fr] md:items-start">
                    <span className="tabular-nums text-muted">#{record.seq}</span>
                    <span className="text-muted">{formatTime(record.ts)}</span>
                    <span className="grid min-w-0 gap-1">
                      <span className="flex flex-wrap items-center gap-x-2">
                        <Untrusted max={60}>{record.action}</Untrusted>
                        <span className="text-muted">{t.audit.by}</span>
                        <Untrusted max={80}>{record.actor}</Untrusted>
                      </span>
                      <details className="text-xs">
                        <summary className="inline-flex min-h-11 cursor-pointer items-center text-brand">{t.audit.content}</summary>
                        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-canvas p-3 font-mono">
                          {JSON.stringify({ content: record.content, prevHash: record.prevHash, hash: record.hash }, null, 2).slice(0, 4000)}
                        </pre>
                      </details>
                    </span>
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
