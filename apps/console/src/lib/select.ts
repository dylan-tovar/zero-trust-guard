/**
 * Type-ahead for a list of options: the index of the next label that starts with `typed`, looking after
 * `from` first and wrapping around, so pressing the same letter again cycles through its matches.
 * Returns -1 when nothing matches.
 */
export function matchPrefix(labels: readonly string[], typed: string, from: number): number {
  const needle = typed.trim().toLowerCase();
  if (needle === '') return -1;
  for (let step = 1; step <= labels.length; step++) {
    const index = (from + step) % labels.length;
    if (labels[index]!.toLowerCase().startsWith(needle)) return index;
  }
  return -1;
}
