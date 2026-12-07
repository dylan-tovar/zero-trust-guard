import { isIP } from 'node:net';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PolicyRepository } from '../adapters/postgres/policy.repository.js';
import { AuditTrail } from '../audit/audit-trail.js';
import { DatabaseService } from '../database/database.service.js';
import { validatePolicyContent, type Policy, type PolicyContent } from '../domain/policy.js';
import { PolicyProvider } from '../engine/policy-provider.js';
import type { WriteIntent } from './write-intent.js';

const actorOf = (intent: WriteIntent): string => `operator:${intent.operator}`;
const contentOf = (p: Policy): PolicyContent => ({ rules: p.rules, thresholds: p.thresholds, allowlist: p.allowlist });

/** Reads and publishes policy versions. Every change is a new version, audited in the same transaction. */
@Injectable()
export class PoliciesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly policies: PolicyRepository,
    private readonly provider: PolicyProvider,
    private readonly audit: AuditTrail,
  ) {}

  list(filter: { before?: number; limit: number }): Promise<Policy[]> {
    return this.policies.list(filter);
  }

  async allowlist(): Promise<{ version: number; ips: readonly string[] }> {
    const [active] = await this.policies.list({ limit: 1 });
    return { version: active!.version, ips: active!.allowlist.ips };
  }

  /** Publishes a new version of the rules, thresholds and allowlist. `baseVersion` must be the active one. */
  async publish(input: { rules: unknown; thresholds: unknown; allowlist: unknown }, baseVersion: number, intent: WriteIntent): Promise<Policy> {
    const problems = validatePolicyContent(input);
    if (problems.length > 0) throw new BadRequestException({ error: 'invalid_policy', problems });
    const next = await this.db.transaction(async (tx) => {
      const current = await this.policies.lockActive(tx);
      // Someone published in between: the operator was looking at a policy that is no longer the active one.
      if (current.version !== baseVersion) throw new ConflictException({ error: 'stale_policy', activeVersion: current.version });
      const published = await this.policies.publishIn(tx, input as PolicyContent, intent.operator, intent.reason);
      await this.audit.record(tx, {
        actor: actorOf(intent),
        action: 'policy_published',
        content: { version: published.version, previousVersion: current.version, reason: intent.reason, operator: intent.operator, policy: contentOf(published) },
      });
      return published;
    });
    await this.provider.refresh();
    return next;
  }

  async addIp(ip: string, intent: WriteIntent): Promise<{ version: number; ips: readonly string[] }> {
    if (isIP(ip) === 0) throw new BadRequestException('not a valid IP address');
    return this.changeAllowlist('allowlist_add', ip, intent, (ips) => {
      if (ips.includes(ip)) throw new ConflictException('already in the allowlist');
      return [...ips, ip];
    });
  }

  async removeIp(ip: string, intent: WriteIntent): Promise<{ version: number; ips: readonly string[] }> {
    if (isIP(ip) === 0) throw new BadRequestException('not a valid IP address');
    return this.changeAllowlist('allowlist_remove', ip, intent, (ips) => {
      if (!ips.includes(ip)) throw new NotFoundException('not in the allowlist');
      return ips.filter((x) => x !== ip);
    });
  }

  private async changeAllowlist(
    action: 'allowlist_add' | 'allowlist_remove',
    ip: string,
    intent: WriteIntent,
    change: (ips: readonly string[]) => readonly string[],
  ): Promise<{ version: number; ips: readonly string[] }> {
    const published = await this.db.transaction(async (tx) => {
      const current = await this.policies.lockActive(tx);
      const next = await this.policies.publishIn(
        tx,
        { ...contentOf(current), allowlist: { ips: [...change(current.allowlist.ips)] } },
        intent.operator,
        intent.reason,
      );
      await this.audit.record(tx, {
        actor: actorOf(intent),
        action,
        content: { ip, version: next.version, previousVersion: current.version, reason: intent.reason, operator: intent.operator },
      });
      return next;
    });
    await this.provider.refresh();
    return { version: published.version, ips: published.allowlist.ips };
  }
}
