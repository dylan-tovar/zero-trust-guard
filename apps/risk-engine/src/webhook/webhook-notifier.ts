import { randomUUID } from 'node:crypto';
import { OnApplicationShutdown } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { AuditTrail } from '../audit/audit-trail.js';
import { DatabaseService } from '../database/database.service.js';
import type { BlockAlert, BlockNotifier } from '../engine/block-notifier.js';
import { DELIVERY_HEADER, SIGNATURE_HEADER, sign, TIMESTAMP_HEADER } from './signature.js';

export interface WebhookOptions {
  readonly url: string;
  readonly secret: string;
  /** Tries per alert, the first one included. */
  readonly maxAttempts: number;
  readonly timeoutMs: number;
  /** Wait before the first retry; each next one waits four times longer. */
  readonly retryBaseMs: number;
}

/** 2xx is delivered; these are worth trying again; any other answer is a refusal that will not change. */
const isRetryable = (status: number) => status === 408 || status === 429 || status >= 500;

/**
 * Sends a signed alert when the engine blocks something. Delivery runs in the
 * background: the block already stands, and a slow receiver must not slow the
 * events behind it. A limited number of retries, then the failure is logged and
 * written to the audit log.
 */
export class WebhookNotifier implements BlockNotifier, OnApplicationShutdown {
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly options: WebhookOptions,
    private readonly db: DatabaseService,
    private readonly audit: AuditTrail,
    private readonly logger: LoggerService,
  ) {}

  async notify(alert: BlockAlert): Promise<void> {
    const delivery = this.deliver(alert).catch((error) =>
      this.logger.error({ message: 'webhook delivery crashed', incidentId: alert.incidentId, error: (error as Error).message }),
    );
    this.inFlight.add(delivery);
    void delivery.finally(() => this.inFlight.delete(delivery));
  }

  /** Lets alerts already on their way finish before the process exits. */
  async onApplicationShutdown(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, 5000);
    });
    await Promise.race([Promise.all(this.inFlight), timeout]);
    clearTimeout(timer);
  }

  private async deliver(alert: BlockAlert): Promise<void> {
    const body = JSON.stringify({ type: alert.action === 'restrict_user' ? 'user_restricted' : 'block', ...alert });
    // One id for every attempt, so the receiver can tell a retry from a new alert.
    const deliveryId = randomUUID();
    let lastError = '';
    for (let attempt = 1; attempt <= this.options.maxAttempts; attempt += 1) {
      const outcome = await this.attempt(body, deliveryId);
      if (outcome.delivered) return;
      lastError = outcome.error;
      if (!outcome.retry) break;
      if (attempt < this.options.maxAttempts) await sleep(this.options.retryBaseMs * 4 ** (attempt - 1));
    }
    this.logger.error({ message: 'webhook not delivered', incidentId: alert.incidentId, error: lastError });
    await this.db
      .transaction((tx) =>
        this.audit.record(tx, {
          actor: 'engine',
          action: 'webhook_failed',
          content: { incidentId: alert.incidentId, deliveryId, attempts: this.options.maxAttempts, error: lastError },
        }),
      )
      .catch((error: Error) => this.logger.error({ message: 'could not audit the failed webhook', error: error.message }));
  }

  private async attempt(body: string, deliveryId: string): Promise<{ delivered: true } | { delivered: false; retry: boolean; error: string }> {
    const timestamp = Math.floor(Date.now() / 1000);
    try {
      const res = await fetch(this.options.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [TIMESTAMP_HEADER]: String(timestamp),
          [SIGNATURE_HEADER]: sign(this.options.secret, timestamp, body),
          [DELIVERY_HEADER]: deliveryId,
        },
        body,
        // An alert goes to the configured address only; a redirect is not followed.
        redirect: 'manual',
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
      if (res.status >= 200 && res.status < 300) return { delivered: true };
      return { delivered: false, retry: isRetryable(res.status), error: `receiver answered ${res.status}` };
    } catch (error) {
      // The message of a failed request can include the URL; keep only its kind.
      return { delivered: false, retry: true, error: (error as Error).name === 'TimeoutError' ? 'timeout' : 'network error' };
    }
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
