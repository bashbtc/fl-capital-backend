import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const OWNERSHIP_ERRORS = {
  ownership_not_applicable: { kind: 'unprocessable' },
  ownership_version_conflict: { kind: 'conflict' },
  ownership_revision_not_found: { kind: 'not_found' },
  ownership_structure_invalid: { kind: 'validation' },
  ownership_cycle: { kind: 'validation' },
  ownership_share_total_invalid: { kind: 'validation' },
  ownership_evidence_invalid: { kind: 'validation' },
} as const satisfies Record<string, ErrorDefinition>;

export class OwnershipError extends ApplicationError<
  keyof typeof OWNERSHIP_ERRORS
> {
  constructor(
    code: keyof typeof OWNERSHIP_ERRORS,
    issues?: readonly FieldIssue[],
  ) {
    super(code, OWNERSHIP_ERRORS[code], issues);
  }
}
