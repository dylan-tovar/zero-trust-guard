import type { Fetch } from '../config/targets.js';

export interface RuleHit {
  readonly rule: string;
  readonly points: number;
  readonly at: string;
  readonly detail?: { eventTs?: string };
}

export interface Incident {
  readonly action: 'penalize' | 'block_session' | 'block_ip';
  readonly score: number;
  readonly rules: readonly RuleHit[];
  readonly createdAt: string;
}

export interface PolicyContent {
  readonly rules: Record<string, unknown>;
  readonly thresholds: Record<string, unknown>;
  readonly allowlist: Record<string, unknown>;
}

export interface Policy extends PolicyContent {
  readonly version: number;
}

export class EngineApi {
  constructor(
    private readonly origin: string,
    private readonly keys: { engineKey: string; consoleKey: string },
    private readonly fetchImpl: Fetch,
  ) {}

  async incidents(sid: string): Promise<Incident[]> {
    const page = await this.call<{ items: Incident[] }>(`/internal/incidents?sid=${encodeURIComponent(sid)}&limit=200`, this.keys.consoleKey);
    return page.items;
  }

  async activePolicy(): Promise<Policy> {
    const page = await this.call<{ items: Policy[] }>('/internal/policies?limit=1', this.keys.consoleKey);
    return page.items[0]!;
  }

  async publishPolicy(content: PolicyContent, reason: string): Promise<Policy> {
    const { version } = await this.activePolicy();
    return this.call<Policy>('/internal/policies', this.keys.consoleKey, {
      method: 'POST',
      body: JSON.stringify({ operator: 'purple-bench', reason, baseVersion: version, ...content }),
    });
  }

  stats(): Promise<Record<string, number>> {
    return this.call('/v1/stats', this.keys.engineKey);
  }

  private async call<T>(path: string, key: string, init: RequestInit = {}): Promise<T> {
    const response = await this.fetchImpl(`${this.origin}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    });
    if (!response.ok) throw new Error(`engine ${path} answered ${response.status}: ${await response.text()}`);
    return (await response.json()) as T;
  }
}
