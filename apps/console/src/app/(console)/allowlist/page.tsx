import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { allowAction, blockAction, disallowAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { EmptyState, Loaded, Untrusted } from '@/components/ui';
import { Explainer } from '@/components/explain';
import { PageHeader } from '@/components/page-header';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.allowlist.tab };
}

const input = 'mt-1 block min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm';

export default async function AllowlistPage() {
  const session = await verifySession();
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.allowlist.title}>{t.allowlist.subtitle}</PageHeader>
      <Explainer what={t.allowlist.what} why={t.allowlist.why} how={t.allowlist.how} />

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="trusted">
          <h2 id="trusted" className="mb-2 text-sm font-semibold">
            {t.allowlist.trusted}
          </h2>
          <Loaded load={() => engine.allowlist()}>
            {(list) => (
              <>
                {list.ips.length === 0 ? (
                  <EmptyState>{t.allowlist.none}</EmptyState>
                ) : (
                  <>
                    <p className="mb-2 text-xs text-muted">{t.allowlist.fromVersion(list.version)}</p>
                    <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                      {list.ips.map((ip) => (
                        <li key={ip} className="grid gap-2 px-4 py-2 text-sm">
                          <Untrusted max={45}>{ip}</Untrusted>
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
                  </>
                )}
                <div className="mt-3">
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
              </>
            )}
          </Loaded>
        </section>

        <section aria-labelledby="manual">
          <h2 id="manual" className="mb-2 text-sm font-semibold">
            {t.allowlist.manual}
          </h2>
          <p className="mb-3 text-sm text-muted">{t.allowlist.manualIntro}</p>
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
        </section>
      </div>
    </>
  );
}
