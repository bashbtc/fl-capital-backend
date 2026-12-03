import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const USERS_ERRORS = {
  administrator_recovery_unavailable: { kind: 'conflict' },
  current_password_invalid: { kind: 'unauthenticated' },
  password_unchanged: { kind: 'conflict' },
  temporary_password_invalid: { kind: 'unauthenticated' },
  user_activity_cursor_invalid: { kind: 'validation' },
  user_email_reserved: {
    kind: 'conflict',
    issues: [{ field: 'email', code: 'already_exists' }],
  },
  user_last_administrator: { kind: 'conflict' },
  user_not_found: { kind: 'not_found' },
  user_own_role_forbidden: { kind: 'forbidden' },
  user_permission_denied: { kind: 'forbidden' },
  user_profile_stale: { kind: 'conflict' },
  user_role_not_found: { kind: 'not_found' },
  user_security_locked: { kind: 'conflict' },
  user_self_target_forbidden: { kind: 'forbidden' },
  user_status_unchanged: { kind: 'conflict' },
} as const satisfies Record<string, ErrorDefinition>;

export type UserErrorCode = keyof typeof USERS_ERRORS;
export class UserError extends ApplicationError<UserErrorCode> {
  constructor(code: UserErrorCode, issues?: readonly FieldIssue[]) {
    super(code, USERS_ERRORS[code], issues);
  }
}
