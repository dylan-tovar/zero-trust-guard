import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { publishPolicyAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { ChevronRightIcon, PencilIcon } from '@/components/icons';
import { Badge, Card, CARD, EmptyState, Loaded, Pager } from '@/components/ui';
import { FIELD } from '@/components/field-class';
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
      <Loaded load={() => engine.policies({ ...(before !== undefined && { before }), limit: 10 })}>
        {(page) => {
          if (page.items.length === 0) return <EmptyState>{t.policies.empty}</EmptyState>;
          // The newest version is the one in use, but only on the first page: later pages hold history only.
          const [first, ...rest] = page.items;
          const current = before === undefined ? first : undefined;
          const history = current ? rest : page.items;
          return (
            <>
              {current ? <ActivePolicy policy={current} csrf={session.csrfToken} /> : null}
              {history.length > 0 ? (
                <section aria-label={t.policies.history} className={`${current ? 'mt-6' : ''} divide-y divide-line ${CARD}`}>
                  {history.map((policy) => (
                    <HistoricPolicy key={policy.version} policy={policy} />
                  ))}
                </section>
              ) : null}
              <Pager
                {...(page.nextBefore !== undefined && { older: `/policies${query({ before: page.nextBefore })}` })}
                {...(before !== undefined && { newest: '/policies' })}
              />
            </>
          );
        }}
      </Loaded>
    </>
  );
}

async function ActivePolicy({ policy, csrf }: { policy: Policy; csrf: string }) {
  const { t } = await getI18n();
  return (
    <Card className="@container p-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold">{t.policies.version(policy.version)}</h2>
        <Badge tone="ok">{t.policies.active}</Badge>
        <span className="text-sm text-muted">
          {formatTime(policy.createdAt)} · {policy.author}
        </span>
      </div>
      {policy.reason ? <p className="mt-3 text-sm text-muted">{policy.reason}</p> : null}
      <div className="mt-5">
        <PolicyBody policy={policy} />
      </div>
      <div className="mt-6">
        <ActionForm
          variant="wide"
          action={publishPolicyAction}
          csrf={csrf}
          hidden={{ baseVersion: String(policy.version) }}
          trigger={
            <>
              <PencilIcon width={16} height={16} />
              {t.policies.edit}
            </>
          }
          confirm={t.policies.publish(policy.version + 1)}
          summary={<p>{t.policies.publishSummary(policy.version + 1)}</p>}
        >
          <PolicyFields policy={policy} />
        </ActionForm>
      </div>
    </Card>
  );
}

/** An older version: one line until it is opened, then the same detail as the active one. */
async function HistoricPolicy({ policy }: { policy: Policy }) {
  const { t } = await getI18n();
  return (
    <details className="group @container">
      <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3 text-sm transition-colors hover:bg-raised [&::-webkit-details-marker]:hidden">
        <span className="font-semibold">{t.policies.version(policy.version)}</span>
        <span className="min-w-0 flex-1 truncate text-muted">{policy.reason}</span>
        <span className="text-muted">
          {formatTime(policy.createdAt)} · {policy.author}
        </span>
        <ChevronRightIcon aria-hidden="true" width={16} height={16} className="rotate-90 text-muted transition-transform group-open:-rotate-90" />
      </summary>
      <div className="px-6 pb-6 pt-2">
        <PolicyBody policy={policy} />
      </div>
    </details>
  );
}

/** What a version says: the cost of each rule, and when a session or an address gets blocked. */
async function PolicyBody({ policy }: { policy: Policy }) {
  const { lang, t } = await getI18n();
  const th = policy.thresholds;
  const blocking: [string, string][] = [
    [t.policies.blockedBelow, String(th.blockBelow)],
    [t.policies.earnedBack, t.policies.every(th.recoveryPoints, formatDuration(th.recoveryIntervalSeconds, lang))],
    [t.policies.addressAfter, t.policies.addressRule(th.ipBlockSessions, formatDuration(th.ipBlockWindowSeconds, lang), th.ipBlockMinShare)],
    [t.policies.addressLasts, formatDuration(th.ipBlockSeconds, lang)],
    [t.policies.sessionLasts, formatDuration(th.revocationBlockSeconds, lang)],
  ];
  return (
    <div className="grid gap-x-12 gap-y-8 @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="min-w-0">
        <h3 className="mb-2 text-xs font-medium text-muted">{t.policies.rules}</h3>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="pb-3 pr-3 font-medium">{t.policies.rule}</th>
              <th scope="col" className="pb-3 pr-3 font-medium">{t.policies.costs}</th>
              <th scope="col" className="pb-3 pr-3 font-medium">{t.policies.after}</th>
              <th scope="col" className="pb-3 font-medium">{t.policies.within}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            {RULE_NAMES.map((name) => {
              const rule = policy.rules[name];
              return (
                <tr key={name} className={rule.enabled ? '' : 'text-muted'}>
                  <td className="py-3 pr-3">{t.rules[name]}</td>
                  <td className="py-3 pr-3 tabular-nums">{rule.enabled ? `−${rule.points}` : t.policies.off}</td>
                  <td className="py-3 pr-3 tabular-nums">{rule.threshold}×</td>
                  <td className="py-3 tabular-nums">{formatDuration(rule.windowSeconds, lang)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className="min-w-0">
        <h3 className="mb-2 text-xs font-medium text-muted">{t.policies.blocking}</h3>
        <dl className="divide-y divide-line">
          {blocking.map(([label, value]) => (
            <div key={label} className="py-3 first:pt-1">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="mt-1 text-sm font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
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
            <input type="checkbox" name={`rules.${name}.enabled`} defaultChecked={policy.rules[name].enabled} className="size-5 accent-brand" />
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
