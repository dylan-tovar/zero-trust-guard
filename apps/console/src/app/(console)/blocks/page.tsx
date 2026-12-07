import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';
import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = { title: 'Active blocks' };

export default function Page() {
  return (
    <>
      <PageHeader title="Active blocks">Sessions and addresses blocked right now, with the reason and when each block ends.</PageHeader>
      <ComingSoon requirement="CON-02" />
    </>
  );
}
