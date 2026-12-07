import type { Metadata } from 'next';
import { Badge, EmptyState, FilterForm, Loaded, Pager, SelectField, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { first, formatRemaining, formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import type { BlockKind } from '@/server/engine/types';

export const metadata: Metadata = { title: 'Active blocks' };

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function BlocksPage({ searchParams }: { searchParams: Params }) {
  await verifySession();
  const raw = await searchParams;
  const kind = (['session', 'ip'] as const).find((k): k is BlockKind => k === first(raw.kind));
  const before = positiveInt(raw.before);

  return (
    <>
      <PageHeader title="Active blocks">Sessions and addresses blocked right now, with the reason and when each block ends.</PageHeader>
      <FilterForm clear="/blocks">
        <SelectField label="Kind" name="kind" value={kind} options={[['', 'Any'], ['session', 'Sessions'], ['ip', 'Addresses']]} />
      </FilterForm>
      <Loaded load={() => engine.blocks({ ...(kind && { kind }), ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>Nothing is blocked right now.</EmptyState>
          ) : (
            <>
              <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                {page.items.map((block) => (
                  <li key={block.id} className="grid gap-x-6 gap-y-1 px-4 py-3 md:grid-cols-[6rem_1fr_14rem] md:items-center">
                    <span>
                      <Badge tone={block.kind === 'ip' ? 'danger' : 'warn'}>{block.kind === 'ip' ? 'Address' : 'Session'}</Badge>
                    </span>
                    <span className="grid min-w-0 gap-1 text-sm">
                      <Untrusted max={80}>{block.value}</Untrusted>
                      <span className="text-muted">
                        {block.source === 'manual' ? `By hand${block.operator ? ` · ${block.operator}` : ''}` : 'By the engine'}
                        {' · '}
                        <Untrusted max={80}>{block.reason}</Untrusted>
                      </span>
                    </span>
                    <span className="text-sm text-muted">
                      <span className="block">since {formatTime(block.createdAt)}</span>
                      <span className="block">ends in {formatRemaining(block.expiresAt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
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
