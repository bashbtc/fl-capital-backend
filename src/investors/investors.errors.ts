import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';
export const INVESTOR_ERRORS = {
  investor_not_applicable: { kind: 'unprocessable' },
  investor_test_not_found: { kind: 'not_found' },
  investor_document_not_found: { kind: 'not_found' },
  investor_attachment_not_found: { kind: 'not_found' },
  investor_version_conflict: { kind: 'conflict' },
  investor_state_conflict: { kind: 'conflict' },
  investor_request_conflict: { kind: 'conflict' },
  investor_data_incomplete: { kind: 'unprocessable' },
  investor_date_invalid: {
    kind: 'validation',
    issues: [{ field: 'qualifiedOn', code: 'invalid_date' }],
  },
  investor_scan_required: {
    kind: 'validation',
    issues: [{ field: 'fileId', code: 'required' }],
  },
  investor_attachment_invalid: {
    kind: 'validation',
    issues: [{ field: 'fileId', code: 'invalid_format' }],
  },
  investor_cursor_invalid: { kind: 'validation' },
} as const satisfies Record<string, ErrorDefinition>;
export class InvestorError extends ApplicationError<
  keyof typeof INVESTOR_ERRORS
> {
  constructor(
    code: keyof typeof INVESTOR_ERRORS,
    issues?: readonly FieldIssue[],
  ) {
    super(code, INVESTOR_ERRORS[code], issues);
  }
}
