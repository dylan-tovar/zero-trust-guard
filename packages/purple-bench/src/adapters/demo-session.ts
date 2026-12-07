import { DpopClient } from '@dylantovar/zero-trust-guard/client';
import type { Fetch } from '../config/targets.js';
import { DEMO_PASSWORD } from './seed-users.js';

export interface Reply {
  readonly status: number;
  /** The SDK's or the demo's refusal reason, when there is one. */
  readonly reason: string | undefined;
  readonly sentAt: number;
  readonly receivedAt: number;
}

export async function send(fetchImpl: () => Promise<Response>): Promise<Reply> {
  const sentAt = Date.now();
  const response = await fetchImpl();
  const body = (await response.json().catch(() => ({}))) as { reason?: unknown };
  return { status: response.status, reason: typeof body.reason === 'string' ? body.reason : undefined, sentAt, receivedAt: Date.now() };
}

const claims = (token: string): { sid: string } => JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sid: string };

/** One logged-in user, using the same DPoP client a real consumer of the SDK would. */
export class DemoSession {
  private constructor(
    readonly origin: string,
    readonly client: DpopClient,
    private tokens: { access: string; refresh: string },
  ) {}

  static async login(origin: string, email: string, fetchImpl: Fetch): Promise<DemoSession> {
    const client = await DpopClient.create({ fetch: fetchImpl });
    const response = await client.fetch(`${origin}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: DEMO_PASSWORD }),
    });
    if (response.status !== 200) throw new LoginError(response.status);
    const body = (await response.json()) as { access_token: string; refresh_token: string };
    client.setAccessToken(body.access_token);
    return new DemoSession(origin, client, { access: body.access_token, refresh: body.refresh_token });
  }

  get accessToken(): string {
    return this.tokens.access;
  }

  get sid(): string {
    return claims(this.tokens.access).sid;
  }

  get(path: string): Promise<Reply> {
    return send(() => this.client.fetch(`${this.origin}${path}`));
  }

  async refresh(): Promise<Reply> {
    // The refresh proof must not be bound to an access token.
    this.client.setAccessToken(undefined);
    let next: { access_token: string; refresh_token: string } | undefined;
    const reply = await send(async () => {
      const response = await this.client.fetch(`${this.origin}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refresh_token: this.tokens.refresh }),
      });
      if (response.status === 200) next = (await response.clone().json()) as typeof next;
      return response;
    });
    if (next) this.tokens = { access: next.access_token, refresh: next.refresh_token };
    this.client.setAccessToken(this.tokens.access);
    return reply;
  }
}

export class LoginError extends Error {
  constructor(readonly status: number) {
    super(`login answered ${status}`);
  }
}
