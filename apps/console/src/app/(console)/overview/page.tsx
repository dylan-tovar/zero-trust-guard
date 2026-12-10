import type { Metadata } from 'next';
import Link from 'next/link';
import { hasLab, LabLink } from '@/components/explain';
import { PageHeader } from '@/components/page-header';
import { Loaded } from '@/components/ui';
import { formatDuration } from '@/i18n';
import { getI18n } from '@/i18n/server';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';
import { RULE_NAMES } from '@/server/engine/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.nav.overview };
}

const STEPS = ['request', 'guard', 'score', 'block'] as const;

export default async function OverviewPage() {
  await verifySession();
  const { lang, t } = await getI18n();
  return (
    <>
      <PageHeader title={t.overview.title}>{t.overview.subtitle}</PageHeader>

      <ol className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step, i) => (
          <li key={step} className="min-w-0 border-t-4 border-brand bg-surface p-4">
            <h2 className="text-sm font-semibold">
              {i + 1}. {t.overview.steps[step].title}
            </h2>
            <p className="mt-1 text-sm text-muted">{t.overview.steps[step].text}</p>
          </li>
        ))}
      </ol>

      <h2 className="mb-1 text-lg font-semibold">{t.overview.costs}</h2>
      <Loaded load={() => engine.policies({ limit: 1 })}>
        {({ items: [policy] }) =>
          policy ? (
            <>
              <p className="mb-3 max-w-prose text-sm text-muted">
                {t.overview.costsIntro(policy.thresholds.blockBelow, policy.thresholds.recoveryPoints, formatDuration(policy.thresholds.recoveryIntervalSeconds, lang))}
              </p>
              <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
                {RULE_NAMES.map((name) => {
                  const rule = policy.rules[name];
                  if (!rule?.enabled) return null;
                  return (
                    <li key={name} className="grid gap-x-4 gap-y-1 p-4 text-sm md:grid-cols-[1fr_8rem]">
                      <div className="min-w-0">
                        <h3 className="font-semibold">{t.rules[name]}</h3>
                        <p>{t.stories[name].happened}.</p>
                        <p className="text-muted">{t.stories[name].why}</p>
                      </div>
                      <p className="md:text-right">
                        <strong className="text-lg tabular-nums text-danger">−{rule.points}</strong> {t.overview.points}
                        <span className="block text-xs text-muted">{t.overview.atMost(formatDuration(rule.windowSeconds, lang))}</span>
                      </p>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted">{t.overview.noRules}</p>
          )
        }
      </Loaded>

      {hasLab() && (
        <p className="mt-6 text-sm">
          <LabLink>{t.overview.lab}</LabLink>
          {t.overview.then}{' '}
          <Link href="/incidents" className="font-medium text-brand underline">
            {t.nav.incidents}
          </Link>
          .
        </p>
      )}
    </>
  );
}
