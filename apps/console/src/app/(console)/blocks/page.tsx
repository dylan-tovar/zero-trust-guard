import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import Link from 'next/link';
import { unblockAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { Badge, CARD, EmptyState, Loaded, Pager, Untrusted } from '@/components/ui';
import { OwaspTags } from '@/components/owasp-tags';
import { PageHeader } from '@/components/page-header';
import { blockReason, unblockText } from '@/lib/explain';
import { owaspOfBlockReason } from '@/lib/owasp';
import { first, formatAgo, formatRemaining, formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import type { BlockKind } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.blocks.title };
}

type Params = Promise<Record<string, string | string[] | undefined>>;

const KINDS = ['session', 'ip', 'user'] as const;
/** What the tabs count in one read: enough to count, and a full read is shown with a plus. */
const COUNT_WINDOW = 100;

export default async function BlocksPage({ searchParams }: { searchParams: Params }) {
  const session = await verifySession();
  const { lang, t } = await getI18n();
  const raw = await searchParams;
  const kind = KINDS.find((k): k is BlockKind => k === first(raw.kind));
  const before = positiveInt(raw.before);
  const now = Date.now();

  // Only for the numbers on the tabs: without them the list still shows.
  const everything = await engine.blocks({ limit: COUNT_WINDOW }).then(
    (page) => page,
    () => undefined,
  );
  const count = (k?: BlockKind) => {
    if (!everything) return undefined;
    const n = everything.items.filter((b) => !k || b.kind === k).length;
    return everything.nextBefore !== undefined ? `${n}+` : String(n);
  };
  const tabs = [
    { value: undefined, label: t.blocks.tabs.all },
    ...KINDS.map((k) => ({ value: k, label: t.blocks.tabs[k] })),
  ] as const;

  return (
    <>
      <PageHeader
        title={t.blocks.title}
        actions={
          <nav aria-label={t.blocks.kind} className="flex rounded-lg border border-line p-0.5">
            {tabs.map((tab) => (
              <Link
                key={tab.value ?? 'all'}
                href={tab.value ? `/blocks${query({ kind: tab.value })}` : '/blocks'}
                aria-current={tab.value === kind ? 'true' : undefined}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted transition-colors hover:text-ink aria-[current=true]:bg-raised aria-[current=true]:text-ink"
              >
                {tab.label}
                <span className="text-xs tabular-nums text-muted">{count(tab.value)}</span>
              </Link>
            ))}
          </nav>
        }
      >
        {t.blocks.subtitle}
      </PageHeader>

      <Loaded load={() => engine.blocks({ ...(kind && { kind }), ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>{t.blocks.empty}</EmptyState>
          ) : (
            <>
              <section className={`min-w-0 ${CARD}`}>
                <table className="w-full text-left text-sm">
                  <thead className="bg-raised/60 text-xs text-muted [&_th:first-child]:rounded-tl-xl [&_th:last-child]:rounded-tr-xl">
                    <tr>
                      <th scope="col" className="px-5 py-3 font-medium">{t.blocks.table.target}</th>
                      <th scope="col" className="px-3 py-3 font-medium">{t.blocks.table.why}</th>
                      <th scope="col" className="hidden px-3 py-3 font-medium md:table-cell">{t.blocks.table.blocked}</th>
                      <th scope="col" className="hidden px-3 py-3 font-medium sm:table-cell">{t.blocks.table.ends}</th>
                      <th scope="col" className="px-5 py-3">
                        <span className="sr-only">{t.common.actions}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {page.items.map((block) => {
                      const text = unblockText(block.kind, t);
                      const reason = blockReason(block.reason, t);
                      const remaining = formatRemaining(block.expiresAt, now, lang);
                      return (
                        <tr key={block.id} className="align-top transition-colors hover:bg-raised">
                          <td className="px-5 py-4">
                            <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                              <Badge tone={block.kind === 'ip' ? 'danger' : 'warn'}>{text.badge}</Badge>
                              <Untrusted max={45}>{block.value}</Untrusted>
                            </span>
                          </td>
                          <td className="min-w-0 px-3 py-4">
                            {block.incidentId !== null ? (
                              <Link href={`/incidents/${block.incidentId}`} className="font-medium hover:text-brand">
                                {reason ?? <Untrusted max={80}>{block.reason}</Untrusted>}
                              </Link>
                            ) : (
                              <span className="font-medium">{reason ?? <Untrusted max={80}>{block.reason}</Untrusted>}</span>
                            )}
                            <span className="mt-0.5 block text-xs text-muted">
                              {block.source === 'manual' ? `${t.blocks.byHand}${block.operator ? ` · ${block.operator}` : ''}` : t.blocks.byEngine}
                            </span>
                            <OwaspTags categories={block.source === 'engine' ? [owaspOfBlockReason(block.reason)].filter((c) => c !== undefined) : []} t={t} />
                            <span className="mt-1 block text-xs text-muted sm:hidden">{t.blocks.endsIn(remaining)}</span>
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-4 text-muted md:table-cell">
                            <time dateTime={block.createdAt} title={formatTime(block.createdAt)}>
                              {formatAgo(block.createdAt, now, lang)}
                            </time>
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-4 font-semibold tabular-nums sm:table-cell">{remaining}</td>
                          <td className="px-5 py-3 text-right">
                            <div className="flex justify-end">
                              <ActionForm
                                variant="row"
                                action={unblockAction}
                                csrf={session.csrfToken}
                                hidden={{ kind: block.kind, value: block.value }}
                                trigger={text.confirm}
                                confirm={text.confirm}
                                summary={
                                  <p className="text-left">
                                    {text.summary} <Untrusted max={60}>{block.value}</Untrusted>
                                  </p>
                                }
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="border-t border-line px-5 py-3.5 text-xs text-muted">{t.blocks.footer(page.items.length, page.nextBefore !== undefined)}</p>
              </section>
              <Pager
                {...(page.nextBefore !== undefined && { older: `/blocks${query({ kind, before: page.nextBefore })}` })}
                {...(before !== undefined && { newest: `/blocks${query({ kind })}` })}
              />
            </>
          )
        }
      </Loaded>
    </>
  );
}
