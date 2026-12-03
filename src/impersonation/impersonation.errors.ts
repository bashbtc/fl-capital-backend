import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const IMPERSONATION_ERRORS = {
  impersonation_actor_ineligible: { kind: 'forbidden' },
  impersonation_administrator_required: { kind: 'forbidden' },
  impersonation_already_active: { kind: 'conflict' },
  impersonation_context_changed: { kind: 'conflict' },
  impersonation_context_required: { kind: 'forbidden' },
  impersonation_inactive: { kind: 'conflict' },
  impersonation_operation_forbidden: { kind: 'forbidden' },
  impersonation_target_ineligible: { kind: 'forbidden' },
} as const satisfies Record<string, ErrorDefinition>;

export type ImpersonationErrorCode = keyof typeof IMPERSONATION_ERRORS;
export class ImpersonationError extends ApplicationError<ImpersonationErrorCode> {
  constructor(code: ImpersonationErrorCode, issues?: readonly FieldIssue[]) {
    super(code, IMPERSONATION_ERRORS[code], issues);
  }
}
