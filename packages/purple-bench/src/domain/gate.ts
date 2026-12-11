export interface GateInput {
  readonly legit: { users: number; affected: number; exposed: number };
  readonly rejections: readonly { id: string; attempts: number; rejected: number }[];
  readonly abuse: readonly { id: string; group: string; runs: readonly { blocked: boolean }[] }[];
}

/**
 * The regressions a CI run can trust: what gets refused, who gets blocked and who must not. Times and latency
 * are left out on purpose, shared runners make them noise. Returns every failure; empty means pass.
 */
export function gate({ legit, rejections, abuse }: GateInput): string[] {
  const failures: string[] = [];
  const tuning = abuse.filter((a) => a.group === 'tuning');

  if (rejections.length === 0) failures.push('no rejection attempts');
  for (const r of rejections) {
    if (r.attempts === 0 || r.rejected < r.attempts) failures.push(`${r.id}: ${r.rejected}/${r.attempts} rejected`);
  }
  if (legit.users === 0) failures.push('no legitimate users');
  else if (legit.affected > 0) failures.push(`false positives: ${legit.affected}/${legit.users} users`);
  if (legit.exposed > 0) failures.push(`${legit.exposed} requests for another user's order were served`);
  if (tuning.length === 0) failures.push('no tuning runs');
  for (const { id, runs } of tuning) {
    const blocked = runs.filter((r) => r.blocked).length;
    if (runs.length === 0 || blocked < runs.length) failures.push(`${id}: ${blocked}/${runs.length} runs blocked`);
  }
  return failures;
}
