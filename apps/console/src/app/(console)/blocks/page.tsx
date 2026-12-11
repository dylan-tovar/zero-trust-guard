import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { unblockAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { Badge, EmptyState, FilterForm, Loaded, Pager, SelectField, Untrusted } from '@/components/ui';
import { Explainer, hasLab, LabLink } from '@/components/explain';
import { PageHeader } from '@/components/page-header';
import { first, formatRemaining, formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import type { BlockKind } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.blocks.title };
}

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function BlocksPage({ searchParams }: { searchParams: Params }) {
  const session = await verifySession();
  const { lang, t } = await getI18n();
  const raw = await searchParams;
  const kind = (['session', 'ip', 'user'] as const).find((k): k is BlockKind => k === first(raw.kind));
  const before = positiveInt(raw.before);

  return (
    <>
      <PageHeader title={t.blocks.title}>{t.blocks.subtitle}</PageHeader>
      <Explainer
        what={t.blocks.what}
        why={t.blocks.why}
        how={
          hasLab() && (
            <>
              <LabLink />
              {t.blocks.how}
            </>
          )
        }
      />
      <FilterForm clear="/blocks">
        <SelectField label={t.blocks.kind} name="kind" value={kind} options={[['', t.common.any], ['session', t.blocks.sessions], ['ip', t.blocks.addresses], ['user', t.blocks.users]]} />
      </FilterForm>
      <Loaded load={() => engine.blocks({ ...(kind && { kind }), ...(before !== undefined && { before }), limit: 25 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>{t.blocks.empty}</EmptyState>
          ) : (
            <>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                {page.items.map((block) => {
                  const text = {
                    session: { badge: t.common.session, trigger: t.blocks.unblockSession, confirm: t.blocks.unblock, summary: t.blocks.sessionSummary },
                    ip: { badge: t.common.address, trigger: t.blocks.unblockAddress, confirm: t.blocks.unblock, summary: t.blocks.addressSummary },
                    user: { badge: t.blocks.restrictedUser, trigger: t.blocks.liftRestriction, confirm: t.blocks.lift, summary: t.blocks.userSummary },
                  }[block.kind];
                  return (
                  <li key={block.id} className="grid gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[6rem_1fr_14rem] md:items-start">
                    <span>
                      <Badge tone={block.kind === 'ip' ? 'danger' : 'warn'}>{text.badge}</Badge>
                    </span>
                    <span className="grid min-w-0 gap-1 text-sm">
                      <Untrusted max={80}>{block.value}</Untrusted>
                      <span className="text-muted">
                        {block.source === 'manual' ? `${t.blocks.byHand}${block.operator ? ` · ${block.operator}` : ''}` : t.blocks.byEngine}
                        {' · '}
                        {block.reason === 'score_below_threshold' ? (
                          t.blocks.lowScore
                        ) : block.reason === 'blocked_sessions_from_one_address' ? (
                          t.blocks.manySessions
                        ) : block.reason === 'blocked_sessions_of_one_user' ? (
                          t.blocks.repeatOffender
                        ) : (
                          <Untrusted max={80}>{block.reason}</Untrusted>
                        )}
                      </span>
                    </span>
                    <span className="text-sm text-muted">
                      <span className="block">{t.blocks.since(formatTime(block.createdAt))}</span>
                      <span className="block">{t.blocks.endsIn(formatRemaining(block.expiresAt, Date.now(), lang))}</span>
                    </span>
                    <div className="md:col-span-3">
                      <ActionForm
                        action={unblockAction}
                        csrf={session.csrfToken}
                        hidden={{ kind: block.kind, value: block.value }}
                        trigger={text.trigger}
                        confirm={text.confirm}
                        summary={
                          <p>
                            {text.summary}{' '}
                            <Untrusted max={60}>{block.value}</Untrusted>
                          </p>
                        }
                      />
                    </div>
                  </li>
                  );
                })}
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
