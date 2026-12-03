import { INVESTOR_ERRORS } from '../investors/investors.errors.js';
import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { AuthenticationError } from '@nestjs/authentication';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  ApplicationError,
  FIELD_ISSUE_CODES,
  type ErrorKind,
  type FieldIssue,
  type FieldIssueCode,
} from './application-error.js';
import { isDatabaseUnavailable } from '../database/postgres-error.js';
import { AUTH_ERRORS } from '../auth/auth.errors.js';
import { COMPANY_CHECK_ERRORS } from '../company-checks/company-checks.errors.js';
import { KYC_ERRORS } from '../kyc/kyc.errors.js';
import { OWNERSHIP_ERRORS } from '../customers/customers-ownership.errors.js';
import { CUSTOMERS_ERRORS } from '../customers/customers.errors.js';
import { DOCUMENTS_ERRORS } from '../documents/documents.errors.js';
import { USERS_ERRORS } from '../users/users.errors.js';
import { SESSIONS_ERRORS } from '../sessions/sessions.errors.js';
import { IMPERSONATION_ERRORS } from '../impersonation/impersonation.errors.js';

const HTTP_STATUS: Record<ErrorKind, number> = {
  validation: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unprocessable: 422,
  unavailable: 503,
};
const FRAMEWORK_ERRORS = [
  'validation_failed',
  'invalid_request',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'payload_too_large',
  'unsupported_media_type',
  'rate_limit_exceeded',
  'service_unavailable',
  'internal_error',
  'mfa_required',
  'missing_credentials',
  'email_unverified',
  'mfa_already_enrolled',
] as const;
export const APPLICATION_ERROR_CODES = [
  ...Object.keys(AUTH_ERRORS),
  ...Object.keys(KYC_ERRORS),
  ...Object.keys(COMPANY_CHECK_ERRORS),
  ...Object.keys(INVESTOR_ERRORS),
  ...Object.keys(CUSTOMERS_ERRORS),
  ...Object.keys(OWNERSHIP_ERRORS),
  ...Object.keys(DOCUMENTS_ERRORS),
  ...Object.keys(USERS_ERRORS),
  ...Object.keys(SESSIONS_ERRORS),
  ...Object.keys(IMPERSONATION_ERRORS),
  ...FRAMEWORK_ERRORS,
];
const knownCodes = new Set(APPLICATION_ERROR_CODES);
const STATUS_CODE: Readonly<Record<number, string>> = {
  400: 'invalid_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  422: 'invalid_request',
  429: 'rate_limit_exceeded',
  503: 'service_unavailable',
};

class FieldIssueResponseDto {
  @ApiProperty({ type: String, example: 'email' }) field: string;
  @ApiProperty({ type: String, enum: FIELD_ISSUE_CODES }) code: FieldIssueCode;
}
export class ApplicationErrorResponseDto {
  @ApiProperty({ type: Number, example: 400 }) statusCode: number;
  @ApiProperty({ type: String, enum: APPLICATION_ERROR_CODES })
  errorCode: string;
  @ApiProperty({ type: [FieldIssueResponseDto] }) issues: FieldIssue[];
  @ApiPropertyOptional({ type: String, format: 'uuid' }) requestId?: string;
}

export function presentHttpError(
  error: unknown,
  requestId?: string,
): ApplicationErrorResponseDto {
  let statusCode = 500;
  let errorCode = 'internal_error';
  let issues: readonly FieldIssue[] = [];
  if (error instanceof ApplicationError) {
    if (knownCodes.has(error.code)) {
      statusCode = HTTP_STATUS[error.kind];
      errorCode = error.code;
      issues = error.issues;
    }
  } else if (
    error instanceof HttpException ||
    error instanceof AuthenticationError
  ) {
    statusCode =
      error instanceof HttpException ? error.getStatus() : error.status;
    const response =
      error instanceof HttpException ? error.getResponse() : undefined;
    const code =
      response && typeof response === 'object' && 'errorCode' in response
        ? response.errorCode
        : error instanceof AuthenticationError
          ? error.code
          : undefined;
    errorCode =
      typeof code === 'string' && knownCodes.has(code)
        ? code
        : (STATUS_CODE[statusCode] ??
          (statusCode < 500 ? 'invalid_request' : 'internal_error'));
  } else if (isDatabaseUnavailable(error)) {
    statusCode = 503;
    errorCode = 'service_unavailable';
  }
  return {
    statusCode,
    errorCode,
    issues: [...issues],
    ...(requestId ? { requestId } : {}),
  };
}

@Catch()
export class ApplicationErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApplicationErrorFilter.name);
  catch(error: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    const body = presentHttpError(
      error,
      typeof request.id === 'string' ? request.id : undefined,
    );
    if (body.statusCode >= 500)
      this.logger.error(
        { errorCode: body.errorCode, requestId: body.requestId },
        'Request failed',
      );
    response.status(body.statusCode).json(body);
  }
}
