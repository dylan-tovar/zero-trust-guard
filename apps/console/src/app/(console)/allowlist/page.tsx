import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';
import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = { title: 'Allowlist and manual blocks' };

export default function Page() {
  return (
    <>
      <PageHeader title="Allowlist and manual blocks">Trusted addresses, and addresses blocked by hand.</PageHeader>
      <ComingSoon requirement="CON-03" />
    </>
  );
}
