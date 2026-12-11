import { getI18n } from '@/i18n/server';
import { engine } from '@/server/engine/client';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The engine's page size for these two lists: a full page means "at least". */
const WINDOW = 100;

/**
 * The number next to a section in the sidebar. It reads the engine on its own, inside a Suspense boundary,
 * so a slow or absent engine never delays a page, and says nothing at all when it cannot count.
 */
export async function NavCount({ section }: { section: 'incidents' | 'blocks' }) {
  let count: number;
  let more: boolean;
  try {
    if (section === 'incidents') {
      const since = Date.now() - DAY_MS;
      const page = await engine.incidents({ limit: WINDOW });
      const recent = page.items.filter((i) => new Date(i.createdAt).getTime() >= since);
      count = recent.length;
      more = page.nextBefore !== undefined && recent.length === page.items.length;
    } else {
      const page = await engine.blocks({ limit: WINDOW });
      count = page.items.length;
      more = page.nextBefore !== undefined;
    }
  } catch {
    return null;
  }
  if (count === 0) return null;
  const text = more ? `${count}+` : String(count);
  return section === 'blocks' ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium tabular-nums text-danger">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {text}
    </span>
  ) : (
    <span className="inline-flex rounded-full bg-raised px-2 py-0.5 text-xs font-medium tabular-nums text-muted">{text}</span>
  );
}

/** Whether the engine answers, and which rules it is running: read from the same call every screen depends on. */
export async function EngineStatus() {
  const { t } = await getI18n();
  let rules: number | undefined;
  let up = true;
  try {
    rules = (await engine.policies({ limit: 1 })).items[0]?.version;
  } catch {
    up = false;
  }
  return (
    <div role="status" className="rounded-lg border border-line bg-surface px-3 py-2.5 text-xs">
      <p className="flex items-center gap-2 text-sm font-medium">
        <span aria-hidden="true" className={`size-2 rounded-full ${up ? 'bg-ok' : 'bg-danger'}`} />
        {up ? t.nav.engineHealthy : t.nav.engineDown}
      </p>
      {up ? <p className="mt-1 text-muted">{rules === undefined ? t.nav.engineNoRules : t.nav.engineRules(rules)}</p> : null}
    </div>
  );
}
