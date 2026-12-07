import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';
import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = { title: 'Audit' };

export default function Page() {
  return (
    <>
      <PageHeader title="Audit">The hash-chained record of what the engine and the operators did.</PageHeader>
      <ComingSoon requirement="CON-05" />
    </>
  );
}
