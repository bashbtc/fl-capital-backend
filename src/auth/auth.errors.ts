import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const AUTH_ERRORS = {
  invalid_credentials: { kind: 'unauthenticated' },
  mfa_code_invalid: { kind: 'unauthenticated' },
  mfa_enrollment_required: { kind: 'unauthenticated' },
  password_change_required: { kind: 'conflict' },
  password_too_long: { kind: 'validation' },
  password_too_short: { kind: 'validation' },
  refresh_session_invalid: { kind: 'unauthenticated' },
  refresh_token_invalid: { kind: 'unauthenticated' },
  session_inactive: { kind: 'unauthenticated' },
} as const satisfies Record<string, ErrorDefinition>;

export type AuthErrorCode = keyof typeof AUTH_ERRORS;
export class AuthError extends ApplicationError<AuthErrorCode> {
  constructor(code: AuthErrorCode, issues?: readonly FieldIssue[]) {
    super(code, AUTH_ERRORS[code], issues);
  }
}
