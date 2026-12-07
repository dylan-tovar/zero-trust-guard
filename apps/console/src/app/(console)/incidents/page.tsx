import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';
import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = { title: 'Incidents' };

export default function Page() {
  return (
    <>
      <PageHeader title="Incidents">Sessions the engine penalized or blocked, with the rules that took points.</PageHeader>
      <ComingSoon requirement="CON-01" />
    </>
  );
}
