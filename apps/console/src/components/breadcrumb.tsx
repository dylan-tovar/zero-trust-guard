'use client';

import { usePathname } from 'next/navigation';

/** "Console / Section": where the operator is, read from the URL so it follows every navigation. */
export function Breadcrumb({ root, label, labels }: { root: string; label: string; labels: Record<string, string> }) {
  const section = labels[usePathname().split('/')[1] ?? ''];
  return (
    <nav aria-label={label}>
      <ol className="flex items-center gap-2 text-sm">
        <li className="text-muted">{root}</li>
        {section ? (
          <>
            <li aria-hidden="true" className="text-muted/60">
              /
            </li>
            <li aria-current="page" className="font-medium">
              {section}
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );
}
