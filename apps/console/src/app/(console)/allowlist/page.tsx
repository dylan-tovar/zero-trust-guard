import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { allowAction, blockAction, disallowAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { Badge, EmptyState, Loaded, Untrusted } from '@/components/ui';
import { FIELD } from '@/components/field-class';
import { Explainer } from '@/components/explain';
import { PageHeader } from '@/components/page-header';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.allowlist.tab };
}

const input = FIELD;

export default async function AllowlistPage() {
  const session = await verifySession();
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.allowlist.title}>{t.allowlist.subtitle}</PageHeader>
      <Explainer what={t.allowlist.what} why={t.allowlist.why} how={t.allowlist.how} />

      <section aria-labelledby="add-entry" className="mb-6 rounded-xl border border-line bg-surface p-5 shadow-card">
        <h2 id="add-entry" className="font-semibold">
          {t.allowlist.addTitle}
        </h2>
        <p className="mt-0.5 text-sm text-muted">{t.allowlist.addIntro}</p>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-medium text-muted">{t.allowlist.trusted}</p>
            <ActionForm
              action={allowAction}
              csrf={session.csrfToken}
              trigger={t.allowlist.trust}
              confirm={t.allowlist.trustConfirm}
              summary={<p>{t.allowlist.trustSummary}</p>}
            >
              <div>
                <label htmlFor="allow-ip" className="text-xs font-medium text-muted">
                  {t.common.address}
                </label>
                <input id="allow-ip" name="ip" required maxLength={45} autoComplete="off" spellCheck={false} className={input} />
              </div>
            </ActionForm>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium text-muted">{t.allowlist.manual}</p>
            <ActionForm
              action={blockAction}
              csrf={session.csrfToken}
              trigger={t.allowlist.block}
              confirm={t.allowlist.blockConfirm}
              tone="danger"
              summary={<p>{t.allowlist.blockSummary}</p>}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="block-kind" className="text-xs font-medium text-muted">
                    {t.allowlist.whatKind}
                  </label>
                  <select id="block-kind" name="kind" defaultValue="ip" className={input}>
                    <option value="ip">{t.common.address}</option>
                    <option value="session">{t.common.session}</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="block-hours" className="text-xs font-medium text-muted">
                    {t.allowlist.hours}
                  </label>
                  <input id="block-hours" name="ttlHours" inputMode="numeric" maxLength={3} className={input} />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="block-value" className="text-xs font-medium text-muted">
                    {t.allowlist.value}
                  </label>
                  <input id="block-value" name="value" required maxLength={200} autoComplete="off" spellCheck={false} className={input} />
                </div>
              </div>
            </ActionForm>
            <p className="mt-2 text-xs text-muted">{t.allowlist.manualIntro}</p>
          </div>
        </div>
      </section>

      <Loaded load={() => engine.allowlist()}>
        {(list) =>
          list.ips.length === 0 ? (
            <EmptyState>{t.allowlist.none}</EmptyState>
          ) : (
            <section aria-labelledby="trusted">
              <h2 id="trusted" className="sr-only">
                {t.allowlist.trusted}
              </h2>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                {list.ips.map((ip) => (
                  <li key={ip} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                    <Badge tone="ok">{t.allowlist.trustedBadge}</Badge>
                    <Badge>{ip.includes(':') ? 'IPv6' : 'IPv4'}</Badge>
                    <span className="min-w-0 flex-1">
                      <Untrusted max={45}>{ip}</Untrusted>
                    </span>
                    <ActionForm
                      action={disallowAction}
                      csrf={session.csrfToken}
                      hidden={{ ip }}
                      trigger={t.allowlist.remove}
                      confirm={t.allowlist.removeConfirm}
                      summary={<p>{t.allowlist.removeSummary}</p>}
                    />
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">{t.allowlist.fromVersion(list.version)}</p>
            </section>
          )
        }
      </Loaded>
    </>
  );
}
