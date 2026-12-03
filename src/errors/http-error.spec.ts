import { ConflictException, Logger } from '@nestjs/common';
import { AuthenticationError } from '@nestjs/authentication';
import { QueryFailedError } from 'typeorm';
import {
  ApplicationErrorFilter,
  presentHttpError,
  APPLICATION_ERROR_CODES,
} from './http-error.js';
import { ApplicationError } from './application-error.js';
import { AuthError, AUTH_ERRORS } from '../auth/auth.errors.js';
import {
  CustomerError,
  CUSTOMERS_ERRORS,
} from '../customers/customers.errors.js';
import {
  DocumentError,
  DOCUMENTS_ERRORS,
} from '../documents/documents.errors.js';
import { UserError, USERS_ERRORS } from '../users/users.errors.js';
import { SessionError, SESSIONS_ERRORS } from '../sessions/sessions.errors.js';
import {
  ImpersonationError,
  IMPERSONATION_ERRORS,
} from '../impersonation/impersonation.errors.js';

describe('application HTTP errors', () => {
  it('registers every feature code once and maps semantic kinds to transport statuses', () => {
    expect(new Set(APPLICATION_ERROR_CODES).size).toBe(
      APPLICATION_ERROR_CODES.length,
    );
    const errors: ApplicationError[] = [
      ...Object.keys(AUTH_ERRORS).map(
        (code) => new AuthError(code as keyof typeof AUTH_ERRORS),
      ),
      ...Object.keys(CUSTOMERS_ERRORS).map(
        (code) => new CustomerError(code as keyof typeof CUSTOMERS_ERRORS),
      ),
      ...Object.keys(DOCUMENTS_ERRORS).map(
        (code) => new DocumentError(code as keyof typeof DOCUMENTS_ERRORS),
      ),
      ...Object.keys(USERS_ERRORS).map(
        (code) => new UserError(code as keyof typeof USERS_ERRORS),
      ),
      ...Object.keys(SESSIONS_ERRORS).map(
        (code) => new SessionError(code as keyof typeof SESSIONS_ERRORS),
      ),
      ...Object.keys(IMPERSONATION_ERRORS).map(
        (code) =>
          new ImpersonationError(code as keyof typeof IMPERSONATION_ERRORS),
      ),
    ];
    const statuses = {
      validation: 400,
      unauthenticated: 401,
      forbidden: 403,
      not_found: 404,
      conflict: 409,
      unprocessable: 422,
      unavailable: 503,
    };
    for (const error of errors)
      expect(presentHttpError(error)).toEqual({
        statusCode: statuses[error.kind],
        errorCode: error.code,
        issues: [...error.issues],
      });
  });
  it('preserves library flow codes and discards raw messages/details', () => {
    expect(
      presentHttpError(
        new ConflictException({
          errorCode: 'mfa_required',
          message: 'private',
          details: 'secret',
        }),
      ),
    ).toEqual({ statusCode: 409, errorCode: 'mfa_required', issues: [] });
    expect(
      presentHttpError(
        new AuthenticationError('private', { code: 'mfa_required' }),
      ),
    ).toMatchObject({ statusCode: 401, errorCode: 'mfa_required' });
    expect(
      presentHttpError(
        new ConflictException({
          errorCode: 'unknown_private_code',
          message: 'private',
        }),
      ),
    ).toEqual({ statusCode: 409, errorCode: 'conflict', issues: [] });
    expect(presentHttpError(new AuthenticationError())).toMatchObject({
      statusCode: 401,
      errorCode: 'unauthenticated',
    });
  });
  it('separates outages from unexpected/unknown constraint failures', () => {
    expect(
      presentHttpError(
        new ApplicationError('unregistered private text', {
          kind: 'validation',
        }),
      ),
    ).toEqual({ statusCode: 500, errorCode: 'internal_error', issues: [] });
    expect(
      presentHttpError(
        Object.assign(new Error('secret'), { code: 'ECONNREFUSED' }),
      ),
    ).toMatchObject({ statusCode: 503, errorCode: 'service_unavailable' });
    const failure = new QueryFailedError(
      'secret SQL',
      ['private'],
      Object.assign(new Error('credential'), {
        code: '23505',
        constraint: 'audit_event_constraint',
      }),
    );
    expect(presentHttpError(failure, 'request-1')).toEqual({
      statusCode: 500,
      errorCode: 'internal_error',
      issues: [],
      requestId: 'request-1',
    });
    expect(presentHttpError(undefined)).toMatchObject({ statusCode: 500 });
  });
  it('does not pass SQL, parameters, error messages or causes to HTTP or logs', () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const response = { status: vi.fn(), json: vi.fn() };
    response.status.mockReturnValue(response);
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ id: 'request-1' }),
        getResponse: () => response,
      }),
    };
    new ApplicationErrorFilter().catch(
      new QueryFailedError(
        'private SQL',
        ['private PII'],
        new Error('private cause'),
      ),
      host as never,
    );
    expect(response.status).toHaveBeenCalledWith(500);
    expect(
      JSON.stringify([response.json.mock.calls, log.mock.calls]),
    ).not.toContain('private');
    expect(log).toHaveBeenCalledWith(
      { errorCode: 'internal_error', requestId: 'request-1' },
      'Request failed',
    );
    new ApplicationErrorFilter().catch(
      new CustomerError('customer_not_found'),
      host as never,
    );
    expect(log).toHaveBeenCalledTimes(1);
  });
});
