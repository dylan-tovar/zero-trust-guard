import type { Metadata } from 'next';
import { allowAction, blockAction, disallowAction } from '../actions';
import { ActionForm } from '@/components/action-form';
import { EmptyState, Loaded, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';

export const metadata: Metadata = { title: 'Allowlist' };

const input = 'mt-1 block min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm';

export default async function AllowlistPage() {
  const session = await verifySession();
  return (
    <>
      <PageHeader title="Allowlist and manual blocks">Trusted addresses are observed but never punished. A blocked address is refused until its block ends.</PageHeader>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="trusted">
          <h2 id="trusted" className="mb-2 text-sm font-semibold">
            Trusted addresses
          </h2>
          <Loaded load={() => engine.allowlist()}>
            {(list) => (
              <>
                {list.ips.length === 0 ? (
                  <EmptyState>No address is trusted. Every one is scored.</EmptyState>
                ) : (
                  <>
                    <p className="mb-2 text-xs text-muted">From policy version {list.version}.</p>
                    <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                      {list.ips.map((ip) => (
                        <li key={ip} className="grid gap-2 px-4 py-2 text-sm">
                          <Untrusted max={45}>{ip}</Untrusted>
                          <ActionForm
                            action={disallowAction}
                            csrf={session.csrfToken}
                            hidden={{ ip }}
                            trigger="Remove…"
                            confirm="Remove"
                            summary={<p>This address will be scored like any other from the next event.</p>}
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
                    trigger="Trust an address…"
                    confirm="Trust it"
                    summary={<p>The engine will count this address&apos;s events but never penalize or block it. This publishes a new policy version.</p>}
                  >
                    <div>
                      <label htmlFor="allow-ip" className="text-xs font-medium text-muted">
                        Address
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
            Block by hand
          </h2>
          <p className="mb-3 text-sm text-muted">Blocks apply at once. A trusted address cannot be blocked: remove it from the list first.</p>
          <ActionForm
            action={blockAction}
            csrf={session.csrfToken}
            trigger="Block a session or address…"
            confirm="Block"
            tone="danger"
            summary={<p>The target is refused until the block ends or someone lifts it. A blocked session is revoked.</p>}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="block-kind" className="text-xs font-medium text-muted">
                  What
                </label>
                <select id="block-kind" name="kind" defaultValue="ip" className={input}>
                  <option value="ip">Address</option>
                  <option value="session">Session</option>
                </select>
              </div>
              <div>
                <label htmlFor="block-hours" className="text-xs font-medium text-muted">
                  Hours (empty: the policy&apos;s own)
                </label>
                <input id="block-hours" name="ttlHours" inputMode="numeric" maxLength={3} className={input} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="block-value" className="text-xs font-medium text-muted">
                  Address or session id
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
