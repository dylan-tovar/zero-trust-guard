import type { Dictionary } from '@/i18n';
import type { OwaspCategory } from '@/lib/owasp';
import { Badge } from '@/components/ui';

/** The OWASP Top 10 categories an incident or block speaks to. Renders nothing when there are none. */
export function OwaspTags({ categories, t }: { categories: readonly OwaspCategory[]; t: Dictionary }) {
  if (categories.length === 0) return null;
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-1.5" title={t.owasp.label}>
      {categories.map((category) => (
        <Badge key={category}>
          <span className="sr-only">{t.owasp.label}: </span>
          {t.owasp[category]}
        </Badge>
      ))}
    </span>
  );
}
