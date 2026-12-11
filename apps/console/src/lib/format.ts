/** Always UTC and always the same shape, so the screen reads the same for every operator and on every render. */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

/** "in 3 h", "in 12 min", "expired": how long until a block ends. */
export function formatRemaining(iso: string, now: number = Date.now(), lang: 'en' | 'es' = 'en'): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  if (Number.isNaN(seconds)) return '—';
  if (seconds <= 0) return lang === 'es' ? 'finalizado' : 'ended';
  if (seconds < 90) return `${seconds} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} ${lang === 'es' ? 'días' : 'days'}`;
}

/** The time of day in UTC, for rows that already sit under a date. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : `${date.toISOString().slice(11, 19)} UTC`;
}

/** "2 min ago", "3 h ago": how long since something happened, for lists where the exact second does not matter. */
export function formatAgo(iso: string, now: number = Date.now(), lang: 'en' | 'es' = 'en'): string {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (Number.isNaN(seconds)) return '—';
  const es = lang === 'es';
  if (seconds < 60) return es ? 'ahora' : 'just now';
  const [n, unit] = seconds < 3600 ? [Math.floor(seconds / 60), 'min'] : seconds < 86_400 ? [Math.floor(seconds / 3600), 'h'] : [Math.floor(seconds / 86_400), 'd'];
  return es ? `hace ${n} ${unit}` : `${n} ${unit} ago`;
}

/** Cuts long text from the outside (a path, a user agent) so one record cannot take over the screen. */
export function shorten(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** One string value out of a query string, which may be missing or repeated. */
export function first(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v !== undefined && v.trim() !== '' ? v.trim().slice(0, 200) : undefined;
}

/** A positive whole number from a query string, or nothing. */
export function positiveInt(value: string | string[] | undefined): number | undefined {
  const v = first(value);
  return v !== undefined && /^\d{1,15}$/.test(v) && Number(v) > 0 ? Number(v) : undefined;
}

/** Builds `?a=1&b=2`, leaving out what has no value. */
export function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(name, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
}
