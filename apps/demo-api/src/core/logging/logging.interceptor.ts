import { Inject, Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, LoggerService, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { Observable, tap } from 'rxjs';
import { CORRELATION_HEADER } from './correlation-id.middleware.js';

/**
 * One line per request: method, path, status and duration. It logs the path
 * only (never the query string) and no headers, so tokens and proofs never
 * reach the logs.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  constructor(@Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const startedAt = process.hrtime.bigint();
    const log = (status: number) =>
      this.logger.log({
        message: 'request',
        correlationId: req.headers[CORRELATION_HEADER],
        method: req.method,
        path: req.path,
        status,
        durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
      });
    return next.handle().pipe(
      tap({
        next: () => log(res.statusCode),
        error: (e: { getStatus?: () => number }) => log(e.getStatus?.() ?? 500),
      }),
    );
  }
}
