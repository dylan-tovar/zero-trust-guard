import { Injectable } from '@nestjs/common';
import { IncidentRepository } from '../adapters/postgres/incident.repository.js';
import { RedisRuleSignals } from '../adapters/redis/rule-signals.js';
import { ScoreStore } from '../adapters/redis/score-store.js';
import type { GuardEvent } from '../domain/event.js';
import type { Policy } from '../domain/policy.js';
import { evaluateLogin, releaseLogin } from '../domain/login.js';
import { evaluateRules } from '../domain/rules.js';
import { EnforcementService } from './enforcement.service.js';
import type { EventScorer } from './event-pipeline.js';

/** Turns an event into points, and points into blocks. */
@Injectable()
export class RuleScorer implements EventScorer {
  constructor(
    private readonly signals: RedisRuleSignals,
    private readonly scores: ScoreStore,
    private readonly incidents: IncidentRepository,
    private readonly enforcement: EnforcementService,
  ) {}

  async score(event: GuardEvent, policy: Policy): Promise<void> {
    if (event.login) await this.scoreLogin(event, policy);
    const sid = event.sid;
    // Without a session there is no score to lower; the event was still counted at ingest.
    if (!sid) return;
    // A trusted address (an office, a load tester) is observed but never punished.
    if (event.ip && policy.allowlist.ips.includes(event.ip)) return;
    if (event.ip) await this.scores.noteAccountOnIp(event.ip, sid, event.sub, policy, Date.now());
    // Nothing can change for a revoked session, so do not spend work on it.
    if (await this.scores.isRevoked(sid)) return;

    await this.scores.touch(sid, policy.thresholds.scoreTtlSeconds);
    const now = new Date();
    const firings = await evaluateRules(event, sid, policy, this.signals, now);
    if (firings.length === 0) return;

    const points = firings.reduce((sum, f) => sum + f.points, 0);
    const cap = event.sub ? await this.scores.scoreCap(event.sub) : 100;
    const { outcome, score } = await this.scores.penalize(sid, points, policy, now.getTime(), cap);
    if (outcome === 'ignored') return;

    const hits = firings.map((f) => ({ rule: f.rule, points: f.points, at: f.at, detail: f.detail as Record<string, unknown> }));
    const common = { sid, ...(event.ip && { ip: event.ip }), score, policyVersion: policy.version };
    if (outcome === 'penalized') {
      await this.enforcement.penalized({ ...common, hits });
      return;
    }

    // Blocked: the record keeps every rule that ever took points, not only this event's.
    const history = await this.incidents.hitsFor(sid).catch(() => []);
    const expiresAt = (seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString();
    await this.enforcement.blocked({
      ...common,
      hits: [...history, ...hits],
      at: now.toISOString(),
      expiresAt: expiresAt(policy.thresholds.revocationBlockSeconds),
    });
    if (event.sub && (await this.scores.registerBlockedUserSession(event.sub, sid, policy, now.getTime()))) {
      await this.enforcement.userRestricted({
        sub: event.sub,
        sid,
        ...(event.ip && { ip: event.ip }),
        score: policy.thresholds.userRestrictedScore,
        policyVersion: policy.version,
        expiresAt: expiresAt(policy.thresholds.userRestrictedSeconds),
      });
    }
    if (event.ip && (await this.scores.registerBlockedSession(event.ip, sid, policy, now.getTime(), event.sub))) {
      await this.enforcement.ipBlocked({
        ip: event.ip,
        sid,
        score,
        policyVersion: policy.version,
        expiresAt: expiresAt(policy.thresholds.ipBlockSeconds),
      });
    }
  }

  /**
   * A sign-in attempt has no session, so it cannot lower a score. What it can show is an address trying many
   * accounts, which blocks the address, or an account many addresses try, which is only reported. Never an account
   * is blocked: its owner must still get in.
   */
  private async scoreLogin(event: GuardEvent, policy: Policy): Promise<void> {
    // A trusted address (an office, a load tester) is observed but never punished.
    if (event.ip && policy.allowlist.ips.includes(event.ip)) return;
    for (const found of await evaluateLogin(event, policy, this.signals)) {
      // The finding took its once-per-window claim already: a consequence that fails gives it back, or the window is lost.
      try {
        if (found.rule === 'loginStuffing') {
          const recorded = await this.enforcement.loginStuffing({
            account: found.account,
            ips: found.ips,
            windowSeconds: policy.thresholds.loginStuffingWindowSeconds,
            policyVersion: policy.version,
          });
          if (!recorded) await releaseLogin(found, this.signals);
          continue;
        }
        const { ipBlockSeconds } = policy.thresholds;
        if (!(await this.scores.blockIpFor(found.ip, ipBlockSeconds))) continue;
        const recorded = await this.enforcement.ipBlocked({
          ip: found.ip,
          score: 0,
          policyVersion: policy.version,
          expiresAt: new Date(Date.now() + ipBlockSeconds * 1000).toISOString(),
          reason: 'login_spraying',
          detail: { rule: found.rule, accounts: found.accounts, windowSeconds: policy.thresholds.loginSprayWindowSeconds },
        });
        if (!recorded) {
          // A block with no record is worse than none yet: undo it and give the claim back, so the next attempt does both again.
          await this.scores.releaseIp(found.ip);
          await releaseLogin(found, this.signals);
        }
      } catch (error) {
        await releaseLogin(found, this.signals).catch(() => undefined);
        throw error;
      }
    }
  }
}
