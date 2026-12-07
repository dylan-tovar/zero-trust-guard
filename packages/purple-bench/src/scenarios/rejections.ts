import { DpopClient } from '@dylantovar/zero-trust-guard/client';
import { DemoSession, send, type Reply } from '../adapters/demo-session.js';
import type { DemoData } from '../adapters/seed-users.js';
import type { RunConfig } from '../config/run-config.js';
import type { Fetch } from '../config/targets.js';

export type RejectionId = 'stolen-token' | 'replay' | 'tamper';

export interface RejectionResult {
  readonly id: RejectionId;
  readonly attempts: number;
  /** Attempts answered 401 with one of the expected reasons. */
  readonly rejected: number;
  readonly answers: Record<string, number>;
}

const EXPECTED: Record<RejectionId, readonly string[]> = {
  'stolen-token': ['invalid_token', 'invalid_dpop', 'dpop_mismatch'],
  replay: ['replay'],
  tamper: ['invalid_token', 'invalid_dpop', 'dpop_mismatch'],
};

/** Flips one character in the middle of the signature. */
function alterSignature(proof: string): string {
  const [header, payload, signature] = proof.split('.') as [string, string, string];
  const middle = Math.floor(signature.length / 2);
  const swapped = signature[middle] === 'A' ? 'B' : 'A';
  return `${header}.${payload}.${signature.slice(0, middle)}${swapped}${signature.slice(middle + 1)}`;
}

export async function runRejections(config: RunConfig, origin: string, data: DemoData, fetchImpl: Fetch): Promise<RejectionResult[]> {
  const replies: Record<RejectionId, Reply[]> = { 'stolen-token': [], replay: [], tamper: [] };
  const url = `${origin}/products`;

  for (let round = 0; round < config.rejectionRounds; round++) {
    const victim = await DemoSession.login(origin, data.users[round % data.users.length]!, fetchImpl);
    const token = victim.accessToken;
    const withProof = (proof: string | undefined, scheme = 'DPoP', method = 'GET') =>
      send(() => fetchImpl(url, { method, headers: { authorization: `${scheme} ${token}`, ...(proof && { dpop: proof }) } }));

    const proof = await victim.client.createProof('GET', url, token);
    const first = await withProof(proof);
    // Without this control a broken setup would look like perfect rejection.
    if (first.status !== 200) throw new Error(`control request failed with ${first.status} ${first.reason ?? ''}`);
    replies.replay.push(await withProof(proof));

    const thief = await DpopClient.create({ fetch: fetchImpl });
    replies['stolen-token'].push(
      await withProof(undefined),
      await withProof(undefined, 'Bearer'),
      await withProof(await thief.createProof('GET', url, token)),
    );

    replies.tamper.push(
      await withProof(await victim.client.createProof('POST', url, token)),
      await withProof(await victim.client.createProof('GET', `${origin}/orders/1`, token)),
      await withProof(alterSignature(await victim.client.createProof('GET', url, token))),
    );
  }

  return (Object.keys(replies) as RejectionId[]).map((id) => {
    const answers: Record<string, number> = {};
    for (const r of replies[id]) {
      const key = `${r.status} ${r.reason ?? ''}`.trim();
      answers[key] = (answers[key] ?? 0) + 1;
    }
    const rejected = replies[id].filter((r) => r.status === 401 && EXPECTED[id].includes(r.reason ?? '')).length;
    return { id, attempts: replies[id].length, rejected, answers };
  });
}
