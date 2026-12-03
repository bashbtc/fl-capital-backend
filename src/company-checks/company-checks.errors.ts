import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const COMPANY_CHECK_ERRORS = {
  company_check_disabled: { kind: 'unprocessable' },
  company_check_not_applicable: { kind: 'unprocessable' },
  company_check_subject_invalid: { kind: 'validation' },
  company_check_version_conflict: { kind: 'conflict' },
  company_check_request_conflict: { kind: 'conflict' },
  company_check_active: { kind: 'conflict' },
  company_check_not_found: { kind: 'not_found' },
  company_check_response_not_found: { kind: 'not_found' },
  company_check_report_pending: { kind: 'conflict' },
  company_check_source_stale: { kind: 'unprocessable' },
} as const satisfies Record<string, ErrorDefinition>;

export class CompanyCheckError extends ApplicationError<
  keyof typeof COMPANY_CHECK_ERRORS
> {
  constructor(
    code: keyof typeof COMPANY_CHECK_ERRORS,
    issues?: readonly FieldIssue[],
  ) {
    super(code, COMPANY_CHECK_ERRORS[code], issues);
  }
}
