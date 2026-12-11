'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** "Console / Section / Item": where the operator is, read from the URL so it follows every navigation. */
export function Breadcrumb({ root, label, labels, itemLabels }: { root: string; label: string; labels: Record<string, string>; itemLabels: Record<string, string> }) {
  const [section = '', item] = usePathname().split('/').slice(1);
  const sectionLabel = labels[section];
  const itemLabel = item && itemLabels[section] ? `${itemLabels[section]} ${item}` : undefined;
  const sep = (
    <li aria-hidden="true" className="text-muted/60">
      /
    </li>
  );
  return (
    <nav aria-label={label}>
      <ol className="flex items-center gap-2 text-sm">
        <li className="text-muted">{root}</li>
        {sectionLabel ? (
          <>
            {sep}
            {itemLabel ? (
              <li>
                <Link href={`/${section}`} className="text-muted transition-colors hover:text-ink">
                  {sectionLabel}
                </Link>
              </li>
            ) : (
              <li aria-current="page" className="font-medium">
                {sectionLabel}
              </li>
            )}
          </>
        ) : null}
        {itemLabel ? (
          <>
            {sep}
            <li aria-current="page" className="font-medium">
              {itemLabel}
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );
}
