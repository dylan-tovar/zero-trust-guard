import type { Metadata } from 'next';
import { EmptyState, Loaded, Untrusted } from '@/components/ui';
import { PageHeader } from '@/components/page-header';
import { verifySession } from '@/server/auth/dal';
import { engine } from '@/server/engine/client';

export const metadata: Metadata = { title: 'Allowlist' };

export default async function AllowlistPage() {
  await verifySession();
  return (
    <>
      <PageHeader title="Allowlist and manual blocks">Trusted addresses are observed but never punished. A blocked address is refused until its block ends.</PageHeader>
      <h2 className="mb-2 text-sm font-semibold">Trusted addresses</h2>
      <Loaded load={() => engine.allowlist()}>
        {(list) =>
          list.ips.length === 0 ? (
            <EmptyState>No address is trusted. Every one is scored.</EmptyState>
          ) : (
            <>
              <p className="mb-2 text-xs text-muted">From policy version {list.version}.</p>
              <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                {list.ips.map((ip) => (
                  <li key={ip} className="flex min-h-11 items-center px-4 py-2 text-sm">
                    <Untrusted max={45}>{ip}</Untrusted>
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
    </>
  );
}
