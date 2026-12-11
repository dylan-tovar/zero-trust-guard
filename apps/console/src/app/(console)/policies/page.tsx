import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { publishPolicyAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { Badge, EmptyState, Loaded, Pager } from '@/components/ui';
import { FIELD } from '@/components/field-class';
import { Explainer, hasLab } from '@/components/explain';
import { PageHeader } from '@/components/page-header';
import { formatDuration } from '@/i18n';
import { formatTime, positiveInt, query } from '@/lib/format';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import { RULE_FIELDS, THRESHOLD_FIELDS } from '@/server/operations';
import { RULE_NAMES, type Policy } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.policies.title };
}

export default async function PoliciesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await verifySession();
  const { t } = await getI18n();
  const before = positiveInt((await searchParams).before);
  return (
    <>
      <PageHeader title={t.policies.title}>{t.policies.subtitle}</PageHeader>
      <Explainer what={t.policies.what} why={t.policies.why} how={hasLab() && t.policies.how} />
      <Loaded load={() => engine.policies({ ...(before !== undefined && { before }), limit: 10 })}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState>{t.policies.empty}</EmptyState>
          ) : (
            <>
              <ol className="space-y-4">
                {page.items.map((policy, i) => (
                  <PolicyCard key={policy.version} policy={policy} active={i === 0 && before === undefined} csrf={session.csrfToken} />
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

async function PolicyCard({ policy, active, csrf }: { policy: Policy; active: boolean; csrf: string }) {
  const { lang, t } = await getI18n();
  return (
    <li className="@container rounded-xl border border-line bg-surface shadow-card p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold">{t.policies.version(policy.version)}</h2>
        {active ? <Badge tone="ok">{t.policies.active}</Badge> : null}
        <span className="text-sm text-muted">
          {formatTime(policy.createdAt)} · {policy.author}
        </span>
      </div>
      {policy.reason ? <p className="mt-1 text-sm text-muted">{policy.reason}</p> : null}
      <div className="mt-4 grid gap-4 @lg:grid-cols-2">
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted">{t.policies.rules}</h3>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th>{t.policies.rule}</th>
                <th>{t.policies.costs}</th>
                <th>{t.policies.after}</th>
                <th>{t.policies.within}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {RULE_NAMES.map((name) => {
                const rule = policy.rules[name];
                return (
                  <tr key={name} className={rule.enabled ? '' : 'text-muted'}>
                    <td className="py-1.5 pr-2">{t.rules[name]}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{rule.enabled ? `−${rule.points}` : t.policies.off}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{rule.threshold}×</td>
                    <td className="py-1.5 tabular-nums">{formatDuration(rule.windowSeconds, lang)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted">{t.policies.blocking}</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            <dt>{t.policies.blockedBelow}</dt>
            <dd className="tabular-nums">{policy.thresholds.blockBelow}</dd>
            <dt>{t.policies.earnedBack}</dt>
            <dd className="tabular-nums">
              {t.policies.every(policy.thresholds.recoveryPoints, formatDuration(policy.thresholds.recoveryIntervalSeconds, lang))}
            </dd>
            <dt>{t.policies.addressAfter}</dt>
            <dd className="tabular-nums">
              {t.policies.addressRule(
                policy.thresholds.ipBlockSessions,
                formatDuration(policy.thresholds.ipBlockWindowSeconds, lang),
                policy.thresholds.ipBlockMinShare,
              )}
            </dd>
            <dt>{t.policies.addressLasts}</dt>
            <dd className="tabular-nums">{formatDuration(policy.thresholds.ipBlockSeconds, lang)}</dd>
            <dt>{t.policies.sessionLasts}</dt>
            <dd className="tabular-nums">{formatDuration(policy.thresholds.revocationBlockSeconds, lang)}</dd>
          </dl>
        </section>
      </div>
      {active ? (
        <div className="mt-4">
          <ActionForm
            action={publishPolicyAction}
            csrf={csrf}
            hidden={{ baseVersion: String(policy.version) }}
            trigger={t.policies.edit}
            confirm={t.policies.publish(policy.version + 1)}
            summary={<p>{t.policies.publishSummary(policy.version + 1)}</p>}
          >
            <PolicyFields policy={policy} />
          </ActionForm>
        </div>
      ) : null}
    </li>
  );
}

const number = `${FIELD} tabular-nums`;

async function PolicyFields({ policy }: { policy: Policy }) {
  const { t } = await getI18n();
  return (
    <div className="space-y-5">
      {RULE_NAMES.map((name) => (
        <fieldset key={name} className="rounded-xl border border-line bg-surface p-4">
          <legend className="px-1 text-sm font-medium">{t.rules[name]}</legend>
          <label className="mb-2 flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name={`rules.${name}.enabled`} defaultChecked={policy.rules[name].enabled} className="size-5" />
            {t.policies.enabled}
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {RULE_FIELDS.map(([key]) => (
              <div key={key}>
                <label htmlFor={`${name}-${key}`} className="text-xs font-medium text-muted">
                  {t.policies.ruleFields[key]}
                </label>
                <input id={`${name}-${key}`} name={`rules.${name}.${key}`} inputMode="numeric" required defaultValue={policy.rules[name][key]} className={number} />
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset className="rounded-xl border border-line bg-surface p-4">
        <legend className="px-1 text-sm font-medium">{t.policies.thresholds}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {THRESHOLD_FIELDS.map(([key]) => (
            <div key={key}>
              <label htmlFor={`t-${key}`} className="text-xs font-medium text-muted">
                {t.policies.thresholdFields[key]}
              </label>
              <input id={`t-${key}`} name={`thresholds.${key}`} inputMode="numeric" required defaultValue={policy.thresholds[key]} className={number} />
            </div>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
