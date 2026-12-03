import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const SESSIONS_ERRORS = {
  session_account_ineligible: { kind: 'forbidden' },
  session_activity_cursor_invalid: { kind: 'validation' },
  session_not_found: { kind: 'not_found' },
} as const satisfies Record<string, ErrorDefinition>;

export type SessionErrorCode = keyof typeof SESSIONS_ERRORS;
export class SessionError extends ApplicationError<SessionErrorCode> {
  constructor(code: SessionErrorCode, issues?: readonly FieldIssue[]) {
    super(code, SESSIONS_ERRORS[code], issues);
  }
}
