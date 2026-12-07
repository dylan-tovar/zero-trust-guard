import { Logger } from '@nestjs/common';
import type { EventSink, GuardEventRecord } from '../ports/event-sink';

/**
 * v0.1 sink: writes a one-line summary to the Nest logger. It deliberately
 * leaves out the session id and the IP, so logs carry no identifiers.
 */
export class LoggerEventSink implements EventSink {
  private readonly logger = new Logger('ZeroTrust');

  emit(e: GuardEventRecord): void {
    const line = `${e.decision} ${e.method} ${e.path} mode=${e.mode} route=${e.route_kind}`;
    if (e.decision === 'reject') this.logger.warn(`${line} reason=${e.reason}`);
    else if (e.would_reject) this.logger.warn(`${line} would_reject=${e.would_reject_reason}`);
    else if (e.degraded) this.logger.warn(`${line} degraded`);
    else this.logger.debug(line);
  }
}
