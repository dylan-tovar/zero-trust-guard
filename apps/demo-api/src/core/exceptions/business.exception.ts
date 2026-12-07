import { HttpException, type HttpStatus } from '@nestjs/common';

/**
 * A rule of the domain that was broken. It carries the same `{ error, reason }`
 * body the SDK answers with, so clients handle one error shape.
 */
export class BusinessException extends HttpException {
  constructor(status: HttpStatus, error: string, reason: string) {
    super({ error, reason }, status);
  }
}
