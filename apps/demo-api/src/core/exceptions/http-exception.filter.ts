import { Catch, HttpException, HttpStatus, Inject } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter, LoggerService } from '@nestjs/common';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Response } from 'express';

const ERROR_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  429: 'too_many_requests',
  503: 'unavailable',
};

interface ErrorBody {
  readonly error: string;
  readonly reason: string;
  readonly details?: readonly string[];
}

function hasErrorAndReason(body: unknown): body is ErrorBody {
  if (typeof body !== 'object' || body === null) return false;
  const candidate = body as Record<string, unknown>;
  return typeof candidate.error === 'string' && typeof candidate.reason === 'string';
}

/**
 * The only place that writes an error response. Bodies that already carry
 * `{ error, reason }` (the SDK, BusinessException) pass through untouched;
 * everything else is mapped to that shape, and unexpected errors never leak.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(@Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (!(exception instanceof HttpException)) {
      this.logger.error({ message: 'unhandled error', stack: exception instanceof Error ? exception.stack : String(exception) });
      response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: 'internal_error', reason: 'unexpected' });
      return;
    }
    const status = exception.getStatus();
    response.status(status).json(this.toBody(status, exception.getResponse()));
  }

  private toBody(status: number, raw: string | object): ErrorBody {
    if (hasErrorAndReason(raw)) return raw;
    const error = ERROR_BY_STATUS[status] ?? 'error';
    // ValidationPipe answers 400 with `message: string[]`.
    const message = typeof raw === 'object' ? (raw as { message?: unknown }).message : raw;
    if (status === HttpStatus.BAD_REQUEST && Array.isArray(message)) {
      return { error, reason: 'validation_failed', details: message.map(String) };
    }
    return { error, reason: error };
  }
}
