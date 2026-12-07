import { BadRequestException, HttpStatus, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost, LoggerService } from '@nestjs/common';
import { BusinessException } from './business.exception.js';
import { HttpExceptionFilter } from './http-exception.filter.js';

function run(exception: unknown) {
  const sent: { status?: number; body?: unknown } = {};
  const response = {
    status(code: number) {
      sent.status = code;
      return this;
    },
    json(body: unknown) {
      sent.body = body;
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost;
  const error = vi.fn();
  new HttpExceptionFilter({ error } as unknown as LoggerService).catch(exception, host);
  return { sent, error };
}

describe('HttpExceptionFilter', () => {
  it('passes through a body that already has error and reason (SDK, BusinessException)', () => {
    const { sent } = run(new BusinessException(HttpStatus.FORBIDDEN, 'forbidden', 'not_owner'));
    expect(sent).toEqual({ status: 403, body: { error: 'forbidden', reason: 'not_owner' } });
  });

  it('maps validation errors to a stable shape with details', () => {
    const { sent } = run(new BadRequestException({ message: ['amount must be positive'], error: 'Bad Request', statusCode: 400 }));
    expect(sent).toEqual({
      status: 400,
      body: { error: 'bad_request', reason: 'validation_failed', details: ['amount must be positive'] },
    });
  });

  it('maps a plain Nest exception to the same shape', () => {
    expect(run(new NotFoundException()).sent).toEqual({ status: 404, body: { error: 'not_found', reason: 'not_found' } });
  });

  it('hides unexpected errors and logs them', () => {
    const { sent, error } = run(new Error('relation "demo.users" does not exist'));
    expect(sent).toEqual({ status: 500, body: { error: 'internal_error', reason: 'unexpected' } });
    expect(error).toHaveBeenCalledOnce();
  });
});
