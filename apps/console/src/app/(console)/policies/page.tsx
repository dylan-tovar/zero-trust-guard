import type { Metadata } from 'next';
import { Badge, EmptyState, Loaded, Pager } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { RULE_LABELS } from '@/components/rule-label';
import { formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import { RULE_NAMES, type Policy } from '@/server/engine/types';

export const metadata: Metadata = { title: 'Policies' };

export default async function PoliciesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await verifySession();
  const before = positiveInt((await searchParams).before);
  return (
    <>
      <PageHeader title="Policies">Each change is a new version. The newest is the one the engine uses.</PageHeader>
      <Loaded load={() => engine.policies({ ...(before !== undefined && { before }), limit: 10 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>The engine has not published a policy yet.</EmptyState>
          ) : (
            <>
              <ol className="space-y-4">
                {page.items.map((policy, i) => (
                  <PolicyCard key={policy.version} policy={policy} active={i === 0 && before === undefined} />
                ))}
              </ol>
              <Pager
                {...(page.nextBefore !== undefined && { older: `/policies${query({ before: page.nextBefore })}` })}
                {...(before !== undefined && { newest: '/policies' })}
              />
            </>
          )
        }
      </Loaded>
    </>
  );
}

function PolicyCard({ policy, active }: { policy: Policy; active: boolean }) {
  return (
    <li className="@container rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold">Version {policy.version}</h2>
        {active ? <Badge tone="ok">Active</Badge> : null}
        <span className="text-sm text-muted">
          {formatTime(policy.createdAt)} · {policy.author}
        </span>
      </div>
      {policy.reason ? <p className="mt-1 text-sm text-muted">{policy.reason}</p> : null}
      <div className="mt-4 grid gap-4 @lg:grid-cols-2">
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted">Rules</h3>
          <table className="w-full text-sm">
            <thead className="sr-only">
              <tr>
                <th>Rule</th>
                <th>Points</th>
                <th>Threshold</th>
                <th>Window</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {RULE_NAMES.map((name) => {
                const rule = policy.rules[name];
                return (
                  <tr key={name} className={rule.enabled ? '' : 'text-muted'}>
                    <td className="py-1.5 pr-2">{RULE_LABELS[name]}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{rule.enabled ? `−${rule.points}` : 'off'}</td>
                    <td className="py-1.5 pr-2 tabular-nums">≥ {rule.threshold}</td>
                    <td className="py-1.5 tabular-nums">{rule.windowSeconds} s</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted">Thresholds</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            <dt>Block below</dt>
            <dd className="tabular-nums">{policy.thresholds.blockBelow}</dd>
            <dt>Recovery</dt>
            <dd className="tabular-nums">
              +{policy.thresholds.recoveryPoints} / {policy.thresholds.recoveryIntervalSeconds} s
            </dd>
            <dt>Address block needs</dt>
            <dd className="tabular-nums">
              {policy.thresholds.ipBlockSessions} sessions / {policy.thresholds.ipBlockWindowSeconds} s
            </dd>
            <dt>Address block lasts</dt>
            <dd className="tabular-nums">{policy.thresholds.ipBlockSeconds} s</dd>
            <dt>Session block lasts</dt>
            <dd className="tabular-nums">{policy.thresholds.revocationBlockSeconds} s</dd>
          </dl>
        </section>
      </div>
    </li>
  );
}
