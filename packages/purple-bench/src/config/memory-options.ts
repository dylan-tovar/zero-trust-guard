/**
 * `memory` always checks the default policy. An option it accepted and ignored, `--policy` above all, would
 * let a PASS be read as proof about something that was never loaded.
 */
export function assertNoOptions(values: Readonly<Record<string, string | boolean | undefined>>): void {
  const typed = Object.entries(values).filter(([name, value]) => name !== 'help' && value !== undefined && value !== false);
  if (typed.length > 0) throw new Error(`memory takes no options: ${typed.map(([name]) => `--${name}`).join(', ')}`);
}
