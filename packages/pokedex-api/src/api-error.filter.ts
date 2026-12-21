import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { UpstreamError, UpstreamErrorKind } from './upstream/pokeapi.client';

const STATUS: Record<UpstreamErrorKind, number> = {
  not_found: HttpStatus.NOT_FOUND,
  timeout: HttpStatus.GATEWAY_TIMEOUT,
  malformed: HttpStatus.BAD_GATEWAY,
  rate_limited: HttpStatus.SERVICE_UNAVAILABLE,
  unavailable: HttpStatus.BAD_GATEWAY
};

/**
 * Every error response of the app, registered globally so router 404s, guard
 * rejections and unexpected failures are covered too: upstream failures are
 * mapped to HTTP statuses (Retry-After passed through), unexpected errors
 * become a generic 500 without internal details, and no error is ever
 * cacheable, overriding the success Cache-Control set on the routes.
 */
/**
 * A named throttler bucket says when to retry only in `Retry-After-<name>`.
 * Copy it to the standard header, so any client can back off on a 429.
 */
const retryAfterFromBucket = (reply: Response): void => {
  if (reply.getHeader('Retry-After') !== undefined) return;
  const named = reply.getHeaderNames().find((name) => name.startsWith('retry-after-'));
  if (named) reply.setHeader('Retry-After', String(reply.getHeader(named)));
};

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<Response>();
    reply.setHeader('Cache-Control', 'no-store');
    if (error instanceof HttpException) {
      const status = error.getStatus();
      if (status === HttpStatus.TOO_MANY_REQUESTS) retryAfterFromBucket(reply);
      const body = error.getResponse();
      reply.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }
    if (error instanceof UpstreamError) {
      const statusCode = STATUS[error.kind];
      if (error.retryAfter) reply.setHeader('Retry-After', error.retryAfter);
      reply.status(statusCode).json({ statusCode, error: error.kind, message: error.message });
      return;
    }
    this.logger.error(error instanceof Error ? error.stack : String(error));
    const statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    reply.status(statusCode).json({ statusCode, message: 'Internal server error' });
  }
}
