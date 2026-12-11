import { getI18n } from '@/i18n/server';
import type { Metadata } from 'next';
import { disallowAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { AddEntryForm } from '@/components/add-entry-form';
import { Badge, Card, CARD, EmptyState, Loaded, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.allowlist.tab };
}

export default async function AllowlistPage() {
  const session = await verifySession();
  const { t } = await getI18n();
  const a = t.allowlist;
  return (
    <>
      <PageHeader title={a.title}>{a.subtitle}</PageHeader>

      <Card className="mb-6 p-5">
        <h2 className="font-semibold">{a.addTitle}</h2>
        <p className="mt-0.5 text-sm text-muted">{a.addIntro}</p>
        <AddEntryForm csrf={session.csrfToken} />
      </Card>

      <Loaded load={() => engine.allowlist()}>
        {(list) =>
          list.ips.length === 0 ? (
            <EmptyState>{a.none}</EmptyState>
          ) : (
            <section aria-labelledby="trusted" className={`min-w-0 ${CARD}`}>
              <h2 id="trusted" className="sr-only">
                {a.trusted}
              </h2>
              <table className="w-full text-left text-sm">
                <thead className="bg-raised/60 text-xs text-muted [&_th:first-child]:rounded-tl-xl [&_th:last-child]:rounded-tr-xl">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-medium">{a.listHeads.list}</th>
                    <th scope="col" className="px-3 py-3 font-medium">{a.listHeads.address}</th>
                    <th scope="col" className="px-5 py-3">
                      <span className="sr-only">{t.common.actions}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list.ips.map((ip) => (
                    <tr key={ip} className="transition-colors hover:bg-raised">
                      <td className="px-5 py-3.5">
                        <Badge tone="ok">{a.trustedBadge}</Badge>
                      </td>
                      <td className="px-3 py-3.5">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <Badge>{ip.includes(':') ? 'IPv6' : 'IPv4'}</Badge>
                          <Untrusted max={45}>{ip}</Untrusted>
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="flex justify-end">
                          <ActionForm
                            variant="row"
                            action={disallowAction}
                            csrf={session.csrfToken}
                            hidden={{ ip }}
                            trigger={a.remove}
                            confirm={a.removeConfirm}
                            summary={<p className="text-left">{a.removeSummary}</p>}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="border-t border-line px-5 py-3.5 text-xs text-muted">
                {a.fromVersion(list.version)} {a.footerNote}
              </p>
            </section>
          )
        }
      </Loaded>
    </>
  );
}
