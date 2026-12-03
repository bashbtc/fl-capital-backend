import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const CUSTOMERS_ERRORS = {
  customer_history_not_found: { kind: 'not_found' },
  customer_activity_cursor_invalid: { kind: 'validation' },
  customer_authority_context_invalid: { kind: 'validation' },
  customer_bank_account_exists: {
    kind: 'conflict',
    issues: [{ field: 'accountNumber', code: 'already_exists' }],
  },
  customer_bank_account_not_found: { kind: 'not_found' },
  customer_company_required: { kind: 'validation' },
  customer_data_invalid: { kind: 'validation' },
  customer_document_format_invalid: { kind: 'validation' },
  customer_document_dates_invalid: { kind: 'validation' },
  customer_document_type_unavailable: { kind: 'validation' },
  customer_email_exists: {
    kind: 'conflict',
    issues: [{ field: 'email', code: 'already_exists' }],
  },
  customer_identity_missing: { kind: 'validation' },
  customer_inn_invalid: {
    kind: 'validation',
    issues: [{ field: 'inn', code: 'invalid_format' }],
  },
  customer_not_found: { kind: 'not_found' },
  customer_note_cursor_invalid: { kind: 'validation' },
  customer_person_not_found: { kind: 'not_found' },
  customer_private_data_unavailable: { kind: 'unavailable' },
  customer_representative_required: {
    kind: 'validation',
    issues: [{ field: 'representativeId', code: 'required' }],
  },
  customer_representative_separate: { kind: 'validation' },
  customer_review_context_invalid: { kind: 'validation' },
  customer_review_expired: { kind: 'validation' },
  customer_stay_review_invalid: { kind: 'validation' },
  customer_type_transition_invalid: { kind: 'conflict' },
  customer_version_conflict: { kind: 'conflict' },
  customer_wallet_address_invalid: {
    kind: 'validation',
    issues: [{ field: 'address', code: 'invalid_format' }],
  },
  customer_wallet_exists: {
    kind: 'conflict',
    issues: [{ field: 'address', code: 'already_exists' }],
  },
  customer_wallet_not_found: { kind: 'not_found' },
} as const satisfies Record<string, ErrorDefinition>;

export type CustomerErrorCode = keyof typeof CUSTOMERS_ERRORS;
export class CustomerError extends ApplicationError<CustomerErrorCode> {
  constructor(code: CustomerErrorCode, issues?: readonly FieldIssue[]) {
    super(code, CUSTOMERS_ERRORS[code], issues);
  }
}
