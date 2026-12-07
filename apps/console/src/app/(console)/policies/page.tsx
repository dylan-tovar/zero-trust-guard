import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';
import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = { title: 'Policies' };

export default function Page() {
  return (
    <>
      <PageHeader title="Policies">Thresholds and weights of every rule, by version.</PageHeader>
      <ComingSoon requirement="CON-04" />
    </>
  );
}
